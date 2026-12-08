import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme/app_colors.dart';

/// Bottom input bar: a white pill text field with the send button inside it.
///
/// Send button states:
/// * empty input: bare `#BF6565` icon, disabled.
/// * text entered: white icon on a `#BF6565` circle, animated in.
class ChatInput extends StatefulWidget {
  const ChatInput({
    super.key,
    required this.onSend,
    this.canSend = true,
    this.onCancel,
    this.maxLength = 2000,
  });

  /// Called with the text to send. Return true to clear the field (the
  /// message was taken) or false to keep it so the user can edit it.
  final Future<bool> Function(String text) onSend;

  /// False while a previous message is still being processed.
  final bool canSend;

  /// When non-null a request is active: a Cancel button replaces Send.
  final VoidCallback? onCancel;

  final int maxLength;

  @override
  State<ChatInput> createState() => _ChatInputState();
}

class _ChatInputState extends State<ChatInput> {
  final _textController = TextEditingController();
  final _focusNode = FocusNode();
  bool _hasText = false;

  @override
  void initState() {
    super.initState();
    _textController.addListener(() {
      final hasText = _textController.text.trim().isNotEmpty;
      if (hasText != _hasText) setState(() => _hasText = hasText);
    });
  }

  @override
  void dispose() {
    _textController.dispose();
    _focusNode.dispose();
    super.dispose();
  }

  bool get _active => _hasText && widget.canSend;

  Future<void> _submit() async {
    if (!_active) return;
    final text = _textController.text;
    final taken = await widget.onSend(text);
    // Only clear if the user hasn't started typing something new meanwhile.
    if (taken && mounted && _textController.text == text) {
      _textController.clear();
    }
    if (mounted) _focusNode.requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      color: AppColors.inputSection,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
          child: Container(
            constraints: const BoxConstraints(minHeight: 48),
            padding: const EdgeInsets.only(left: 18, right: 5),
            decoration: BoxDecoration(
              color: AppColors.inputField,
              borderRadius: BorderRadius.circular(24),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: TextField(
                    controller: _textController,
                    focusNode: _focusNode,
                    minLines: 1,
                    maxLines: 5, // Grows with content, then scrolls.
                    textCapitalization: TextCapitalization.sentences,
                    textInputAction: TextInputAction.send,
                    onSubmitted: (_) => _submit(),
                    inputFormatters: [
                      LengthLimitingTextInputFormatter(widget.maxLength),
                    ],
                    cursorColor: AppColors.sendButton,
                    style: const TextStyle(
                      fontSize: 15,
                      height: 1.35,
                      color: AppColors.textPrimary,
                    ),
                    decoration: const InputDecoration(
                      hintText: 'Type a message...',
                      hintStyle: TextStyle(color: AppColors.hint),
                      border: InputBorder.none,
                      isDense: true,
                      contentPadding: EdgeInsets.symmetric(vertical: 14),
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.only(bottom: 5),
                  child: widget.onCancel != null
                      ? CancelButton(onPressed: widget.onCancel!)
                      : SendButton(active: _active, onPressed: _submit),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Shown instead of the send button while a request is active or retrying.
/// Tap target is at least 48x48.
class CancelButton extends StatelessWidget {
  const CancelButton({super.key, required this.onPressed});

  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'Cancel request',
      excludeSemantics: true,
      child: GestureDetector(
        onTap: onPressed,
        behavior: HitTestBehavior.opaque,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
          child: Center(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.sendButton),
              ),
              child: const Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.stop_rounded, size: 18, color: AppColors.sendButton),
                  SizedBox(width: 4),
                  Text(
                    'Cancel',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: AppColors.sendButton,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The two-state send button. Exposed for testing.
class SendButton extends StatelessWidget {
  const SendButton({super.key, required this.active, required this.onPressed});

  final bool active;
  final VoidCallback onPressed;

  static const _duration = Duration(milliseconds: 200);
  static const double size = 38;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      enabled: active,
      label: 'Send message',
      child: GestureDetector(
        onTap: active ? onPressed : null,
        behavior: HitTestBehavior.opaque,
        child: AnimatedContainer(
          duration: _duration,
          curve: Curves.easeOut,
          width: size,
          height: size,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: active
                ? AppColors.sendButton
                : AppColors.sendButton.withValues(alpha: 0),
          ),
          child: AnimatedScale(
            duration: _duration,
            scale: active ? 1.0 : 0.95,
            child: TweenAnimationBuilder<Color?>(
              duration: _duration,
              tween: ColorTween(
                end: active ? AppColors.inputField : AppColors.sendButton,
              ),
              builder: (context, color, _) => Padding(
                // Nudge the paper-plane so it looks centred in the circle.
                padding: const EdgeInsets.only(left: 3),
                child: Icon(Icons.send_rounded, size: 20, color: color),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
