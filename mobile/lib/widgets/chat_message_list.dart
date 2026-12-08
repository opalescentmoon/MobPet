import 'package:flutter/material.dart';

import '../models/chat_message.dart';
import 'chat_bubble.dart';
import 'crisis_resources_card.dart';
import 'typing_indicator.dart';

/// Scrollable conversation, oldest at the top and newest at the bottom.
///
/// Uses a reversed list so it starts anchored to the newest message and
/// stays anchored when the keyboard opens. Scrolls to the bottom whenever a
/// new message or the typing indicator appears.
class ChatMessageList extends StatefulWidget {
  const ChatMessageList({
    super.key,
    required this.messages,
    this.isTyping = false,
    this.onRetry,
    this.launchPhone = defaultPhoneLauncher,
  });

  /// Chronological order (oldest first).
  final List<ChatMessage> messages;
  final bool isTyping;
  final void Function(ChatMessage message)? onRetry;
  final PhoneLauncher launchPhone;

  @override
  State<ChatMessageList> createState() => _ChatMessageListState();
}

class _ChatMessageListState extends State<ChatMessageList> {
  final _scrollController = ScrollController();

  @override
  void didUpdateWidget(covariant ChatMessageList oldWidget) {
    super.didUpdateWidget(oldWidget);
    final grew = widget.messages.length > oldWidget.messages.length;
    final startedTyping = widget.isTyping && !oldWidget.isTyping;
    if (grew || startedTyping) _scrollToNewest();
  }

  void _scrollToNewest() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scrollController.hasClients) return;
      _scrollController.animateTo(
        0, // 0 is the bottom of a reversed list.
        duration: const Duration(milliseconds: 280),
        curve: Curves.easeOutCubic,
      );
    });
  }

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final messages = widget.messages;
    final typingOffset = widget.isTyping ? 1 : 0;

    return ListView.builder(
      controller: _scrollController,
      reverse: true,
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      padding: const EdgeInsets.fromLTRB(14, 16, 14, 12),
      itemCount: messages.length + typingOffset,
      itemBuilder: (context, index) {
        if (widget.isTyping && index == 0) {
          return const Padding(
            padding: EdgeInsets.only(top: 8),
            child: TypingIndicator(),
          );
        }

        // Reversed list: index 0 (after typing) is the newest message.
        final position = messages.length - 1 - (index - typingOffset);
        final message = messages[position];
        final previous = position > 0 ? messages[position - 1] : null;

        // Tighter spacing within a run from the same sender.
        final top = previous == null
            ? 0.0
            : previous.role == message.role
                ? 6.0
                : 14.0;

        return Padding(
          key: ValueKey(message.id),
          padding: EdgeInsets.only(top: top),
          child: message.isSupport && message.crisisResources != null
              ? CrisisResourcesCard(
                  intro: message.text,
                  resources: message.crisisResources!,
                  launchPhone: widget.launchPhone,
                )
              : message.isNotice || message.isSupport
              ? ChatNotice(message: message)
              : ChatBubble(
                  message: message,
                  onRetry: widget.onRetry == null
                      ? null
                      : () => widget.onRetry!(message),
                ),
        );
      },
    );
  }
}
