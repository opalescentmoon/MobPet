import '../models/character.dart';
import '../models/chat_message.dart';
import '../models/safety_info.dart';

/// The companion's reply to one user message.
///
/// There is no "blocked" outcome: the backend always sends the user's
/// message to the model (with safety instructions when needed) and always
/// returns a reply. [safety] says which safety layers were applied and
/// whether to show crisis resources.
class ChatReply {
  const ChatReply({required this.reply, this.safety = SafetyInfo.normal});

  final String reply;
  final SafetyInfo safety;
}

enum ChatErrorKind {
  /// No connection / server unreachable.
  network,

  /// The request or the model took too long.
  timeout,

  /// The server answered with an error (4xx/5xx).
  server,

  /// The response didn't match the API contract.
  invalidResponse,
}

/// Thrown when no reply could be produced.
class ChatServiceException implements Exception {
  const ChatServiceException(
    this.kind, {
    this.message = 'Could not reach the server.',
    this.code,
    this.statusCode,
    this.supportFallback,
  });

  final ChatErrorKind kind;
  final String message;

  /// Backend `error.code`, e.g. `AI_TIMEOUT`.
  final String? code;
  final int? statusCode;

  /// Sent by the backend when the AI failed on a safety-sensitive message,
  /// so the app can still show support resources.
  final SupportFallback? supportFallback;

  @override
  String toString() =>
      'ChatServiceException(${kind.name}${code != null ? ', $code' : ''}'
      '${statusCode != null ? ', HTTP $statusCode' : ''}): $message';
}

class SupportFallback {
  const SupportFallback({required this.message, required this.crisisResources});

  factory SupportFallback.fromJson(Map<String, dynamic> json) =>
      SupportFallback(
        message: json['message'] as String? ?? '',
        crisisResources: CrisisResources.fromJson(
            json['crisisResources'] as Map<String, dynamic>),
      );

  final String message;
  final CrisisResources crisisResources;
}

/// Produces the companion's replies. The UI and the controller only depend
/// on this interface: [ApiChatService] talks to the Hono backend,
/// [MockChatService] returns canned replies for offline UI work.
abstract interface class ChatService {
  /// [message] is sent exactly as given. [history] holds earlier
  /// user/assistant turns, oldest first, not including [message].
  Future<ChatReply> sendMessage({
    required Character character,
    required String message,
    required List<ChatMessage> history,
  });
}
