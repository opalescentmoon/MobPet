import '../models/filter_result.dart';

/// Client-side pre-send check.
///
/// This only catches input the backend would reject anyway (empty, too
/// long), so the user gets instant feedback. It never blocks a message
/// because of its *content*: content safety is handled on the backend, which
/// always forwards the message to the model with the right safety
/// instructions instead of rejecting it.
abstract interface class MessageFilter {
  Future<FilterResult> checkMessage(String message);
}

/// Validates shape only (empty / length), matching the backend's limits.
class InputValidationFilter implements MessageFilter {
  const InputValidationFilter({this.maxLength = 2000});

  /// Must not exceed the backend's limit for `message` (4000).
  final int maxLength;

  @override
  Future<FilterResult> checkMessage(String message) async {
    if (message.trim().isEmpty) {
      return const FilterResult.blocked('Message cannot be empty.');
    }
    if (message.length > maxLength) {
      return const FilterResult.blocked(
          "That message is a little too long. Could you shorten it?");
    }
    return const FilterResult.allowed();
  }
}
