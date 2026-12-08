import '../models/character.dart';
import '../models/chat_message.dart';
import '../models/filter_result.dart';

/// The reply to one user message.
///
/// The backend may refuse a message during its own moderation, so a response
/// carries a [FilterResult] as well as the reply text. Expected JSON from the
/// future `POST /chat` endpoint:
///
/// ```json
/// { "moderation": { "status": "allowed", "reason": null },
///   "reply": "Hi! I missed you~" }
/// { "moderation": { "status": "blocked", "reason": "..." },
///   "reply": null }
/// ```
class ChatResponse {
  const ChatResponse({required this.moderation, this.reply});

  const ChatResponse.reply(String text)
      : this(moderation: const FilterResult.allowed(), reply: text);

  const ChatResponse.blocked(FilterResult result)
      : this(moderation: result);

  factory ChatResponse.fromJson(Map<String, dynamic> json) => ChatResponse(
        moderation: FilterResult.fromJson(
          (json['moderation'] as Map<String, dynamic>?) ??
              const {'status': 'allowed'},
        ),
        reply: json['reply'] as String?,
      );

  final FilterResult moderation;
  final String? reply;
}

/// Thrown when the companion can't be reached (network, server error, ...).
class ChatServiceException implements Exception {
  const ChatServiceException([this.message = 'Could not reach the server.']);
  final String message;

  @override
  String toString() => 'ChatServiceException: $message';
}

/// Produces the companion's replies.
///
/// [MockChatService] is the current implementation. The API-backed version
/// will POST the message, the history and the character id to the Hono
/// backend, which moderates the message and then calls Gemma. The UI and
/// the controller only depend on this interface.
abstract interface class ChatService {
  Future<ChatResponse> sendMessage({
    required Character character,
    required String message,
    required List<ChatMessage> history,
  });
}
