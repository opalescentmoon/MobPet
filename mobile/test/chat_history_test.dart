import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/controllers/appearance_controller.dart';
import 'package:mobile/controllers/chat_controller.dart';
import 'package:mobile/controllers/session_controller.dart';
import 'package:mobile/main.dart';
import 'package:mobile/models/chat_message.dart';
import 'package:mobile/pages/sign_in.dart';
import 'package:mobile/services/api_client.dart';
import 'package:mobile/services/chat_service.dart';
import 'package:mobile/services/local_store.dart';
import 'package:mobile/services/message_filter.dart';

import 'session_app_test.dart' show FakePush;
import 'support/fakes.dart';
import 'support/overlay_fakes.dart';
import 'support/profile_fakes.dart';

ChatMessage saved(String id, ChatRole role, String text) =>
    ChatMessage(id: 'saved_$id', role: role, text: text, timestamp: DateTime(2026, 12, 23, 9));

List<(ChatRole, String)> shown(ChatController c) => [for (final m in c.messages) (m.role, m.text)];

void main() {
  group('reading the saved chat', () {
    test('turns the server messages into chat bubbles', () {
      final m = ChatMessage.fromHistoryJson({
        'id': '0193f0a1-0000-7000-8000-000000000001',
        'role': 'assistant',
        'content': 'Hi Bun!',
        'createdAt': '2026-12-23T02:00:00.000Z',
      })!;
      expect(m.role, ChatRole.assistant);
      expect(m.text, 'Hi Bun!');
      expect(m.id, 'saved_0193f0a1-0000-7000-8000-000000000001');
      expect(m.timestamp, DateTime.utc(2026, 12, 23, 2).toLocal());
      expect(m.isConversationTurn, isTrue, reason: 'sent as history with the next message');
    });

    test('skips anything it cannot show', () {
      expect(ChatMessage.fromHistoryJson({'id': '1', 'role': 'system', 'content': 'x', 'createdAt': '2026-12-23T02:00:00Z'}), isNull);
      expect(ChatMessage.fromHistoryJson({'id': '1', 'role': 'user', 'createdAt': '2026-12-23T02:00:00Z'}), isNull);
      expect(ChatMessage.fromHistoryJson({'id': '1', 'role': 'user', 'content': 'x', 'createdAt': 'soon'}), isNull);
    });
  });

  group('ChatController.restore', () {
    late ScriptedChatService service;
    late ChatController c;
    setUp(() {
      service = ScriptedChatService((m) => ChatReply(reply: 're: $m'));
      c = ChatController(character: testCharacter, chatService: service, messageFilter: const InputValidationFilter());
    });
    tearDown(() => c.dispose());

    test('shows the saved chat, and sends it as history with the next message', () async {
      c.restore([saved('1', ChatRole.user, 'hello'), saved('2', ChatRole.assistant, 'Hi!')]);
      expect(shown(c), [(ChatRole.user, 'hello'), (ChatRole.assistant, 'Hi!')]);

      await c.send('again');
      await Future<void>.delayed(const Duration(milliseconds: 50)); // the fake replies after 10 ms
      expect(service.histories.last.map((m) => m.text), ['hello', 'Hi!']);
      expect(shown(c).last, (ChatRole.assistant, 're: again'));
    });

    test('goes before messages sent while it was loading, without doubling them', () async {
      await c.send('new');
      await Future<void>.delayed(const Duration(milliseconds: 50)); // the fake replies after 10 ms
      // The server's copy already includes the exchange just sent.
      c.restore([
        saved('1', ChatRole.user, 'old'),
        saved('2', ChatRole.assistant, 'old reply'),
        saved('3', ChatRole.user, 'new'),
        saved('4', ChatRole.assistant, 're: new'),
      ]);
      expect(shown(c), [
        (ChatRole.user, 'old'),
        (ChatRole.assistant, 'old reply'),
        (ChatRole.user, 'new'),
        (ChatRole.assistant, 're: new'),
      ]);
    });

    test('an empty history changes nothing', () {
      var notified = 0;
      c.addListener(() => notified++);
      c.restore(const []);
      expect(c.messages, isEmpty);
      expect(notified, 0);
    });
  });

  group('signing out and back in', () {
    testWidgets('the chat is still there', (tester) async {
      final store = MemoryLocalStore();
      final auth = FakeAuthService();
      final session = SessionController(store: store)..auth = auth;
      final appearance = AppearanceController(store: MemoryLocalStore());
      await tester.runAsync(appearance.load);
      await tester.runAsync(session.restore);
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.5;
      addTearDown(tester.view.reset);

      // Stands in for the backend: every reply is saved with its message.
      final profile = FakeProfileService();
      var n = 0;
      ChatReply reply(String m) {
        final r = 'Reply to $m';
        profile.history = [
          ...profile.history,
          saved('${n++}', ChatRole.user, m),
          saved('${n++}', ChatRole.assistant, r),
        ];
        return ChatReply(reply: r);
      }

      await tester.pumpWidget(MobPetApp(
        appearance: appearance,
        online: OnlineServices(session: session, profile: profile, push: FakePush()),
        chatServiceFactory: () => ScriptedChatService(reply),
        petOverlay: FakePetOverlay(),
      ));
      await tester.pumpAndSettle();

      Future<void> signIn() async {
        await tester.enterText(find.byKey(const ValueKey('signin-identifier')), 'bun');
        await tester.enterText(find.byKey(const ValueKey('auth-password')), 'password1');
        await tester.tap(find.byKey(const ValueKey('auth-submit')));
        await tester.pumpAndSettle();
      }

      await signIn();
      await tester.tap(find.byKey(const ValueKey('home-chat')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'remember me?');
      await tester.testTextInput.receiveAction(TextInputAction.send);
      await tester.pumpAndSettle();
      expect(find.text('Reply to remember me?'), findsOneWidget);

      // Sign Out from Settings (opened from the chat header).
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('home-settings')));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.byKey(const ValueKey('sign-out')), 200,
          scrollable: find.byType(Scrollable).first);
      await tester.tap(find.byKey(const ValueKey('sign-out')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('confirm-sign-out')));
      await tester.pumpAndSettle();
      expect(find.byType(SignInPage), findsOneWidget);

      await signIn();
      await tester.tap(find.byKey(const ValueKey('home-chat')));
      await tester.pumpAndSettle();
      expect(find.text('remember me?'), findsOneWidget);
      expect(find.text('Reply to remember me?'), findsOneWidget);
    });

    testWidgets('a history that fails to load leaves the chat usable', (tester) async {
      final store = MemoryLocalStore();
      final session = SessionController(store: store)..auth = FakeAuthService();
      final appearance = AppearanceController(store: MemoryLocalStore());
      await tester.runAsync(appearance.load);
      await tester.runAsync(session.restore);
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.5;
      addTearDown(tester.view.reset);
      final profile = FakeProfileService()..failHistoryLoad = const ApiException(statusCode: 500, code: 'INTERNAL', message: 'down');

      await tester.pumpWidget(MobPetApp(
        appearance: appearance,
        online: OnlineServices(session: session, profile: profile, push: FakePush()),
        chatServiceFactory: () => ScriptedChatService((m) => ChatReply(reply: 'ok')),
        petOverlay: FakePetOverlay(),
      ));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('signin-identifier')), 'bun');
      await tester.enterText(find.byKey(const ValueKey('auth-password')), 'password1');
      await tester.tap(find.byKey(const ValueKey('auth-submit')));
      await tester.pumpAndSettle();

      expect(profile.historyLoads, 1);
      await tester.tap(find.byKey(const ValueKey('home-chat')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), 'hi');
      await tester.testTextInput.receiveAction(TextInputAction.send);
      await tester.pumpAndSettle();
      expect(find.text('ok'), findsOneWidget);
    });
  });
}
