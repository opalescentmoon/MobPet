import 'dart:async';

import 'package:flutter/foundation.dart';

import '../models/character.dart';
import '../models/chat_message.dart';
import '../models/safety_info.dart';
import '../services/chat_service.dart';
import '../services/message_filter.dart';

/// What happened to a submitted message.
enum SendOutcome {
  /// Added to the conversation and sent to the companion.
  accepted,

  /// Failed input validation (empty / too long); a notice was shown.
  /// Never used for message *content*: the backend handles safety.
  invalid,

  /// Not processed (empty text, or a previous message is still in flight).
  ignored,
}

/// Holds the conversation for the active session and runs the send flow:
/// validate input -> show user message -> typing -> ChatService -> show reply
/// (+ crisis card when the backend's safety metadata asks for it).
///
/// Widgets only call [send] / [retry] and listen for changes.
class ChatController extends ChangeNotifier {
  ChatController({
    required this.character,
    required this._chatService,
    required this._messageFilter,
    DateTime Function()? clock,
    this.crisisCardCooldown = 12,
  }) : _clock = clock ?? DateTime.now;

  final Character character;
  final ChatService _chatService;
  final MessageFilter _messageFilter;
  final DateTime Function() _clock;

  /// The same crisis card isn't shown again within this many messages.
  final int crisisCardCooldown;

  final List<ChatMessage> _messages = [];

  /// Failed user message id -> the error notice shown for it.
  final Map<String, String> _errorNoticeFor = {};
  bool _isValidating = false;
  bool _isTyping = false;
  bool _disposed = false;
  int _nextId = 0;

  /// Conversation in chronological order (oldest first).
  List<ChatMessage> get messages => List.unmodifiable(_messages);

  /// True while the companion is "writing" a reply.
  bool get isTyping => _isTyping;

  /// True while a message is being processed. New sends are ignored, which
  /// prevents duplicate submissions.
  bool get isBusy => _isValidating || _isTyping;

  static const supportCardIntro =
      "You don't have to go through this alone. These people can help right now:";

  /// [rawText] is sent exactly as typed (no trimming or rewriting).
  Future<SendOutcome> send(String rawText) async {
    if (rawText.trim().isEmpty || isBusy) return SendOutcome.ignored;

    _isValidating = true;
    _notify();
    final result = await _messageFilter.checkMessage(rawText);
    _isValidating = false;

    if (result.isBlocked) {
      _add(ChatRole.notice, result.reason ?? 'That message could not be sent.');
      return SendOutcome.invalid;
    }

    final userMessage = _add(ChatRole.user, rawText);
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
    final noticeId = _errorNoticeFor.remove(messageId);
    if (noticeId != null) _messages.removeWhere((m) => m.id == noticeId);
    await _requestReply(message);
  }

  Future<void> _requestReply(ChatMessage userMessage) async {
    _isTyping = true;
    _notify();

    try {
      final reply = await _chatService.sendMessage(
        character: character,
        message: userMessage.text,
        history: _historyBefore(userMessage),
      );
      if (_disposed) return;

      _isTyping = false;
      // The reply is always shown, whatever the safety metadata says.
      _add(ChatRole.assistant, reply.reply);
      final resources = reply.safety.crisisResources;
      if (reply.safety.showCrisisResources && resources != null) {
        _addCrisisCard(resources, supportCardIntro);
      }
    } catch (error) {
      if (_disposed) return;
      debugPrint('ChatController: reply failed: $error');
      _isTyping = false;
      _setStatus(userMessage.id, MessageStatus.failed);

      final exception = error is ChatServiceException ? error : null;
      final notice = _add(ChatRole.notice, _errorText(exception));
      _errorNoticeFor[userMessage.id] = notice.id;

      final fallback = exception?.supportFallback;
      if (fallback != null) {
        _addCrisisCard(
          fallback.crisisResources,
          fallback.message.isEmpty ? supportCardIntro : fallback.message,
        );
      }
    }
  }

  void _addCrisisCard(CrisisResources resources, String intro) {
    final recent = _messages.length > crisisCardCooldown
        ? _messages.sublist(_messages.length - crisisCardCooldown)
        : _messages;
    final alreadyShown = recent.any((m) =>
        m.isSupport && m.crisisResources?.signature == resources.signature);
    if (alreadyShown) return;

    _messages.add(ChatMessage(
      id: 'msg_${_nextId++}',
      role: ChatRole.support,
      text: intro,
      timestamp: _clock(),
      crisisResources: resources,
    ));
    _notify();
  }

  String _errorText(ChatServiceException? e) {
    final name = character.name;
    return switch (e?.kind) {
      ChatErrorKind.network =>
        "Can't reach $name right now. Check your connection, then tap your message to try again.",
      ChatErrorKind.timeout =>
        '$name is taking too long to answer. Tap your message to try again.',
      _ => "$name couldn't answer just now. Tap your message to try again.",
    };
  }

  /// Delivered user/assistant turns before [message]. Notices, support
  /// cards and failed messages are never sent as history.
  List<ChatMessage> _historyBefore(ChatMessage message) {
    final end = _messages.indexWhere((m) => m.id == message.id);
    return _messages
        .take(end == -1 ? _messages.length : end)
        .where((m) => m.isConversationTurn)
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
