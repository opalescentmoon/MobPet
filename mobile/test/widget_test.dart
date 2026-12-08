import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:mobile/controllers/chat_controller.dart';
import 'package:mobile/models/character.dart';
import 'package:mobile/models/chat_message.dart';
import 'package:mobile/models/filter_result.dart';
import 'package:mobile/pages/chat.dart';
import 'package:mobile/services/chat_service.dart';
import 'package:mobile/services/message_filter.dart';
import 'package:mobile/services/mock_chat_service.dart';
import 'package:mobile/theme/app_colors.dart';
import 'package:mobile/widgets/chat_input.dart';

const _character = Character(id: 'test', name: 'Mochi');

/// Records what reaches the "AI".
class _RecordingService implements ChatService {
  final received = <String>[];
  ChatResponse response = const ChatResponse.reply('Hi there!');
  Object? error;

  @override
  Future<ChatResponse> sendMessage({
    required Character character,
    required String message,
    required List<ChatMessage> history,
  }) async {
    received.add(message);
    await Future<void>.delayed(const Duration(milliseconds: 10));
    if (error != null) throw error!;
    return response;
  }
}

void main() {
  group('PlaceholderMessageFilter', () {
    const filter = PlaceholderMessageFilter();

    test('allows a normal message', () async {
      final result = await filter.checkMessage('Hello!');
      expect(result.status, FilterStatus.allowed);
      expect(result.reason, isNull);
    });

    test('blocks empty and keyword messages with a reason', () async {
      expect((await filter.checkMessage('   ')).isBlocked, isTrue);
      final result =
          await filter.checkMessage('so PLACEHOLDER_BLOCKED_KEYWORD here');
      expect(result.status, FilterStatus.blocked);
      expect(result.reason, isNotNull);
    });

    test('result serialises to the backend JSON shape', () {
      expect(const FilterResult.allowed().toJson(),
          {'status': 'allowed', 'reason': null});
      final parsed =
          FilterResult.fromJson({'status': 'blocked', 'reason': 'x'});
      expect(parsed.isBlocked, isTrue);
    });
  });

  group('ChatController', () {
    late _RecordingService service;
    late ChatController controller;

    setUp(() {
      service = _RecordingService();
      controller = ChatController(
        character: _character,
        chatService: service,
        messageFilter: const PlaceholderMessageFilter(),
      );
    });

    test('allowed message goes to the service and gets a reply', () async {
      expect(await controller.send('hello'), SendOutcome.accepted);
      expect(controller.isTyping, isTrue);
      await Future<void>.delayed(const Duration(milliseconds: 30));

      expect(service.received, ['hello']);
      expect(controller.isTyping, isFalse);
      expect(controller.messages.map((m) => m.role),
          [ChatRole.user, ChatRole.assistant]);
    });

    test('blocked message never reaches the service', () async {
      final outcome = await controller.send('placeholder_blocked_keyword');
      expect(outcome, SendOutcome.blocked);
      expect(service.received, isEmpty);
      expect(controller.messages.single.role, ChatRole.notice);
    });

    test('ignores a second send while busy', () async {
      await controller.send('one');
      expect(await controller.send('two'), SendOutcome.ignored);
      await Future<void>.delayed(const Duration(milliseconds: 30));
      expect(service.received, ['one']);
    });

    test('backend-side block shows a notice', () async {
      service.response = const ChatResponse.blocked(
          FilterResult.blocked('This message cannot be processed.'));
      await controller.send('hi');
      await Future<void>.delayed(const Duration(milliseconds: 30));
      expect(controller.messages.last.role, ChatRole.notice);
    });

    test('failure marks message failed, retry recovers', () async {
      service.error = const ChatServiceException();
      await controller.send('hi');
      await Future<void>.delayed(const Duration(milliseconds: 30));
      final failed = controller.messages.first;
      expect(failed.isFailed, isTrue);
      expect(controller.messages.last.isNotice, isTrue);

      service.error = null;
      await controller.retry(failed.id);
      expect(controller.messages.map((m) => m.role),
          [ChatRole.user, ChatRole.assistant]);
      expect(controller.messages.first.isFailed, isFalse);
    });
  });

  group('ChatPage', () {
    Future<void> pumpPage(WidgetTester tester) => tester.pumpWidget(
          MaterialApp(
            home: ChatPage(
              character: _character,
              chatService: MockChatService(
                responseDelay: const Duration(milliseconds: 300),
              ),
            ),
          ),
        );

    SendButton sendButton(WidgetTester tester) =>
        tester.widget<SendButton>(find.byType(SendButton));

    testWidgets('shows character name in the header', (tester) async {
      await pumpPage(tester);
      expect(find.text('Mochi'), findsOneWidget);
      expect(find.text('Type a message...'), findsOneWidget);
    });

    testWidgets('send button activates with text, full send flow',
        (tester) async {
      await pumpPage(tester);
      expect(sendButton(tester).active, isFalse);

      await tester.enterText(find.byType(TextField), 'hello');
      await tester.pump();
      expect(sendButton(tester).active, isTrue);

      await tester.tap(find.byType(SendButton));
      await tester.pump();
      await tester.pump();

      // User bubble is shown, input cleared, typing indicator visible.
      expect(find.text('hello'), findsOneWidget);
      expect(find.bySemanticsLabel('Typing'), findsOneWidget);
      final field = tester.widget<TextField>(find.byType(TextField));
      expect(field.controller!.text, isEmpty);
      expect(sendButton(tester).active, isFalse);

      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump(const Duration(milliseconds: 400));
      expect(find.bySemanticsLabel('Typing'), findsNothing);
      // One user bubble + one reply bubble (two timestamps).
      expect(find.textContaining(':'), findsNWidgets(2));
    });

    testWidgets('blocked message shows notice and keeps the text',
        (tester) async {
      await pumpPage(tester);
      await tester.enterText(
          find.byType(TextField), 'placeholder_blocked_keyword');
      await tester.pump();
      await tester.tap(find.byType(SendButton));
      await tester.pumpAndSettle();

      expect(find.textContaining("can't reply to that one"), findsOneWidget);
      final field = tester.widget<TextField>(find.byType(TextField));
      expect(field.controller!.text, 'placeholder_blocked_keyword');
    });

    testWidgets('active send button uses the spec colour', (tester) async {
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: SendButton(active: true, onPressed: () {})),
      ));
      await tester.pumpAndSettle();
      final box = tester.widget<AnimatedContainer>(
          find.byType(AnimatedContainer));
      expect((box.decoration as BoxDecoration).color, AppColors.sendButton);
      final icon = tester.widget<Icon>(find.byIcon(Icons.send_rounded));
      expect(icon.color, AppColors.inputField);
    });
  });
}
