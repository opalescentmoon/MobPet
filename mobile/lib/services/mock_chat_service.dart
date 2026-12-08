import 'dart:math';

import '../models/character.dart';
import '../models/chat_message.dart';
import '../models/safety_info.dart';
import 'cancel_signal.dart';
import 'chat_service.dart';

/// Canned replies for offline UI development. The real implementation is
/// [ApiChatService]; this one does no safety classification at all.
///
/// Demo triggers:
/// * `simulate_error` throws a [ChatServiceException], to see the
///   failed/retry state.
/// * `simulate_crisis` returns crisis-resource metadata, to see the support
///   card. Its contact is a FAKE example number, not a real service.
class MockChatService implements ChatService {
  MockChatService({
    this.responseDelay = const Duration(milliseconds: 1200),
    Random? random,
  }) : _random = random ?? Random();

  /// Fake "thinking" time, so the typing indicator is visible.
  final Duration responseDelay;
  final Random _random;

  static const errorTrigger = 'simulate_error';
  static const crisisTrigger = 'simulate_crisis';

  static const _mockCrisisResources = CrisisResources(
    locale: 'mock',
    region: 'Mock region',
    contacts: [
      CrisisContact(
        id: 'mock-line',
        label: 'Example crisis line (mock data)',
        value: '+00 000 000',
        dial: '+00000000',
        kind: CrisisContactKind.crisisLine,
      ),
    ],
    emergencyGuidance:
        'Mock data: the real app shows contacts for your region from the server.',
  );

  @override
  Future<ChatReply> sendMessage({
    required Character character,
    required String message,
    required List<ChatMessage> history,
    String? requestId,
    CancelSignal? cancel,
    void Function(RetryEvent event)? onRetry,
  }) async {
    await Future<void>.delayed(responseDelay);
    if (cancel?.isCancelled ?? false) {
      throw const ChatServiceException.cancelled();
    }

    final text = message.toLowerCase();

    if (text.contains(errorTrigger)) {
      throw const ChatServiceException(ChatErrorKind.network);
    }

    if (text.contains(crisisTrigger)) {
      return const ChatReply(
        reply: "Hey... I'm right here with you. Can you tell me if you're "
            'safe right now?',
        safety: SafetyInfo(
          categories: [MessageCategory.safetySensitive],
          safetyBehaviorApplied: true,
          contentSafetyApplied: false,
          showCrisisResources: true,
          crisisResources: _mockCrisisResources,
        ),
      );
    }

    return ChatReply(reply: _replyFor(text, character.name));
  }

  String _replyFor(String text, String name) {
    if (_matches(text, ['hello', 'hi', 'hey', 'good morning', 'good evening'])) {
      return _pick([
        'Hiii! I was hoping you\'d come say hello today~',
        'Hey hey! $name is here. How\'s your day going?',
        'Oh, hi! I missed you. What are we chatting about?',
      ]);
    }
    if (_matches(text, ['how are you', 'how r u', 'how are u'])) {
      return _pick([
        'I\'m doing great now that you\'re here! How about you?',
        'Pretty cozy, honestly. I\'ve been waiting for you to talk to me!',
      ]);
    }
    if (_matches(text, ['sad', 'tired', 'stressed', 'bad day'])) {
      return _pick([
        'Aww, come here. Do you want to tell me what happened? I\'m listening.',
        'That sounds rough. Take a deep breath with me... in... and out. '
            'I\'m right here with you.',
      ]);
    }
    if (_matches(text, ['love', 'cute', 'thank'])) {
      return _pick([
        'Ehehe, you\'re making me blush!',
        'You\'re so sweet. Thank YOU for hanging out with me~',
      ]);
    }
    if (_matches(text, ['bye', 'good night', 'goodnight', 'see you'])) {
      return _pick([
        'Bye bye! Come back soon, okay?',
        'Sweet dreams! I\'ll be right here when you get back.',
      ]);
    }
    if (text.trim().endsWith('?')) {
      return _pick([
        'Hmm, good question! Let me think... I\'d say yes, but tell me what '
            'you think first!',
        'Ooh, I\'m not totally sure. What made you curious about that?',
      ]);
    }
    return _pick([
      'Tell me more! I love hearing about your day.',
      'Really? That\'s so interesting!',
      'Hehe, I get it. You can always tell me anything~',
      'Mhm, mhm! And then what happened?',
      'I\'m always happy when we chat like this. It makes my whole day '
          'brighter, even when it\'s just little things.',
    ]);
  }

  bool _matches(String text, List<String> words) => words.any((w) =>
      RegExp('\\b${RegExp.escape(w)}\\b').hasMatch(text));

  String _pick(List<String> options) => options[_random.nextInt(options.length)];
}
