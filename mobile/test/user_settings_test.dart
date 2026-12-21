import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/controllers/appearance_controller.dart';
import 'package:mobile/controllers/session_controller.dart';
import 'package:mobile/models/appearance.dart';
import 'package:mobile/models/user_settings.dart';
import 'package:mobile/pages/user_settings.dart';
import 'package:mobile/services/local_store.dart';
import 'package:mobile/theme/app_theme.dart';

import 'support/profile_fakes.dart';

const today = CalendarDate(2026, 12, 21);

class Harness {
  Harness({UserSettings? settings, this.online = true})
      : profile = FakeProfileService(settings: settings),
        store = MemoryLocalStore() {
    appearance = AppearanceController(store: store);
    session = SessionController(store: store)..auth = auth;
  }

  final FakeProfileService profile;
  final FakeAuthService auth = FakeAuthService();
  final MemoryLocalStore store;
  final bool online;
  late final AppearanceController appearance;
  late final SessionController session;

  Widget app() => ListenableBuilder(
        listenable: appearance,
        builder: (context, _) => MaterialApp(
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: appearance.themeMode,
          home: UserSettingsPage(
            profile: profile,
            appearance: appearance,
            auth: online ? auth : null,
            session: online ? session : null,
            companionName: 'Mochi',
            today: today,
          ),
        ),
      );

  Future<void> pump(WidgetTester tester) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.5;
    addTearDown(tester.view.reset);
    if (online) await tester.runAsync(() => session.signIn(identifier: 'bun', password: 'password1'));
    await tester.pumpWidget(app());
    await tester.pumpAndSettle();
  }
}

Future<void> scrollTo(WidgetTester tester, Finder finder) async {
  await tester.scrollUntilVisible(finder, 200, scrollable: find.byType(Scrollable).first);
  await tester.pumpAndSettle();
}

void main() {
  group('User Settings: profile', () {
    testWidgets('shows sections and the saved values', (tester) async {
      final h = Harness(
          settings: const UserSettings(
              username: 'bun', email: 'bun@example.com', nickname: 'Bunny', birthday: CalendarDate(2004, 2, 29)));
      await h.pump(tester);

      expect(find.text('Preference'), findsOneWidget);
      expect(find.text('Account Management'), findsOneWidget);
      expect(find.text('Notifications'), findsOneWidget);
      expect(find.text('Color Appearance'), findsOneWidget);
      expect(find.text('29 February 2004'), findsOneWidget);
      expect(tester.widget<TextField>(find.byKey(const ValueKey('user-nickname'))).controller!.text, 'Bunny');
      await scrollTo(tester, find.byKey(const ValueKey('sign-out')));
      expect(find.text('Sign Out'), findsOneWidget);
    });

    testWidgets('saves the nickname that fills {{user}}', (tester) async {
      final h = Harness();
      await h.pump(tester);
      await tester.enterText(find.byKey(const ValueKey('user-nickname')), '  Bunbun  ');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('profile-save')));
      await tester.pumpAndSettle();
      expect(h.profile.settingsPatches, [
        {'nickname': 'Bunbun'}
      ]);
      expect(h.profile.settings.nickname, 'Bunbun');
    });

    testWidgets('clearing the nickname sends null', (tester) async {
      final h = Harness(settings: const UserSettings(username: 'bun', email: 'b@x.co', nickname: 'Old'));
      await h.pump(tester);
      await tester.enterText(find.byKey(const ValueKey('user-nickname')), '');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('profile-save')));
      await tester.pumpAndSettle();
      expect(h.profile.settingsPatches, [
        {'nickname': null}
      ]);
    });

    testWidgets('birthday uses the date picker, cannot pick the future, and can be cleared', (tester) async {
      final h = Harness();
      await h.pump(tester);
      await tester.tap(find.byKey(const ValueKey('user-birthday')));
      await tester.pumpAndSettle();

      final picker = tester.widget<DatePickerDialog>(find.byType(DatePickerDialog));
      expect(picker.lastDate, DateTime(2026, 12, 21), reason: 'no future dates');
      expect(picker.firstDate, DateTime(1900, 1, 1));

      // Type a date in the input mode of the native picker.
      await tester.tap(find.byIcon(Icons.edit_outlined));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, '03/15/2001');
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      expect(find.text('15 March 2001'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('profile-save')));
      await tester.pumpAndSettle();
      expect(h.profile.settingsPatches.last, {'birthday': '2001-03-15'});

      await tester.tap(find.byTooltip('Clear Birthday'));
      await tester.pump();
      expect(find.text('Add your birthday'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('profile-save')));
      await tester.pumpAndSettle();
      expect(h.profile.settingsPatches.last, {'birthday': null});
    });

    testWidgets('a future birthday from the server is flagged and cannot be saved', (tester) async {
      final h = Harness(
          settings: const UserSettings(username: 'bun', email: 'b@x.co', birthday: CalendarDate(2027, 1, 1)));
      await h.pump(tester);
      expect(find.text("A birthday can't be in the future"), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('user-nickname')), 'X');
      await tester.pump();
      expect(tester.widget<TextButton>(find.byKey(const ValueKey('profile-save'))).onPressed, isNull);
    });
  });

  group('User Settings: preferences', () {
    testWidgets('Notifications switch saves at once and rolls back on failure', (tester) async {
      final h = Harness();
      await h.pump(tester);
      final toggle = find.byKey(const ValueKey('notifications-switch'));
      expect(tester.widget<Switch>(toggle).value, isTrue);

      await tester.tap(toggle);
      await tester.pumpAndSettle();
      expect(h.profile.settingsPatches.last, {'notificationsEnabled': false});
      expect(tester.widget<Switch>(toggle).value, isFalse);

      h.profile.failNextUpdate = networkError;
      await tester.tap(toggle);
      await tester.pump();
      expect(tester.widget<Switch>(toggle).value, isTrue, reason: 'optimistic');
      await tester.pumpAndSettle();
      expect(tester.widget<Switch>(toggle).value, isFalse, reason: 'rolled back');
      expect(find.text(networkError.message), findsOneWidget);
    });

    testWidgets('Color Appearance switches the whole app without a restart', (tester) async {
      final h = Harness();
      await h.pump(tester);
      BuildContext ctx() => tester.element(find.byType(UserSettingsPage));
      expect(Theme.of(ctx()).brightness, Brightness.light);
      expect(MobPetPalette.of(ctx()).profileBackground, const Color(0xFFFFD8E4));

      await tester.tap(find.byKey(const ValueKey('appearance-tile')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('appearance-dark')));
      await tester.pumpAndSettle();

      expect(h.appearance.preference, AppearancePreference.dark);
      expect(Theme.of(ctx()).brightness, Brightness.dark);
      expect(MobPetPalette.of(ctx()).profileBackground, MobPetPalette.dark.profileBackground);
      expect(h.profile.settingsPatches.last, {'appearance': 'dark'});
      expect(await h.store.read(LocalKeys.appearance), 'dark', reason: 'cached for the next launch');
      expect(find.text('Dark'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('appearance-tile')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('appearance-system')));
      await tester.pumpAndSettle();
      expect(h.appearance.themeMode, ThemeMode.system);
    });
  });

  group('User Settings: account management', () {
    testWidgets('Change Email validates, then updates the shown email', (tester) async {
      final h = Harness();
      await h.pump(tester);
      await scrollTo(tester, find.byKey(const ValueKey('change-email')));
      await tester.tap(find.byKey(const ValueKey('change-email')));
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const ValueKey('new-email')), 'not-an-email');
      await tester.tap(find.byKey(const ValueKey('account-sheet-submit')));
      await tester.pumpAndSettle();
      expect(find.text('Enter a valid email address'), findsOneWidget);
      expect(find.text('Enter your current password'), findsOneWidget);
      expect(h.auth.calls, isNot(contains('changeEmail')));

      await tester.enterText(find.byKey(const ValueKey('new-email')), 'New@Example.com');
      await tester.enterText(find.byKey(const ValueKey('email-current-password')), 'password1');
      await tester.tap(find.byKey(const ValueKey('account-sheet-submit')));
      await tester.pumpAndSettle();

      expect(h.auth.calls, contains('changeEmail'));
      expect(find.text('Your email is now new@example.com.'), findsOneWidget);
      expect(h.session.user!.email, 'new@example.com');
    });

    testWidgets('Change Email shows the server error and keeps the sheet open', (tester) async {
      final h = Harness();
      await h.pump(tester);
      await scrollTo(tester, find.byKey(const ValueKey('change-email')));
      await tester.tap(find.byKey(const ValueKey('change-email')));
      await tester.pumpAndSettle();
      h.auth.failNext = wrongPassword;
      await tester.enterText(find.byKey(const ValueKey('new-email')), 'new@example.com');
      await tester.enterText(find.byKey(const ValueKey('email-current-password')), 'nope');
      await tester.tap(find.byKey(const ValueKey('account-sheet-submit')));
      await tester.pumpAndSettle();
      expect(find.text('Your current password is incorrect.'), findsOneWidget);
      expect(find.text('Change Email'), findsWidgets);
    });

    testWidgets('Change Password checks the rules and the confirmation, then keeps this device signed in',
        (tester) async {
      final h = Harness();
      await h.pump(tester);
      final oldToken = h.session.token;
      await scrollTo(tester, find.byKey(const ValueKey('change-password')));
      await tester.tap(find.byKey(const ValueKey('change-password')));
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const ValueKey('current-password')), 'password1');
      await tester.enterText(find.byKey(const ValueKey('new-password')), 'short');
      await tester.enterText(find.byKey(const ValueKey('confirm-password')), 'other');
      await tester.tap(find.byKey(const ValueKey('account-sheet-submit')));
      await tester.pumpAndSettle();
      expect(find.text('At least 8 characters'), findsOneWidget);
      expect(find.text('Passwords do not match'), findsOneWidget);

      await tester.enterText(find.byKey(const ValueKey('new-password')), 'betterpass2');
      await tester.enterText(find.byKey(const ValueKey('confirm-password')), 'betterpass2');
      await tester.tap(find.byKey(const ValueKey('account-sheet-submit')));
      await tester.pumpAndSettle();

      expect(h.auth.calls, contains('changePassword'));
      expect(h.session.status, SessionStatus.signedIn);
      expect(h.session.token, isNot(oldToken), reason: 'the session was rotated');
      expect(await h.store.read(LocalKeys.sessionToken), h.session.token);
    });

    testWidgets('Delete Account needs DELETE and the password, then signs out', (tester) async {
      final h = Harness();
      await h.pump(tester);
      await scrollTo(tester, find.byKey(const ValueKey('delete-account')));
      await tester.tap(find.byKey(const ValueKey('delete-account')));
      await tester.pumpAndSettle();
      expect(find.textContaining('cannot be used for a new account'), findsOneWidget);

      FilledButton submit() => tester.widget<FilledButton>(find.byKey(const ValueKey('account-sheet-submit')));
      expect(submit().onPressed, isNull);
      await tester.enterText(find.byKey(const ValueKey('delete-confirmation')), 'delete');
      await tester.enterText(find.byKey(const ValueKey('delete-password')), 'password1');
      await tester.pump();
      expect(submit().onPressed, isNull, reason: 'must be typed exactly');
      await tester.enterText(find.byKey(const ValueKey('delete-confirmation')), 'DELETE');
      await tester.pump();
      expect(submit().onPressed, isNotNull);

      await tester.tap(find.byKey(const ValueKey('account-sheet-submit')));
      await tester.pumpAndSettle();
      expect(h.auth.lastDeletePassword, 'password1');
      expect(h.session.status, SessionStatus.signedOut);
      expect(h.session.notice, 'Your account was deleted.');
      expect(await h.store.read(LocalKeys.sessionToken), isNull);
    });

    testWidgets('Sign Out asks first; Cancel keeps the session', (tester) async {
      final h = Harness();
      await h.pump(tester);
      await scrollTo(tester, find.byKey(const ValueKey('sign-out')));

      await tester.tap(find.byKey(const ValueKey('sign-out')));
      await tester.pumpAndSettle();
      expect(find.text('Sign out?'), findsOneWidget);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(h.session.status, SessionStatus.signedIn);
      expect(h.auth.calls, isNot(contains('logout')));

      await tester.tap(find.byKey(const ValueKey('sign-out')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('confirm-sign-out')));
      await tester.pumpAndSettle();
      expect(h.auth.calls, contains('logout'));
      expect(h.session.status, SessionStatus.signedOut);
      expect(await h.store.read(LocalKeys.sessionToken), isNull);
    });

    testWidgets('offline preview: account actions and Sign Out disabled', (tester) async {
      final h = Harness(online: false);
      await h.pump(tester);
      await scrollTo(tester, find.byKey(const ValueKey('delete-account')));
      expect(find.text('Needs the MobPet server'), findsWidgets);
      await tester.tap(find.byKey(const ValueKey('change-email')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('new-email')), findsNothing);
      await scrollTo(tester, find.byKey(const ValueKey('sign-out')));
      expect(tester.widget<TextButton>(find.byKey(const ValueKey('sign-out'))).onPressed, isNull,
          reason: 'shown at the bottom, but there is no account to sign out of');
    });
  });
}
