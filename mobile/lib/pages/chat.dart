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
import '../widgets/crisis_resources_card.dart';

/// Chat screen with the user's chibi companion.
///
/// [chatService] defaults to the offline mock; pass an [ApiChatService] to
/// talk to the backend. [messageFilter] only validates input shape; content
/// safety is handled by the backend, which never blocks a message.
class ChatPage extends StatefulWidget {
  const ChatPage({
    super.key,
    required this.character,
    this.chatService,
    this.messageFilter,
    this.launchPhone = defaultPhoneLauncher,
  });

  final Character character;
  final ChatService? chatService;
  final MessageFilter? messageFilter;
  final PhoneLauncher launchPhone;

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  late final ChatController _controller = ChatController(
    character: widget.character,
    chatService: widget.chatService ?? MockChatService(),
    messageFilter: widget.messageFilter ?? const InputValidationFilter(),
  );

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<bool> _handleSend(String text) async {
    final outcome = await _controller.send(text);
    // Invalid input (e.g. too long) stays in the field so it can be edited.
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
                  launchPhone: widget.launchPhone,
                ),
              ),
              if (_controller.statusText != null)
                Container(
                  width: double.infinity,
                  color: AppColors.inputSection,
                  padding: const EdgeInsets.only(top: 6),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(
                      _controller.statusText!,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                          fontSize: 12, color: AppColors.hint),
                    ),
                  ),
                ),
              ChatInput(
                onSend: _handleSend,
                canSend: !_controller.isBusy,
                onCancel:
                    _controller.canCancel ? _controller.cancelRequest : null,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
