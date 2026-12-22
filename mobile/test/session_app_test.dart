import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/controllers/appearance_controller.dart';
import 'package:mobile/controllers/push_coordinator.dart';
import 'package:mobile/controllers/session_controller.dart';
import 'package:mobile/main.dart';
import 'package:mobile/models/appearance.dart';
import 'package:mobile/models/user_settings.dart';
import 'package:mobile/pages/bot_profile.dart';
import 'package:mobile/pages/chat.dart';
import 'package:mobile/pages/home.dart';
import 'package:mobile/pages/sign_in.dart';
import 'package:mobile/pages/user_settings.dart';
import 'package:mobile/services/api_chat_service.dart';
import 'package:mobile/services/api_client.dart';
import 'package:mobile/services/local_store.dart';
import 'package:mobile/services/push_notification_service.dart';
import 'package:mobile/services/validators.dart';

import 'support/fakes.dart';
import 'support/overlay_fakes.dart';
import 'support/profile_fakes.dart';

class FakePush implements PushNotificationService {
  bool allowed = false;
  bool permissionRequested = false;
  bool tokenDeleted = false;
  String deviceToken = 'fcm-token-1';
  Future<void> Function(String)? onToken;
  void Function(Map<String, String>)? onOpened;

  @override
  bool get isAvailable => true;
  @override
  String get platform => 'android';
  @override
  Future<void> start({
    required Future<void> Function(String token) onToken,
    required void Function(Map<String, String> data) onOpened,
  }) async {
    this.onToken = onToken;
    this.onOpened = onOpened;
  }

  @override
  Future<bool> requestPermission() async {
    permissionRequested = true;
    return allowed;
  }

  @override
  Future<bool> hasPermission() async => allowed;
  @override
  Future<String?> token() async => deviceToken;
  @override
  Future<void> deleteToken() async => tokenDeleted = true;
}

void main() {
  group('Validators (mirror the backend rules)', () {
    test('email', () {
      expect(Validators.email('a@b.co'), isNull);
      expect(Validators.email(' A@B.CO '), isNull);
      expect(Validators.email(''), 'Enter your email');
      expect(Validators.email('nope'), isNotNull);
      expect(Validators.email('a@b'), isNotNull);
    });

    test('new password needs 8+ characters, a letter and a digit', () {
      expect(Validators.newPassword('abcdefg1'), isNull);
      expect(Validators.newPassword('abc1'), 'At least 8 characters');
      expect(Validators.newPassword('abcdefgh'), isNotNull);
      expect(Validators.newPassword('12345678'), isNotNull);
      expect(Validators.newPassword('a1${'x' * 127}'), 'At most 128 characters');
    });

    test('username', () {
      expect(Validators.username('bun.bun_1'), isNull);
      expect(Validators.username('ab'), isNotNull);
      expect(Validators.username('has space'), isNotNull);
    });

    test('birthday: no future dates, nothing before 1900', () {
      const today = CalendarDate(2026, 12, 21);
      expect(Validators.birthday(null, today: today), isNull);
      expect(Validators.birthday(today, today: today), isNull);
      expect(Validators.birthday(const CalendarDate(2026, 12, 22), today: today), isNotNull);
      expect(Validators.birthday(const CalendarDate(1899, 12, 31), today: today), isNotNull);
    });

    test('CalendarDate parses only real dates', () {
      expect(CalendarDate.tryParse('2004-02-29'), const CalendarDate(2004, 2, 29));
      expect(CalendarDate.tryParse('2003-02-29'), isNull);
      expect(CalendarDate.tryParse('2004-2-9'), isNull);
    });
  });

  group('SessionController', () {
    late MemoryLocalStore store;
    late FakeAuthService auth;
    late SessionController session;

    setUp(() {
      store = MemoryLocalStore();
      auth = FakeAuthService();
      session = SessionController(store: store)..auth = auth;
    });

    test('restore without a token is signed out', () async {
      await session.restore();
      expect(session.status, SessionStatus.signedOut);
    });

    test('restore with a stored token is signed in', () async {
      await store.write(LocalKeys.sessionToken, 'saved');
      await session.restore();
      expect(session.status, SessionStatus.signedIn);
      expect(session.token, 'saved');
    });

    test('sign-in stores the token; a 401 later ends the session', () async {
      await session.signIn(identifier: 'bun', password: 'password1');
      expect(session.status, SessionStatus.signedIn);
      expect(await store.read(LocalKeys.sessionToken), session.token);

      session.handleUnauthorized();
      await Future<void>.delayed(Duration.zero);
      expect(session.status, SessionStatus.signedOut);
      expect(session.notice, contains('session ended'));
      expect(await store.read(LocalKeys.sessionToken), isNull);
    });

    test('sign-out clears local credentials even when the server is unreachable', () async {
      await session.signIn(identifier: 'bun', password: 'password1');
      var hookRan = false;
      session.addBeforeSignOut(() async => hookRan = true);
      auth.failNext = networkError;
      await session.signOut();
      expect(hookRan, isTrue);
      expect(auth.calls, contains('logout'));
      expect(session.status, SessionStatus.signedOut);
      expect(session.token, isNull);
      expect(session.notice, isNull, reason: 'the user chose to sign out');
      expect(await store.read(LocalKeys.sessionToken), isNull);
    });

    test('a password change keeps the same account generation', () async {
      await session.signIn(identifier: 'bun', password: 'password1');
      final generation = session.generation;
      await session.replaceSession(await auth.changePassword(
          currentPassword: 'password1', newPassword: 'betterpass2', confirmNewPassword: 'betterpass2'));
      expect(session.generation, generation);
      await session.signOut();
      await session.signIn(identifier: 'bun', password: 'betterpass2');
      expect(session.generation, isNot(generation));
    });
  });

  group('AppearanceController', () {
    test('persists the choice and maps it to a ThemeMode', () async {
      final store = MemoryLocalStore();
      final c = AppearanceController(store: store);
      await c.load();
      expect(c.themeMode, ThemeMode.system);
      await c.set(AppearancePreference.dark);
      expect(c.themeMode, ThemeMode.dark);

      final reloaded = AppearanceController(store: store);
      await reloaded.load();
      expect(reloaded.preference, AppearancePreference.dark);

      await reloaded.reset();
      expect(reloaded.preference, AppearancePreference.system);
      expect(await store.read(LocalKeys.appearance), isNull);
    });
  });

  group('PushCoordinator', () {
    test('asks the OS only when the preference is on, registers and removes the token', () async {
      final push = FakePush()..allowed = true;
      final auth = FakeAuthService();
      var opened = 0;
      final coordinator = PushCoordinator(push: push, auth: auth, openChat: () => opened++);

      await coordinator.activate(notificationsEnabled: false);
      expect(push.permissionRequested, isFalse, reason: 'no prompt when the user turned it off');
      expect(auth.pushTokens, {'fcm-token-1'}, reason: 'already allowed: keep the device known');

      await push.onToken!('fcm-token-2');
      expect(auth.pushTokens, contains('fcm-token-2'));

      push.onOpened!({'type': 'inactivity'});
      expect(opened, 1, reason: 'tapping the notification opens the chat');

      await coordinator.deactivate();
      expect(auth.pushTokens, isNot(contains('fcm-token-2')));
      expect(push.tokenDeleted, isTrue);
    });

    test('reports when the OS blocks notifications the user wants', () async {
      final push = FakePush()..allowed = false;
      final coordinator = PushCoordinator(push: push, auth: FakeAuthService(), openChat: () {});
      expect(await coordinator.preferenceChanged(true), isFalse);
      expect(await coordinator.preferenceChanged(false), isTrue);
    });
  });

  group('authenticated HTTP', () {
    test('chat requests carry the session token; a 401 ends the session', () async {
      final adapter = FakeAdapter((_) async => FakeAdapter.json(backendSuccess('hi')));
      var unauthorized = 0;
      final service = ApiChatService(
        baseUrl: 'http://backend.test',
        authToken: () => 'tok-1',
        onUnauthorized: () => unauthorized++,
        dio: Dio()..httpClientAdapter = adapter,
      );
      await service.sendMessage(character: testCharacter, message: 'hey', history: const []);
      expect(adapter.requests.single.options.headers['Authorization'], 'Bearer tok-1');

      adapter.handler = (_) async => FakeAdapter.json({
            'ok': false,
            'error': {'code': 'UNAUTHORIZED', 'message': 'Please sign in again.'}
          }, status: 401);
      await expectLater(
          service.sendMessage(character: testCharacter, message: 'hey', history: const []), throwsA(anything));
      expect(unauthorized, 1);
    });

    test('ApiClient unwraps data and maps validation details to fields', () async {
      final adapter = FakeAdapter((o) async => o.path.endsWith('/ok')
          ? FakeAdapter.json({
              'ok': true,
              'data': {'x': 1}
            })
          : FakeAdapter.json({
              'ok': false,
              'error': {
                'code': 'VALIDATION_ERROR',
                'message': 'Invalid request',
                'details': [
                  {'path': 'bio', 'message': 'Too long'}
                ]
              }
            }, status: 400));
      final api = ApiClient(
          baseUrl: 'http://backend.test', tokenProvider: () => 't', dio: Dio()..httpClientAdapter = adapter);
      expect(await api.get('/ok'), {'x': 1});
      expect(adapter.requests.first.options.headers['Authorization'], 'Bearer t');
      try {
        await api.patch('/bad', {'bio': 'x'});
        fail('expected ApiException');
      } on ApiException catch (e) {
        expect(e.statusCode, 400);
        expect(e.fieldErrors, {'bio': 'Too long'});
      }
    });
  });

  group('MobPetApp', () {
    Future<AppearanceController> appearance() async {
      final c = AppearanceController(store: MemoryLocalStore());
      await c.load();
      return c;
    }

    testWidgets('offline preview: landing page first; avatar opens Bot Profile, then chat and settings follow the name',
        (tester) async {
      final a = (await tester.runAsync(appearance))!;
      await tester.pumpWidget(MobPetApp(appearance: a, chatServiceFactory: () => ScriptedChatService((_) => throw 0), petOverlay: FakePetOverlay()));
      await tester.pumpAndSettle();
      expect(find.byType(HomePage), findsOneWidget, reason: 'the landing page is the first screen');
      expect(find.text('Show Mochi'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('home-avatar')));
      await tester.pumpAndSettle();
      expect(find.byType(BotProfilePage), findsOneWidget);

      await tester.enterText(find.byKey(const ValueKey('bot-name')), 'Kiki');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('profile-save')));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Show Kiki'), findsOneWidget, reason: 'the landing page follows the saved name');

      await tester.tap(find.byKey(const ValueKey('home-chat')));
      await tester.pumpAndSettle();
      expect(find.byType(ChatPage), findsOneWidget);
      expect(find.text('Kiki'), findsOneWidget, reason: 'the chat header uses the saved name');

      await tester.tap(find.byKey(const ValueKey('chat-header-settings')));
      await tester.pumpAndSettle();
      expect(find.byType(UserSettingsPage), findsOneWidget);
    });

    testWidgets('offline preview: the chosen theme sticks when Settings is reopened and after a restart',
        (tester) async {
      final store = MemoryLocalStore();
      Future<AppearanceController> load() async {
        final c = AppearanceController(store: store);
        await c.load();
        return c;
      }

      final first = (await tester.runAsync(load))!;
      await tester.pumpWidget(MobPetApp(appearance: first, chatServiceFactory: () => ScriptedChatService((_) => throw 0), petOverlay: FakePetOverlay()));
      await tester.pumpAndSettle();
      Brightness brightness() => Theme.of(tester.element(find.byType(Scaffold).last)).brightness;
      expect(brightness(), Brightness.light);

      Future<void> openSettings() async {
        await tester.tap(find.byKey(const ValueKey('home-settings')));
        await tester.pumpAndSettle();
      }

      await openSettings();
      await tester.tap(find.byKey(const ValueKey('appearance-tile')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('appearance-dark')));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(brightness(), Brightness.dark);

      // Reopening Settings (several times) must not bring the old theme back.
      for (var i = 0; i < 3; i++) {
        await openSettings();
        expect(first.preference, AppearancePreference.dark);
        expect(brightness(), Brightness.dark);
        await tester.tap(find.byTooltip('Back'));
        await tester.pumpAndSettle();
      }
      expect(brightness(), Brightness.dark);

      // A restart reads the choice saved on the phone.
      final restarted = (await tester.runAsync(load))!;
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(
          MobPetApp(appearance: restarted, chatServiceFactory: () => ScriptedChatService((_) => throw 0), petOverlay: FakePetOverlay()));
      await tester.pumpAndSettle();
      expect(restarted.preference, AppearancePreference.dark);
      expect(brightness(), Brightness.dark);
      await openSettings();
      expect(restarted.preference, AppearancePreference.dark);
      expect(find.text('Dark'), findsOneWidget);
    });

    testWidgets('online: sign in, then Sign Out returns to the sign-in screen', (tester) async {
      final store = MemoryLocalStore();
      final auth = FakeAuthService();
      final session = SessionController(store: store)..auth = auth;
      final a = (await tester.runAsync(appearance))!;
      await tester.runAsync(session.restore);
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.5;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(MobPetApp(
        appearance: a,
        online: OnlineServices(session: session, profile: FakeProfileService(), push: FakePush()),
        chatServiceFactory: () => ScriptedChatService((_) => throw 0), petOverlay: FakePetOverlay(),
      ));
      await tester.pumpAndSettle();
      expect(find.byType(SignInPage), findsOneWidget);

      await tester.enterText(find.byKey(const ValueKey('signin-identifier')), 'bun');
      await tester.enterText(find.byKey(const ValueKey('auth-password')), 'password1');
      await tester.tap(find.byKey(const ValueKey('auth-submit')));
      await tester.pumpAndSettle();
      expect(find.byType(SignInPage), findsNothing);
      expect(find.byType(HomePage), findsOneWidget, reason: 'signed in lands on the landing page');
      expect(find.text('Show Mochi'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('home-settings')));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.byKey(const ValueKey('sign-out')), 200,
          scrollable: find.byType(Scrollable).first);
      await tester.tap(find.byKey(const ValueKey('sign-out')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('confirm-sign-out')));
      await tester.pumpAndSettle();

      expect(find.byType(SignInPage), findsOneWidget);
      expect(find.byType(UserSettingsPage), findsNothing);
      expect(await store.read(LocalKeys.sessionToken), isNull);
      expect(auth.calls, contains('logout'));
    });

    testWidgets('sign-in shows server errors and validates before sending', (tester) async {
      final auth = FakeAuthService();
      final session = SessionController(store: MemoryLocalStore())..auth = auth;
      await tester.runAsync(session.restore);
      await tester.pumpWidget(MaterialApp(home: SignInPage(session: session)));

      await tester.tap(find.byKey(const ValueKey('auth-submit')));
      await tester.pump();
      expect(find.text('Enter your username or email'), findsOneWidget);
      expect(auth.calls, isEmpty);

      auth.failNext = const ApiException(
          statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'Wrong username/email or password.');
      await tester.enterText(find.byKey(const ValueKey('signin-identifier')), 'bun');
      await tester.enterText(find.byKey(const ValueKey('auth-password')), 'bad');
      await tester.tap(find.byKey(const ValueKey('auth-submit')));
      await tester.pumpAndSettle();
      expect(find.text('Wrong username/email or password.'), findsOneWidget);
      expect(session.status, SessionStatus.signedOut);
    });
  });
}
