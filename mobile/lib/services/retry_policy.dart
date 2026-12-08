import 'chat_service.dart';

/// Central, adjustable retry configuration.
///
/// Delays double from [baseDelay] (2s, 4s, 8s, 16s) and stay at [maxDelay]
/// (30s) after that. Retries have no attempt limit: they continue until a
/// reply arrives, a permanent error occurs, or the user cancels.
class RetryPolicy {
  const RetryPolicy({
    this.baseDelay = const Duration(seconds: 2),
    this.maxDelay = const Duration(seconds: 30),
    this.maxRetryAfter = const Duration(minutes: 2),
    this.retryableStatusCodes = const {408, 429, 500, 502, 503, 504},
  });

  final Duration baseDelay;
  final Duration maxDelay;

  /// Upper bound for a server-provided `Retry-After`, so a bad header can't
  /// stall the chat for hours (the user can still cancel at any time).
  final Duration maxRetryAfter;

  /// HTTP statuses that are worth retrying. Everything else (400, 401, 403,
  /// 404, ...) is permanent and shown as an error.
  final Set<int> retryableStatusCodes;

  /// Whether [error] is transient: timeouts, connection failures, or a
  /// retryable HTTP status.
  bool shouldRetry(ChatServiceException error) {
    switch (error.kind) {
      case ChatErrorKind.cancelled:
        return false;
      case ChatErrorKind.network:
      case ChatErrorKind.timeout:
        return true;
      case ChatErrorKind.server:
      case ChatErrorKind.invalidResponse:
        return retryableStatusCodes.contains(error.statusCode);
    }
  }

  /// Wait before retry number [retryIndex] (0 = first retry).
  /// A `Retry-After` value ([retryAfter]) takes precedence over backoff.
  Duration delayFor(int retryIndex, {Duration? retryAfter}) {
    if (retryAfter != null) {
      if (retryAfter.isNegative) return Duration.zero;
      return retryAfter > maxRetryAfter ? maxRetryAfter : retryAfter;
    }
    final factor = 1 << (retryIndex < 0 ? 0 : (retryIndex > 20 ? 20 : retryIndex));
    final delay = baseDelay * factor;
    return delay > maxDelay ? maxDelay : delay;
  }
}
