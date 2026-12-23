import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';

import '../models/character.dart';
import '../models/chat_message.dart';
import '../models/safety_info.dart';
import '../services/cancel_signal.dart';
import '../services/chat_log.dart';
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

/// One send attempt of one user message: its own request id (shared by all
/// retries) and its own cancel signal. Never shared between messages.
class _Submission {
  _Submission(this.requestId);
  final String requestId;
  final CancelSignal cancel = CancelSignal();
  bool retrying = false;
}

/// Holds the conversation for the active session and runs the send flow:
/// validate input -> show user message -> typing -> ChatService -> show reply
/// (+ crisis card when the backend's safety metadata asks for it).
///
/// Widgets only call [send] / [retry] and listen for changes.
class ChatController extends ChangeNotifier {
  ChatController({
    required this._character,
    required this._chatService,
    required this._messageFilter,
    DateTime Function()? clock,
    this.crisisCardCooldown = 12,
    Random? random,
  })  : _clock = clock ?? DateTime.now,
        _random = random ?? Random.secure();

  Character _character;

  /// The companion being chatted with. Replaced after a Bot Profile edit;
  /// a signed-in backend always uses the saved profile anyway.
  Character get character => _character;
  set character(Character value) {
    if (identical(value, _character)) return;
    _character = value;
    _notify();
  }

  final ChatService _chatService;
  final MessageFilter _messageFilter;
  final DateTime Function() _clock;
  final Random _random;

  /// The same crisis card isn't shown again within this many messages.
  final int crisisCardCooldown;

  final List<ChatMessage> _messages = [];

  /// Failed user message id -> the error notice shown for it.
  final Map<String, String> _errorNoticeFor = {};
  bool _isValidating = false;
  bool _isTyping = false;
  bool _disposed = false;

  /// The submission currently waiting for a reply (or retrying), if any.
  _Submission? _active;
  String? _statusText;
  int _nextId = 0;

  /// Conversation in chronological order (oldest first).
  List<ChatMessage> get messages => List.unmodifiable(_messages);

  /// True while the companion is "writing" a reply.
  bool get isTyping => _isTyping;

  /// True while a request is in flight or waiting to be retried: the UI
  /// shows Cancel instead of Send.
  bool get canCancel => _active != null;

  /// Small status line: "Connection lost. Retrying...", "Retry stopped", ...
  String? get statusText => _statusText;

  /// True while a message is being processed. New sends are ignored, which
  /// prevents duplicate submissions.
  bool get isBusy => _isValidating || _isTyping;

  static const supportCardIntro =
      "You don't have to go through this alone. These people can help right now:";

  /// Puts the saved chat (from the server, oldest first) before anything
  /// already on screen. Saved messages that are already shown (sent from
  /// this phone while the history was loading) are not added twice.
  void restore(List<ChatMessage> saved) {
    final turns = saved.where((m) => m.isConversationTurn).toList();
    if (turns.isEmpty) return;
    final shownIds = _messages.map((m) => m.id).toSet();
    final fresh = turns.where((m) => !shownIds.contains(m.id)).toList();
    // The saved list may end with exchanges this phone already shows.
    final local = _messages.where((m) => m.isConversationTurn).toList();
    var overlap = 0;
    for (var n = local.length < fresh.length ? local.length : fresh.length; n > 0; n--) {
      final tail = fresh.sublist(fresh.length - n);
      var same = true;
      for (var i = 0; i < n && same; i++) {
        same = tail[i].role == local[i].role && tail[i].text == local[i].text;
      }
      if (same) {
        overlap = n;
        break;
      }
    }
    _messages.insertAll(0, fresh.sublist(0, fresh.length - overlap));
    _notify();
  }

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

  /// Stops the active request and its retries immediately. The user's
  /// message stays; a reply that arrives later is ignored.
  void cancelRequest() {
    final submission = _active;
    if (submission == null) return;
    chatLog('cancelled', {'requestId': submission.requestId});
    submission.cancel.cancel();
    _active = null;
    _isTyping = false;
    _statusText = submission.retrying ? 'Retry stopped' : 'Request cancelled';
    _notify();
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
    // New id per submission; the same id is reused by every retry of it.
    final submission = _Submission(_newRequestId());
    final clock = Stopwatch()..start();
    chatLog('submitted', {'requestId': submission.requestId});
    _active = submission;
    _isTyping = true;
    _statusText = null;
    _notify();

    // Ignore anything from a submission that was cancelled or superseded.
    bool stale() => _disposed || !identical(_active, submission);

    try {
      final reply = await _chatService.sendMessage(
        character: character,
        message: userMessage.text,
        history: _historyBefore(userMessage),
        requestId: submission.requestId,
        cancel: submission.cancel,
        onRetry: (event) {
          if (stale()) return;
          submission.retrying = true;
          _statusText = _retryText(event.error);
          // Don't leave a possibly at-risk user with only a spinner.
          final fallback = event.error.supportFallback;
          if (fallback != null) {
            _addCrisisCard(
              fallback.crisisResources,
              fallback.message.isEmpty ? supportCardIntro : fallback.message,
            );
          }
          _notify();
        },
      );
      if (stale()) return;
      chatLog('reply_shown',
          {'requestId': submission.requestId, 'totalMs': clock.elapsedMilliseconds});

      _active = null;
      _isTyping = false;
      _statusText = null;
      // The reply is always shown, whatever the safety metadata says.
      _add(ChatRole.assistant, reply.reply);
      final resources = reply.safety.crisisResources;
      if (reply.safety.showCrisisResources && resources != null) {
        _addCrisisCard(resources, supportCardIntro);
      }
    } catch (error) {
      if (stale()) return;
      if (error is ChatServiceException &&
          error.kind == ChatErrorKind.cancelled) {
        return;
      }
      debugPrint('ChatController: reply failed: $error');
      _active = null;
      _isTyping = false;
      _statusText = null;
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

  String _retryText(ChatServiceException e) => switch (e.kind) {
        ChatErrorKind.network ||
        ChatErrorKind.timeout =>
          'Connection lost. Retrying...',
        _ when e.statusCode == 429 => 'Server is busy. Retrying...',
        _ => 'Something went wrong. Retrying...',
      };

  String _newRequestId() {
    final bits = List.generate(
        4, (_) => _random.nextInt(1 << 32).toRadixString(16).padLeft(8, '0'));
    return 'req_${DateTime.now().microsecondsSinceEpoch.toRadixString(16)}_${bits.join()}';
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
    _active?.cancel.cancel(); // Stops timers and aborts the request.
    _active = null;
    super.dispose();
  }
}
