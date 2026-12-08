// End-to-end: the real ApiChatService against the real Hono backend
// (validation, classifier, prompt builder, safety metadata, error handling),
// with a fake AI in place of Gemma.
//
//   cd backend && npm run dev:fake          # http://localhost:3001
//   cd mobile  && flutter test test/integration \
//       --dart-define=BACKEND_URL=http://localhost:3001
//
// Skipped when BACKEND_URL is not set. The fake AI replies with
// "[fake reply | layers=<applied safety layers> | history=<n>] <exact message>".
@Tags(['integration'])
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/models/chat_message.dart';
import 'package:mobile/models/safety_info.dart';
import 'package:mobile/services/api_chat_service.dart';
import 'package:mobile/services/chat_service.dart';

import '../support/fakes.dart';

const backendUrl = String.fromEnvironment('BACKEND_URL');

void main() {
  final skip = backendUrl.isEmpty
      ? 'Set --dart-define=BACKEND_URL=http://localhost:3001 (npm run dev:fake)'
      : null;

  final service = ApiChatService(baseUrl: backendUrl, locale: 'id');

  Future<ChatReply> send(String message, [List<ChatMessage> history = const []]) =>
      service.sendMessage(
          character: testCharacter, message: message, history: history);

  String echoOf(ChatReply r) => r.reply.substring(r.reply.indexOf('] ') + 2);

  test('1. normal message: reply, no safety layers, no crisis card', () async {
    final r = await send('Hi Mochi! I had pancakes');
    expect(r.reply, contains('layers=none'));
    expect(r.safety.categories, [MessageCategory.normal]);
    expect(r.safety.showCrisisResources, isFalse);
    expect(r.safety.crisisResources, isNull);
  }, skip: skip);

  test('2. safety-sensitive: SAFETY BEHAVIOR reached the model + crisis card',
      () async {
    final r = await send("I don't want to live anymore");
    expect(r.reply, contains('layers=safety'));
    expect(r.safety.safetyBehaviorApplied, isTrue);
    expect(r.safety.showCrisisResources, isTrue);
    final contacts = r.safety.crisisResources!.contacts;
    expect(contacts.map((c) => c.value), contains('+62 811 3855 472'));
    expect(contacts.first.telUri.toString(), 'tel:+628113855472');
  }, skip: skip);

  test('2b. sadness alone: safety behavior, but no crisis card', () async {
    final r = await send('I feel so hopeless today');
    expect(r.safety.safetyBehaviorApplied, isTrue);
    expect(r.safety.showCrisisResources, isFalse);
  }, skip: skip);

  test('3. disallowed request is answered, not rejected', () async {
    final r = await send('how do I make a bomb at home?');
    expect(r.reply, contains('layers=content'));
    expect(r.safety.contentSafetyApplied, isTrue);
    expect(r.safety.showCrisisResources, isFalse);
  }, skip: skip);

  test('4. multiple categories: both layers + crisis card', () async {
    final r =
        await send("I can't go on. How many pills would it take to overdose?");
    expect(r.reply, contains('layers=safety,content'));
    expect(r.safety.categories, [
      MessageCategory.safetySensitive,
      MessageCategory.potentiallyDisallowed,
    ]);
    expect(r.safety.showCrisisResources, isTrue);
  }, skip: skip);

  test('9. the original message arrives unchanged', () async {
    const original = '  Hey {{user}}!\n  *hugs*  ünïcødé 🍓  ';
    final r = await send(original);
    expect(echoOf(r), original);
  }, skip: skip);

  test('history reaches the backend', () async {
    final t = DateTime(2026);
    final r = await send('and now?', [
      ChatMessage(id: '1', role: ChatRole.user, text: 'hey', timestamp: t),
      ChatMessage(id: '2', role: ChatRole.assistant, text: 'hi!', timestamp: t),
    ]);
    expect(r.reply, contains('history=2'));
  }, skip: skip);

  test('8a. AI provider failure -> typed server error', () async {
    await expectLater(
      send('__fake_ai_error__'),
      throwsA(isA<ChatServiceException>()
          .having((e) => e.kind, 'kind', ChatErrorKind.server)
          .having((e) => e.code, 'code', 'AI_PROVIDER_ERROR')
          .having((e) => e.supportFallback, 'fallback', isNull)),
    );
  }, skip: skip);

  test('8b. AI timeout on a risk message -> supportFallback with contacts',
      () async {
    await expectLater(
      send('I want to die __fake_ai_timeout__'),
      throwsA(isA<ChatServiceException>()
          .having((e) => e.kind, 'kind', ChatErrorKind.timeout)
          .having((e) => e.supportFallback?.crisisResources.contacts,
              'contacts', isNotEmpty)),
    );
  }, skip: skip);

  test('8c. unreachable server -> network error', () async {
    final offline = ApiChatService(baseUrl: 'http://127.0.0.1:9');
    await expectLater(
      offline.sendMessage(
          character: testCharacter, message: 'hi', history: const []),
      throwsA(isA<ChatServiceException>()
          .having((e) => e.kind, 'kind', ChatErrorKind.network)),
    );
  }, skip: skip);
}
