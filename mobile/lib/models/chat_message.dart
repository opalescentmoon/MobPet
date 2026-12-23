import 'safety_info.dart';

/// Who a message in the conversation belongs to.
enum ChatRole {
  /// Sent by the user (right side, pink bubble).
  user,

  /// Sent by the chibi companion (left side, grey bubble).
  assistant,

  /// A short in-conversation notice (input or connection problem), centred.
  notice,

  /// A crisis-resources card driven by backend safety metadata.
  support,
}

/// Delivery state of a user message.
enum MessageStatus { sent, failed }

class ChatMessage {
  const ChatMessage({
    required this.id,
    required this.role,
    required this.text,
    required this.timestamp,
    this.status = MessageStatus.sent,
    this.crisisResources,
  });

  final String id;
  final ChatRole role;
  final String text;
  final DateTime timestamp;
  final MessageStatus status;

  /// Set for [ChatRole.support] messages.
  final CrisisResources? crisisResources;

  /// A message of `GET /api/me/character/messages`. Null for anything this
  /// app version can't show.
  static ChatMessage? fromHistoryJson(Map<String, dynamic> json) {
    final id = json['id'];
    final content = json['content'];
    final at = DateTime.tryParse('${json['createdAt']}');
    final role = switch (json['role']) {
      'user' => ChatRole.user,
      'assistant' => ChatRole.assistant,
      _ => null,
    };
    if (id is! String || content is! String || at == null || role == null) return null;
    return ChatMessage(id: 'saved_$id', role: role, text: content, timestamp: at.toLocal());
  }

  bool get isUser => role == ChatRole.user;
  bool get isAssistant => role == ChatRole.assistant;
  bool get isNotice => role == ChatRole.notice;
  bool get isSupport => role == ChatRole.support;
  bool get isFailed => status == MessageStatus.failed;

  /// Only real user/assistant turns are sent to the AI as history.
  bool get isConversationTurn => (isUser || isAssistant) && !isFailed;

  ChatMessage copyWith({MessageStatus? status}) => ChatMessage(
        id: id,
        role: role,
        text: text,
        timestamp: timestamp,
        status: status ?? this.status,
        crisisResources: crisisResources,
      );
}
