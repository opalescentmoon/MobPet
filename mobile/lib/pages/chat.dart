import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../controllers/chat_controller.dart';
import '../models/character.dart';
import '../models/chibi.dart';
import '../services/chat_service.dart';
import '../services/message_filter.dart';
import '../services/mock_chat_service.dart';
import '../theme/app_theme.dart';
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
    this.onOpenBotProfile,
    this.onOpenSettings,
    this.controller,
    this.face,
  });

  final Character character;

  /// The conversation, when it should outlive this page (opened from the
  /// landing page and back). When null the page owns its own.
  final ChatController? controller;

  /// Tapping the companion's avatar opens the Bot Profile page.
  final VoidCallback? onOpenBotProfile;

  /// The settings button in the header opens User Settings.
  final VoidCallback? onOpenSettings;
  final ChatService? chatService;
  final MessageFilter? messageFilter;
  final PhoneLauncher launchPhone;

  /// The companion's saved look: its face is the header picture when there
  /// is no uploaded one.
  final ChibiLook? face;

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  late final bool _ownsController = widget.controller == null;
  late final ChatController _controller = widget.controller ??
      ChatController(
        character: widget.character,
        chatService: widget.chatService ?? MockChatService(),
        messageFilter: widget.messageFilter ?? const InputValidationFilter(),
      );

  @override
  void initState() {
    super.initState();
    _controller.character = widget.character;
  }

  @override
  void didUpdateWidget(ChatPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    // The conversation stays; only the companion's identity is refreshed.
    _controller.character = widget.character;
  }

  @override
  void dispose() {
    if (_ownsController) _controller.dispose();
    super.dispose();
  }

  Future<bool> _handleSend(String text) async {
    final outcome = await _controller.send(text);
    // Invalid input (e.g. too long) stays in the field so it can be edited.
    return outcome == SendOutcome.accepted;
  }

  @override
  Widget build(BuildContext context) {
    final avatarAsset = widget.character.avatarAsset;
    final canPop = Navigator.of(context).canPop();
    final p = MobPetPalette.of(context);

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: p.overlayStyle,
      child: Scaffold(
        backgroundColor: p.chatBackground,
        resizeToAvoidBottomInset: true, // Keyboard pushes the input up.
        body: ListenableBuilder(
          listenable: _controller,
          builder: (context, _) => Column(
            children: [
              ChatHeader(
                // From the controller: follows Bot Profile edits made while
                // this page is open.
                name: _controller.character.name,
                avatar: avatarAsset == null ? null : AssetImage(avatarAsset),
                face: widget.face,
                onBack: canPop ? () => Navigator.of(context).maybePop() : null,
                onAvatarTap: widget.onOpenBotProfile,
                onSettingsTap: widget.onOpenSettings,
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
                  color: p.inputSection,
                  padding: const EdgeInsets.only(top: 6),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(
                      _controller.statusText!,
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12, color: p.hint),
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
