import 'dart:async';

/// A one-way "stop" switch for a single message submission.
///
/// One signal belongs to exactly one submission, so cancelling it can never
/// affect another request. Once cancelled it stays cancelled.
class CancelSignal {
  final Completer<void> _completer = Completer<void>();
  bool _cancelled = false;

  bool get isCancelled => _cancelled;

  /// Completes when [cancel] is called.
  Future<void> get whenCancelled => _completer.future;

  void cancel() {
    if (_cancelled) return;
    _cancelled = true;
    _completer.complete();
  }
}
