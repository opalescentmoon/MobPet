/// Who a message in the conversation belongs to.
enum ChatRole {
  /// Sent by the user (right side, pink bubble).
  user,

  /// Sent by the chibi companion (left side, grey bubble).
  assistant,

  /// A friendly in-conversation notice (moderation or error), shown centred.
  /// Notices are never sent to the AI model as conversation history.
  notice,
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
  });

  final String id;
  final ChatRole role;
  final String text;
  final DateTime timestamp;
  final MessageStatus status;

  bool get isUser => role == ChatRole.user;
  bool get isAssistant => role == ChatRole.assistant;
  bool get isNotice => role == ChatRole.notice;
  bool get isFailed => status == MessageStatus.failed;

  ChatMessage copyWith({MessageStatus? status}) => ChatMessage(
        id: id,
        role: role,
        text: text,
        timestamp: timestamp,
        status: status ?? this.status,
      );
}
