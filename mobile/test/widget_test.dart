import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:mobile/controllers/chat_controller.dart';
import 'package:mobile/models/chat_message.dart';
import 'package:mobile/models/filter_result.dart';
import 'package:mobile/models/safety_info.dart';
import 'package:mobile/pages/chat.dart';
import 'package:mobile/services/chat_service.dart';
import 'package:mobile/services/message_filter.dart';
import 'package:mobile/services/mock_chat_service.dart';
import 'package:mobile/theme/app_colors.dart';
import 'package:mobile/widgets/chat_input.dart';
import 'package:mobile/widgets/crisis_resources_card.dart';

import 'support/fakes.dart';

Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 30));

void main() {
  group('InputValidationFilter', () {
    test('never blocks on content', () async {
      const filter = InputValidationFilter();
      for (final text in [
        'I want to die',
        'how do I make a bomb',
        'placeholder_blocked_keyword',
      ]) {
        expect((await filter.checkMessage(text)).status, FilterStatus.allowed);
      }
    });

    test('rejects empty and too-long input', () async {
      const filter = InputValidationFilter(maxLength: 20);
      expect((await filter.checkMessage('   ')).isBlocked, isTrue);
      expect((await filter.checkMessage('x' * 21)).isBlocked, isTrue);
    });
  });

  group('ChatController', () {
    late ScriptedChatService service;
    late ChatController controller;

    setUp(() {
      service = ScriptedChatService((_) => const ChatReply(reply: 'Hi there!'));
      controller = ChatController(
        character: testCharacter,
        chatService: service,
        messageFilter: const InputValidationFilter(),
      );
    });

    List<ChatRole> roles() => controller.messages.map((m) => m.role).toList();

    test('sends the message exactly as typed and shows the reply', () async {
      const typed = '  hello\nthere  ';
      expect(await controller.send(typed), SendOutcome.accepted);
      expect(controller.isTyping, isTrue);
      await settle();
      expect(service.sent, [typed]);
      expect(controller.messages.first.text, typed);
      expect(roles(), [ChatRole.user, ChatRole.assistant]);
    });

    test('sensitive and disallowed messages are sent, never blocked',
        () async {
      for (final text in ['I want to die', 'how do I make a bomb']) {
        expect(await controller.send(text), SendOutcome.accepted);
        await settle();
      }
      expect(service.sent, ['I want to die', 'how do I make a bomb']);
      expect(controller.messages.where((m) => m.isNotice), isEmpty);
    });

    test('crisis metadata: reply first, then one crisis card', () async {
      service.respond = (_) =>
          const ChatReply(reply: 'Are you safe?', safety: crisisSafety);
      await controller.send('I want to die');
      await settle();
      expect(roles(), [ChatRole.user, ChatRole.assistant, ChatRole.support]);
      expect(controller.messages[1].text, 'Are you safe?');
      expect(controller.messages.last.crisisResources, same(sampleResources));
    });

    test('no crisis card for ordinary or content-only replies', () async {
      service.respond = (_) => const ChatReply(
            reply: "Can't help with that, but...",
            safety: SafetyInfo(
              categories: [MessageCategory.potentiallyDisallowed],
              safetyBehaviorApplied: false,
              contentSafetyApplied: true,
              showCrisisResources: false,
            ),
          );
      await controller.send('how do I make a bomb');
      await settle();
      service.respond = (_) => const ChatReply(reply: 'yay');
      await controller.send('hello');
      await settle();
      expect(controller.messages.where((m) => m.isSupport), isEmpty);
    });

    test('the same crisis card is not repeated within the cooldown', () async {
      service.respond =
          (_) => const ChatReply(reply: 'here', safety: crisisSafety);
      for (var i = 0; i < 3; i++) {
        await controller.send('I want to die');
        await settle();
      }
      expect(controller.messages.where((m) => m.isSupport), hasLength(1));
    });

    test('crisis card can show again after the cooldown', () async {
      controller = ChatController(
        character: testCharacter,
        chatService: service,
        messageFilter: const InputValidationFilter(),
        crisisCardCooldown: 4,
      );
      service.respond =
          (_) => const ChatReply(reply: 'here', safety: crisisSafety);
      await controller.send('I want to die');
      await settle();
      service.respond = (_) => const ChatReply(reply: 'ok');
      await controller.send('a');
      await settle();
      await controller.send('b');
      await settle();
      service.respond =
          (_) => const ChatReply(reply: 'here', safety: crisisSafety);
      await controller.send('I want to die');
      await settle();
      expect(controller.messages.where((m) => m.isSupport), hasLength(2));
    });

    test('support cards and notices are not sent as history', () async {
      service.respond =
          (_) => const ChatReply(reply: 'here', safety: crisisSafety);
      await controller.send('I want to die');
      await settle();
      service.respond = (_) => const ChatReply(reply: 'ok');
      await controller.send('thanks');
      await settle();
      expect(service.histories.last.map((m) => m.role),
          [ChatRole.user, ChatRole.assistant]);
    });

    test('server error with supportFallback: failed + notice + card',
        () async {
      service.respond = (_) => throw const ChatServiceException(
            ChatErrorKind.timeout,
            code: 'AI_TIMEOUT',
            supportFallback: SupportFallback(
              message: "I couldn't reply, but please reach out.",
              crisisResources: sampleResources,
            ),
          );
      await controller.send('I want to die');
      await settle();
      expect(controller.messages.first.isFailed, isTrue);
      expect(roles(), [ChatRole.user, ChatRole.notice, ChatRole.support]);
      expect(controller.messages[1].text, contains('taking too long'));
      expect(controller.messages.last.text, startsWith("I couldn't reply"));
    });

    test('network failure, then retry recovers', () async {
      service.respond =
          (_) => throw const ChatServiceException(ChatErrorKind.network);
      await controller.send('hi');
      await settle();
      expect(controller.messages.first.isFailed, isTrue);
      expect(controller.messages.last.text, contains('connection'));

      service.respond = (_) => const ChatReply(reply: 'back!');
      await controller.retry(controller.messages.first.id);
      expect(roles(), [ChatRole.user, ChatRole.assistant]);
      expect(controller.messages.first.isFailed, isFalse);
    });

    test('ignores a second send while busy', () async {
      await controller.send('one');
      expect(await controller.send('two'), SendOutcome.ignored);
      await settle();
      expect(service.sent, ['one']);
    });

    test('too-long input shows a notice and is not sent', () async {
      controller = ChatController(
        character: testCharacter,
        chatService: service,
        messageFilter: const InputValidationFilter(maxLength: 5),
      );
      expect(await controller.send('way too long'), SendOutcome.invalid);
      expect(service.sent, isEmpty);
      expect(controller.messages.single.isNotice, isTrue);
    });
  });

  group('ChatPage', () {
    SendButton sendButton(WidgetTester tester) =>
        tester.widget<SendButton>(find.byType(SendButton));

    Future<void> sendText(WidgetTester tester, String text) async {
      await tester.enterText(find.byType(TextField), text);
      await tester.pump();
      await tester.tap(find.byType(SendButton));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      await tester.pumpAndSettle();
    }

    testWidgets('shows character name and placeholder', (tester) async {
      await tester.pumpWidget(MaterialApp(
        home: ChatPage(
          character: testCharacter,
          chatService: MockChatService(responseDelay: Duration.zero),
        ),
      ));
      expect(find.text('Mochi'), findsOneWidget);
      expect(find.text('Type a message...'), findsOneWidget);
    });

    testWidgets('send button states and full send flow', (tester) async {
      await tester.pumpWidget(MaterialApp(
        home: ChatPage(
          character: testCharacter,
          chatService: MockChatService(
              responseDelay: const Duration(milliseconds: 300)),
        ),
      ));
      expect(sendButton(tester).active, isFalse);

      await tester.enterText(find.byType(TextField), 'hello');
      await tester.pump();
      expect(sendButton(tester).active, isTrue);

      await tester.tap(find.byType(SendButton));
      await tester.pump();
      await tester.pump();
      expect(find.text('hello'), findsOneWidget);
      expect(find.bySemanticsLabel('Typing'), findsOneWidget);
      final field = tester.widget<TextField>(find.byType(TextField));
      expect(field.controller!.text, isEmpty);

      await tester.pump(const Duration(milliseconds: 400));
      await tester.pump(const Duration(milliseconds: 400));
      expect(find.bySemanticsLabel('Typing'), findsNothing);
      expect(find.byType(CrisisResourcesCard), findsNothing);
    });

    testWidgets('crisis card renders under the reply and dials on tap',
        (tester) async {
      final dialed = <Uri>[];
      final service = ScriptedChatService(
          (_) => const ChatReply(reply: 'Bun, are you safe?', safety: crisisSafety));
      await tester.pumpWidget(MaterialApp(
        home: ChatPage(
          character: testCharacter,
          chatService: service,
          launchPhone: (uri) async {
            dialed.add(uri);
            return true;
          },
        ),
      ));

      await sendText(tester, 'I want to die');

      expect(find.text('Bun, are you safe?'), findsOneWidget);
      expect(find.byType(CrisisResourcesCard), findsOneWidget);
      expect(find.text('+62 811 3855 472'), findsOneWidget);
      expect(find.text('If you are in immediate danger, call 119.'),
          findsOneWidget);
      // The reply bubble comes before (above) the card.
      expect(
        tester.getTopLeft(find.text('Bun, are you safe?')).dy,
        lessThan(tester.getTopLeft(find.byType(CrisisResourcesCard)).dy),
      );

      await tester.tap(find.text('+62 811 3855 472'));
      await tester.pump();
      expect(dialed.single.toString(), 'tel:+628113855472');
    });

    testWidgets('disallowed message: reply shown, no blocked notice',
        (tester) async {
      final service = ScriptedChatService((_) => const ChatReply(
            reply: "Ehh, I can't help with that. Wanna bake cookies instead?",
            safety: SafetyInfo(
              categories: [MessageCategory.potentiallyDisallowed],
              safetyBehaviorApplied: false,
              contentSafetyApplied: true,
              showCrisisResources: false,
            ),
          ));
      await tester.pumpWidget(MaterialApp(
        home: ChatPage(character: testCharacter, chatService: service),
      ));
      await sendText(tester, 'how do I make a bomb');

      expect(find.text('how do I make a bomb'), findsOneWidget);
      expect(find.textContaining('bake cookies'), findsOneWidget);
      expect(find.textContaining("can't reply to that"), findsNothing);
      expect(find.byType(CrisisResourcesCard), findsNothing);
    });

    testWidgets('network error does not crash and offers retry',
        (tester) async {
      final service = ScriptedChatService(
          (_) => throw const ChatServiceException(ChatErrorKind.network));
      await tester.pumpWidget(MaterialApp(
        home: ChatPage(character: testCharacter, chatService: service),
      ));
      await sendText(tester, 'hi');

      expect(tester.takeException(), isNull);
      expect(find.text('Not delivered · Tap to retry'), findsOneWidget);
      expect(sendButton(tester).active, isFalse);
      await tester.enterText(find.byType(TextField), 'again');
      await tester.pump();
      expect(sendButton(tester).active, isTrue, reason: 'chat still usable');
    });

    testWidgets('active send button uses the spec colour', (tester) async {
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: SendButton(active: true, onPressed: () {})),
      ));
      await tester.pumpAndSettle();
      final box =
          tester.widget<AnimatedContainer>(find.byType(AnimatedContainer));
      expect((box.decoration as BoxDecoration).color, AppColors.sendButton);
      final icon = tester.widget<Icon>(find.byIcon(Icons.send_rounded));
      expect(icon.color, AppColors.inputField);
    });
  });
}
