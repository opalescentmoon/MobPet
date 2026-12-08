import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../controllers/chat_controller.dart';
import '../models/character.dart';
import '../services/chat_service.dart';
import '../services/message_filter.dart';
import '../services/mock_chat_service.dart';
import '../theme/app_colors.dart';
import '../widgets/chat_header.dart';
import '../widgets/chat_input.dart';
import '../widgets/chat_message_list.dart';

/// Chat screen with the user's chibi companion.
///
/// [chatService] and [messageFilter] default to the mock service and the
/// placeholder filter. Pass the API-backed implementations here later; the
/// page itself doesn't need to change.
class ChatPage extends StatefulWidget {
  const ChatPage({
    super.key,
    required this.character,
    this.chatService,
    this.messageFilter,
  });

  final Character character;
  final ChatService? chatService;
  final MessageFilter? messageFilter;

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  late final ChatController _controller = ChatController(
    character: widget.character,
    chatService: widget.chatService ?? MockChatService(),
    messageFilter: widget.messageFilter ?? const PlaceholderMessageFilter(),
  );

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<bool> _handleSend(String text) async {
    final outcome = await _controller.send(text);
    // Blocked text stays in the field so the user can rephrase it.
    return outcome == SendOutcome.accepted;
  }

  @override
  Widget build(BuildContext context) {
    final character = widget.character;
    final avatarAsset = character.avatarAsset;
    final canPop = Navigator.of(context).canPop();

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark.copyWith(
        statusBarColor: Colors.transparent,
      ),
      child: Scaffold(
        backgroundColor: AppColors.chatBackground,
        resizeToAvoidBottomInset: true, // Keyboard pushes the input up.
        body: ListenableBuilder(
          listenable: _controller,
          builder: (context, _) => Column(
            children: [
              ChatHeader(
                name: character.name,
                avatar: avatarAsset == null ? null : AssetImage(avatarAsset),
                onBack: canPop ? () => Navigator.of(context).maybePop() : null,
              ),
              Expanded(
                child: ChatMessageList(
                  messages: _controller.messages,
                  isTyping: _controller.isTyping,
                  onRetry: (message) => _controller.retry(message.id),
                ),
              ),
              ChatInput(
                onSend: _handleSend,
                canSend: !_controller.isBusy,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
