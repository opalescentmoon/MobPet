import 'dart:async';

import '../models/character.dart';
import '../models/chat_message.dart';
import 'cancel_signal.dart';
import 'chat_log.dart';
import 'chat_service.dart';
import 'retry_policy.dart';

/// Creates the timer used for retry waits. Replaceable in tests.
typedef TimerFactory = Timer Function(Duration duration, void Function() run);

/// Wraps a single-attempt [ChatService] with automatic retry.
///
/// * Transient failures (see [RetryPolicy.shouldRetry]) are retried with
///   exponential backoff until a reply arrives or [CancelSignal] fires.
/// * Every attempt reuses the caller's `requestId`.
/// * Cancelling stops the retry wait, aborts the active attempt and makes
///   the result of any attempt still in flight unreachable.
class RetryingChatService implements ChatService {
  RetryingChatService(
    this._inner, {
    this.policy = const RetryPolicy(),
    TimerFactory? timerFactory,
  }) : _timerFactory = timerFactory ?? Timer.new;

  final ChatService _inner;
  final RetryPolicy policy;
  final TimerFactory _timerFactory;

  @override
  Future<ChatReply> sendMessage({
    required Character character,
    required String message,
    required List<ChatMessage> history,
    String? requestId,
    CancelSignal? cancel,
    void Function(RetryEvent event)? onRetry,
  }) async {
    final signal = cancel ?? CancelSignal();
    var retries = 0;

    while (true) {
      _throwIfCancelled(signal);
      try {
        return await _attempt(
          signal,
          () => _inner.sendMessage(
            character: character,
            message: message,
            history: history,
            requestId: requestId,
            cancel: signal,
          ),
        );
      } on ChatServiceException catch (error) {
        _throwIfCancelled(signal);
        if (error.kind == ChatErrorKind.cancelled || !policy.shouldRetry(error)) {
          rethrow;
        }
        final delay = policy.delayFor(retries, retryAfter: error.retryAfter);
        retries++;
        chatLog('retry_scheduled', {
          'requestId': requestId,
          'retry': retries,
          'delayMs': delay.inMilliseconds,
          'kind': error.kind.name,
          'status': error.statusCode,
        });
        onRetry?.call(
            RetryEvent(retryNumber: retries, delay: delay, error: error));
        await _wait(delay, signal);
      }
    }
  }

  void _throwIfCancelled(CancelSignal signal) {
    if (signal.isCancelled) throw const ChatServiceException.cancelled();
  }

  /// Runs one attempt, but gives up on it the moment [signal] fires, even if
  /// the inner service can't abort. Whatever it returns later is discarded.
  Future<ChatReply> _attempt(
      CancelSignal signal, Future<ChatReply> Function() run) {
    final result = Completer<ChatReply>();
    run().then((reply) {
      if (!result.isCompleted && !signal.isCancelled) result.complete(reply);
    }, onError: (Object error, StackTrace stack) {
      if (!result.isCompleted) result.completeError(error, stack);
    });
    signal.whenCancelled.then((_) {
      if (!result.isCompleted) {
        result.completeError(const ChatServiceException.cancelled());
      }
    });
    return result.future;
  }

  /// A retry wait that ends immediately on cancellation.
  Future<void> _wait(Duration delay, CancelSignal signal) {
    final done = Completer<void>();
    final timer = _timerFactory(delay, () {
      if (!done.isCompleted) done.complete();
    });
    signal.whenCancelled.then((_) {
      timer.cancel();
      if (!done.isCompleted) {
        done.completeError(const ChatServiceException.cancelled());
      }
    });
    return done.future;
  }
}
