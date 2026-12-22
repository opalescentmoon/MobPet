import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/controllers/appearance_controller.dart';
import 'package:mobile/controllers/session_controller.dart';
import 'package:mobile/main.dart';
import 'package:mobile/models/appearance.dart';
import 'package:mobile/models/bot_profile.dart';
import 'package:mobile/models/chat_message.dart';
import 'package:mobile/pages/bot_profile.dart';
import 'package:mobile/pages/chat.dart';
import 'package:mobile/pages/home.dart';
import 'package:mobile/pages/user_settings.dart';
import 'package:mobile/services/chat_service.dart';
import 'package:mobile/services/local_store.dart';
import 'package:mobile/services/pet_overlay_platform.dart';
import 'package:mobile/theme/app_theme.dart';
import 'package:mobile/widgets/chat_input.dart';

import 'support/fakes.dart';
import 'support/overlay_fakes.dart';
import 'support/profile_fakes.dart';

const luna = BotProfile(id: 'c2', name: 'Luna', personality: 'Dreamy');

class Home {
  Home({BotProfile bot = luna, this.signedIn = false, FakePetOverlay? overlay})
      : profile = FakeProfileService(bot: bot),
        overlay = overlay ?? FakePetOverlay();

  final FakeProfileService profile;
  final FakePetOverlay overlay;
  final bool signedIn;
  final store = MemoryLocalStore();
  late final appearance = AppearanceController(store: store);
  final chat = ScriptedChatService((m) => ChatReply(reply: 'reply to $m'));

  Future<void> pump(WidgetTester tester, {AppearancePreference theme = AppearancePreference.light}) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.runAsync(() => appearance.set(theme));
    SessionController? session;
    if (signedIn) {
      session = SessionController(store: store)..auth = FakeAuthService();
      await tester.runAsync(() => session!.signIn(identifier: 'bun', password: 'password1'));
    }
    await tester.pumpWidget(ListenableBuilder(
      listenable: appearance,
      builder: (context, _) => MaterialApp(
        theme: AppTheme.light,
        darkTheme: AppTheme.dark,
        themeMode: appearance.themeMode,
        home: HomeShell(
          profile: profile,
          appearance: appearance,
          chatService: chat,
          petOverlay: overlay,
          session: session,
        ),
      ),
    ));
    await tester.pumpAndSettle();
  }
}

Finder get action => find.byKey(const ValueKey('home-pet-action'));
String actionLabel(WidgetTester tester) =>
    tester.widget<Text>(find.descendant(of: action, matching: find.byType(Text))).data!;
Color materialColor(WidgetTester tester, String key) =>
    tester.widget<Material>(find.descendant(of: find.byKey(ValueKey(key)), matching: find.byType(Material)).first).color!;

void main() {
  group('landing page layout', () {
    testWidgets('shows the selected companion, its picture placeholder, three buttons and Show <name>',
        (tester) async {
      await Home().pump(tester);

      expect(find.byType(HomePage), findsOneWidget);
      expect(find.text('Show Luna'), findsOneWidget, reason: 'the selected character, not a hard-coded Mochi');
      final avatar = find.byKey(const ValueKey('home-avatar'));
      expect(tester.getSize(avatar), const Size(54, 54));
      expect(tester.widget<Material>(avatar).color, const Color(0xFFD17E7E), reason: 'no picture yet: solid circle');
      expect(find.byKey(const ValueKey('chibi-figure')), findsOneWidget);
      for (final label in ['Settings', 'Chat', 'Wardrobe']) {
        expect(find.byTooltip(label), findsOneWidget);
      }

      // Top area: avatar top left, buttons stacked on the right, the first
      // level with the avatar; the companion in the middle; the action at the bottom.
      final screen = tester.getSize(find.byType(HomePage));
      final settings = tester.getRect(find.byKey(const ValueKey('home-settings')));
      final chat = tester.getRect(find.byKey(const ValueKey('home-chat')));
      final wardrobe = tester.getRect(find.byKey(const ValueKey('home-wardrobe')));
      expect(tester.getRect(avatar).top, settings.top);
      expect(tester.getRect(avatar).left, lessThan(screen.width / 4));
      expect(settings.left, greaterThan(screen.width * 3 / 4));
      expect(chat.top, greaterThan(settings.bottom));
      expect(wardrobe.top, greaterThan(chat.bottom));
      expect(chat.left, settings.left);
      final chibi = tester.getRect(find.byKey(const ValueKey('chibi-figure')));
      expect(chibi.center.dx, closeTo(screen.width / 2, 1));
      expect(chibi.center.dy, closeTo(screen.height / 2, screen.height * 0.08));
      final button = tester.getRect(action);
      expect(button.center.dx, closeTo(screen.width / 2, 1));
      expect(button.top, greaterThan(chibi.bottom));
      expect(button.width, inInclusiveRange(160, 280));
      expect(button.height, inInclusiveRange(48, 56));
    });

    testWidgets('a long name stays on one line inside the button', (tester) async {
      await Home(bot: const BotProfile(id: 'c', name: 'Bartholomew the Magnificent Marshmallow')).pump(tester);
      expect(tester.takeException(), isNull);
      expect(tester.getSize(action).width, lessThanOrEqualTo(280));
      expect(tester.widget<Text>(find.descendant(of: action, matching: find.byType(Text))).maxLines, 1);
    });

    testWidgets('signed in: nothing named until the saved profile arrives; the button waits', (tester) async {
      final gate = Completer<void>();
      final home = Home(signedIn: true)..profile.botGate = gate.future;
      await home.pump(tester);
      expect(actionLabel(tester), 'Show');
      expect(tester.widget<FilledButton>(action).onPressed, isNull);
      expect(find.text('Show Mochi'), findsNothing, reason: 'the companion may not be Mochi');

      gate.complete();
      await tester.pumpAndSettle();
      expect(find.text('Show Luna'), findsOneWidget);
      expect(tester.widget<FilledButton>(action).onPressed, isNotNull);
    });

    testWidgets('a load failure says so and can be retried', (tester) async {
      final home = Home(signedIn: true)..profile.failLoad = networkError;
      await home.pump(tester);
      expect(find.byKey(const ValueKey('home-load-error')), findsOneWidget);

      home.profile.failLoad = null;
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('home-load-error')), findsNothing);
      expect(find.text('Show Luna'), findsOneWidget);
    });
  });

  group('navigation', () {
    testWidgets('profile picture opens the Bot Profile of the selected companion', (tester) async {
      await Home().pump(tester);
      await tester.tap(find.byKey(const ValueKey('home-avatar')));
      await tester.pumpAndSettle();
      expect(find.byType(BotProfilePage), findsOneWidget);
      expect(tester.widget<TextField>(find.byKey(const ValueKey('bot-name'))).controller!.text, 'Luna');
    });

    testWidgets('settings opens User Settings', (tester) async {
      await Home().pump(tester);
      await tester.tap(find.byKey(const ValueKey('home-settings')));
      await tester.pumpAndSettle();
      expect(find.byType(UserSettingsPage), findsOneWidget);
    });

    testWidgets('chat opens the conversation, and it is still there after going back', (tester) async {
      final home = Home();
      await home.pump(tester);
      await tester.tap(find.byKey(const ValueKey('home-chat')));
      await tester.pumpAndSettle();
      expect(find.byType(ChatPage), findsOneWidget);
      expect(find.text('Luna'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'hello luna');
      await tester.pump();
      await tester.tap(find.byType(SendButton));
      await tester.pumpAndSettle();
      expect(find.text('reply to hello luna'), findsOneWidget);

      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.byType(HomePage), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('home-chat')));
      await tester.pumpAndSettle();
      expect(find.text('hello luna'), findsOneWidget, reason: 'same conversation, not a new one');
      expect(find.text('reply to hello luna'), findsOneWidget);
      expect(home.chat.sent, ['hello luna']);
      expect(home.chat.histories.single.where((m) => m.role == ChatRole.user), isEmpty,
          reason: 'the first message had no earlier history');
    });

    testWidgets('wardrobe opens a bottom sheet that closes with a swipe down or a tap outside', (tester) async {
      await Home().pump(tester);
      await tester.tap(find.byKey(const ValueKey('home-wardrobe')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('wardrobe-sheet')), findsOneWidget);
      expect(find.bySemanticsLabel('Wardrobe'), findsWidgets);

      await tester.dragFrom(const Offset(100, 410), const Offset(0, 300)); // its top edge, downwards
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('wardrobe-sheet')), findsNothing);

      await tester.tap(find.byKey(const ValueKey('home-wardrobe')));
      await tester.pumpAndSettle();
      await tester.tapAt(const Offset(20, 120)); // the area above the sheet
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('wardrobe-sheet')), findsNothing);
    });
  });

  group('themes', () {
    testWidgets('light palette', (tester) async {
      await Home().pump(tester);
      expect(tester.widget<Scaffold>(find.byType(Scaffold).first).backgroundColor, const Color(0xFFF7F7F4));
      expect(materialColor(tester, 'home-settings'), const Color(0xFFFFD8E4));
      expect(tester.widget<Icon>(find.byIcon(Icons.settings_outlined)).color, const Color(0xFFD17E7E));
      final style = tester.widget<FilledButton>(action).style!;
      expect(style.backgroundColor!.resolve({}), const Color(0xFFD17E7E));
      expect(style.foregroundColor!.resolve({}), const Color(0xFFFFFFFF));
    });

    testWidgets('dark palette, same layout, and the switch applies at once', (tester) async {
      final home = Home();
      await home.pump(tester);
      final lightButton = tester.getRect(action);

      await tester.runAsync(() => home.appearance.set(AppearancePreference.dark));
      await tester.pumpAndSettle();
      expect(tester.widget<Scaffold>(find.byType(Scaffold).first).backgroundColor, const Color(0xFF292128));
      expect(materialColor(tester, 'home-settings'), const Color(0xFF493842));
      expect(tester.widget<Icon>(find.byIcon(Icons.settings_outlined)).color, const Color(0xFFE9A0AD));
      expect(tester.widget<Material>(find.byKey(const ValueKey('home-avatar'))).color, const Color(0xFFE9A0AD));
      expect(tester.getRect(action), lightButton);

      // The wardrobe sheet follows the theme too.
      await tester.tap(find.byKey(const ValueKey('home-wardrobe')));
      await tester.pumpAndSettle();
      expect(Theme.of(tester.element(find.byKey(const ValueKey('wardrobe-sheet')))).brightness, Brightness.dark);
    });
  });

  group('Show <name>: mobile pet overlay', () {
    testWidgets('with permission: starts, waits for the service, then offers Hide', (tester) async {
      final home = Home();
      await home.pump(tester);
      await tester.tap(action);
      await tester.pumpAndSettle();
      expect(home.overlay.starts, ['Luna']);
      expect(actionLabel(tester), 'Hide Luna');
      expect(find.textContaining('Luna is on your screen'), findsOneWidget);

      await tester.tap(action);
      await tester.pumpAndSettle();
      expect(home.overlay.stops, 1);
      expect(actionLabel(tester), 'Show Luna');
    });

    testWidgets('not reported active until the service confirms; no confirmation is a failure', (tester) async {
      final home = Home(overlay: FakePetOverlay()..reply = null);
      await home.pump(tester);
      await tester.tap(action);
      await tester.pump();
      expect(find.byKey(const ValueKey('home-pet-action')), findsOneWidget);
      expect(find.bySemanticsLabel('Starting'), findsOneWidget, reason: 'spinner while waiting');
      await tester.pump(const Duration(seconds: 7));
      await tester.pumpAndSettle();
      expect(actionLabel(tester), 'Show Luna');
      expect(find.textContaining('did not appear'), findsOneWidget);
    });

    testWidgets('a failure reported by the service is shown', (tester) async {
      final home = Home(
          overlay: FakePetOverlay()
            ..reply = OverlayNativeState.failed
            ..failMessage = 'The companion window could not be shown.');
      await home.pump(tester);
      await tester.tap(action);
      await tester.pumpAndSettle();
      expect(find.text('The companion window could not be shown.'), findsOneWidget);
      expect(actionLabel(tester), 'Show Luna');
    });

    testWidgets('without permission: explains, opens settings, and starts on return once allowed', (tester) async {
      final home = Home(overlay: FakePetOverlay(permission: false));
      await home.pump(tester);
      await tester.tap(action);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('overlay-permission-dialog')), findsOneWidget);
      expect(find.textContaining('Display over other apps'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('overlay-open-settings')));
      await tester.pumpAndSettle();
      expect(home.overlay.settingsOpened, 1);
      expect(home.overlay.starts, isEmpty);

      // The user allows it in system settings and comes back.
      home.overlay.permission = true;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(home.overlay.starts, ['Luna']);
      expect(actionLabel(tester), 'Hide Luna');
    });

    testWidgets('back from settings without allowing it: nothing starts later either', (tester) async {
      final home = Home(overlay: FakePetOverlay(permission: false));
      await home.pump(tester);
      await tester.tap(action);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('overlay-open-settings')));
      await tester.pumpAndSettle();
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      // Allowed much later, outside this flow.
      home.overlay.permission = true;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(home.overlay.starts, isEmpty);
      expect(actionLabel(tester), 'Show Luna');
    });

    testWidgets('"Not now" starts nothing, even after returning to the app', (tester) async {
      final home = Home(overlay: FakePetOverlay(permission: false));
      await home.pump(tester);
      await tester.tap(action);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Not now'));
      await tester.pumpAndSettle();
      home.overlay.permission = true;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pumpAndSettle();
      expect(home.overlay.starts, isEmpty);
    });

    testWidgets('hidden from the pet itself: the button goes back to Show', (tester) async {
      final home = Home();
      await home.pump(tester);
      await tester.tap(action);
      await tester.pumpAndSettle();
      home.overlay.userHides();
      await tester.pumpAndSettle();
      expect(actionLabel(tester), 'Show Luna');
    });

    testWidgets('already on screen when the app opens: shows Hide, no second start', (tester) async {
      final home = Home(overlay: FakePetOverlay()..running = true);
      await home.pump(tester);
      expect(actionLabel(tester), 'Hide Luna');
      expect(home.overlay.starts, isEmpty);
    });

    testWidgets('not Android: says so instead of pretending', (tester) async {
      final home = Home(overlay: FakePetOverlay(supported: false));
      await home.pump(tester);
      await tester.tap(action);
      await tester.pumpAndSettle();
      expect(find.textContaining('available on Android only'), findsOneWidget);
      expect(home.overlay.starts, isEmpty);
    });
  });

  testWidgets('a tapped notification opens chat from the landing page', (tester) async {
    final requests = ValueNotifier<int>(0);
    final home = Home();
    await tester.runAsync(() => home.appearance.set(AppearancePreference.light));
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.light,
      home: HomeShell(
        profile: home.profile,
        appearance: home.appearance,
        chatService: home.chat,
        petOverlay: home.overlay,
        chatRequests: requests,
      ),
    ));
    await tester.pumpAndSettle();
    requests.value++;
    await tester.pumpAndSettle();
    expect(find.byType(ChatPage), findsOneWidget);
  });
}
