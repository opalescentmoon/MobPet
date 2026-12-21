import 'package:flutter/material.dart';

import '../models/chat_message.dart';
import '../theme/app_theme.dart';

/// Max bubble width as a fraction of the screen, so long messages stay
/// readable on small phones.
const double kBubbleMaxWidthFactor = 0.75;

/// A single user or companion message. Notices use [ChatNotice] instead.
class ChatBubble extends StatelessWidget {
  const ChatBubble({super.key, required this.message, this.onRetry});

  final ChatMessage message;

  /// Called when a failed user message is tapped.
  final VoidCallback? onRetry;

  static const _radius = Radius.circular(18);
  static const _tail = Radius.circular(4);

  @override
  Widget build(BuildContext context) {
    final isUser = message.isUser;
    final p = MobPetPalette.of(context);
    final maxWidth = MediaQuery.sizeOf(context).width * kBubbleMaxWidthFactor;

    final bubble = Container(
      constraints: BoxConstraints(maxWidth: maxWidth),
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 8),
      decoration: BoxDecoration(
        color: isUser ? p.userBubble : p.botBubble,
        borderRadius: BorderRadius.only(
          topLeft: _radius,
          topRight: _radius,
          bottomLeft: isUser ? _radius : _tail,
          bottomRight: isUser ? _tail : _radius,
        ),
        border: isUser
            ? null
            : Border.all(color: p.bubbleBorder),
        boxShadow: isUser
            ? null
            : [
                BoxShadow(
                  color: p.shadow,
                  blurRadius: 6,
                  offset: Offset(0, 1.5),
                ),
              ],
      ),
      child: Column(
        crossAxisAlignment:
            isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            message.text,
            style: TextStyle(
              fontSize: 15,
              height: 1.35,
              color: p.textPrimary,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            formatTime(message.timestamp),
            style: TextStyle(fontSize: 11, color: p.textSecondary),
          ),
        ],
      ),
    );

    return Align(
      alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
      child: Column(
        crossAxisAlignment:
            isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          if (message.isFailed)
            GestureDetector(
              onTap: onRetry,
              child: Opacity(opacity: 0.6, child: bubble),
            )
          else
            bubble,
          if (message.isFailed)
            Padding(
              padding: const EdgeInsets.only(top: 4, right: 4),
              child: GestureDetector(
                onTap: onRetry,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.refresh_rounded, size: 14, color: p.accent),
                    const SizedBox(width: 4),
                    Text(
                      'Not delivered · Tap to retry',
                      style: TextStyle(fontSize: 11, color: p.accent),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Centred, soft notice for input and connection problems.
class ChatNotice extends StatelessWidget {
  const ChatNotice({super.key, required this.message});

  final ChatMessage message;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Center(
      child: Container(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.85,
        ),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: p.headerBackground.withValues(alpha: 0.55),
          borderRadius: BorderRadius.circular(14),
        ),
        child: Text(
          message.text,
          textAlign: TextAlign.center,
          style: TextStyle(
            fontSize: 13,
            height: 1.3,
            color: p.textSecondary,
          ),
        ),
      ),
    );
  }
}

/// `HH:mm`, without pulling in the intl package.
String formatTime(DateTime time) {
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(time.hour)}:${two(time.minute)}';
}
