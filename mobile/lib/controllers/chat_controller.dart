import 'dart:async';

import 'package:flutter/foundation.dart';

import '../models/character.dart';
import '../models/chat_message.dart';
import '../services/chat_service.dart';
import '../services/message_filter.dart';

/// What happened to a submitted message.
enum SendOutcome {
  /// Passed the filter and was added to the conversation.
  accepted,

  /// Rejected by the filter; a moderation notice was shown instead.
  blocked,

  /// Not processed (empty text, or a previous message is still in flight).
  ignored,
}

/// Holds the conversation for the active session and runs the send flow:
/// filter -> show user message -> typing -> ChatService -> show reply.
///
/// Widgets only call [send] / [retry] and listen for changes. All filtering
/// and reply logic lives in the injected [MessageFilter] and [ChatService].
class ChatController extends ChangeNotifier {
  ChatController({
    required this.character,
    required this._chatService,
    required this._messageFilter,
    DateTime Function()? clock,
  }) : _clock = clock ?? DateTime.now;

  final Character character;
  final ChatService _chatService;
  final MessageFilter _messageFilter;
  final DateTime Function() _clock;

  final List<ChatMessage> _messages = [];
  bool _isFiltering = false;
  bool _isTyping = false;
  bool _disposed = false;
  int _nextId = 0;

  /// Conversation in chronological order (oldest first).
  List<ChatMessage> get messages => List.unmodifiable(_messages);

  /// True while the companion is "writing" a reply.
  bool get isTyping => _isTyping;

  /// True while a message is being processed. New sends are ignored, which
  /// prevents duplicate submissions.
  bool get isBusy => _isFiltering || _isTyping;

  static const _moderationNotice =
      "Hmm, I can't reply to that one. Want to try saying something else?";

  String get _errorNotice =>
      "${character.name} couldn't get your message. Tap it to try again.";

  Future<SendOutcome> send(String rawText) async {
    final text = rawText.trim();
    if (text.isEmpty || isBusy) return SendOutcome.ignored;

    _isFiltering = true;
    _notify();

    // Step 1: placeholder ToS filter, before anything reaches the AI service.
    final result = await _messageFilter.checkMessage(text);
    _isFiltering = false;

    if (result.isBlocked) {
      _add(ChatRole.notice, _moderationNotice);
      return SendOutcome.blocked;
    }

    // Step 2: show the user's message, then ask the companion for a reply.
    final userMessage = _add(ChatRole.user, text);
    unawaited(_requestReply(userMessage));
    return SendOutcome.accepted;
  }

  /// Re-sends a user message that failed to deliver.
  Future<void> retry(String messageId) async {
    if (isBusy) return;
    final index = _messages.indexWhere((m) => m.id == messageId);
    if (index == -1 || !_messages[index].isFailed) return;

    final message = _messages[index].copyWith(status: MessageStatus.sent);
    _messages[index] = message;
    // Drop the error notice that belonged to this message, if any.
    if (index + 1 < _messages.length &&
        _messages[index + 1].isNotice &&
        _messages[index + 1].text == _errorNotice) {
      _messages.removeAt(index + 1);
    }
    await _requestReply(message);
  }

  Future<void> _requestReply(ChatMessage userMessage) async {
    _isTyping = true;
    _notify();

    try {
      final response = await _chatService.sendMessage(
        character: character,
        message: userMessage.text,
        history: _historyBefore(userMessage),
      );
      if (_disposed) return;

      // The backend runs its own moderation and may still refuse.
      if (response.moderation.isBlocked || response.reply == null) {
        _isTyping = false;
        _add(ChatRole.notice, _moderationNotice);
        return;
      }

      _isTyping = false;
      _add(ChatRole.assistant, response.reply!);
    } catch (error) {
      if (_disposed) return;
      debugPrint('ChatController: reply failed: $error');
      _isTyping = false;
      _setStatus(userMessage.id, MessageStatus.failed);
      _add(ChatRole.notice, _errorNotice);
    }
  }

  /// Context for the AI: delivered user/assistant turns only. Notices and
  /// failed messages are never sent as history.
  List<ChatMessage> _historyBefore(ChatMessage message) {
    final end = _messages.indexWhere((m) => m.id == message.id);
    return _messages
        .take(end == -1 ? _messages.length : end)
        .where((m) => !m.isNotice && !m.isFailed)
        .toList(growable: false);
  }

  ChatMessage _add(ChatRole role, String text) {
    final message = ChatMessage(
      id: 'msg_${_nextId++}',
      role: role,
      text: text,
      timestamp: _clock(),
    );
    _messages.add(message);
    _notify();
    return message;
  }

  void _setStatus(String id, MessageStatus status) {
    final index = _messages.indexWhere((m) => m.id == id);
    if (index == -1) return;
    _messages[index] = _messages[index].copyWith(status: status);
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
