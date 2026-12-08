import '../models/filter_result.dart';

/// Checks a user message before it is handed to the AI model.
///
/// This is an interface so the placeholder below can be swapped for a real
/// moderation implementation without touching the UI or the chat service.
///
/// IMPORTANT: client-side filtering is a convenience only and can be
/// bypassed. The Hono backend must run its own moderation before anything is
/// forwarded to Gemma.
abstract interface class MessageFilter {
  Future<FilterResult> checkMessage(String message);
}

/// Demonstration-only keyword filter.
///
/// It catches nothing beyond the literal keywords below and must NOT be
/// treated as an actual ToS policy or a reliable way to detect violations.
class PlaceholderMessageFilter implements MessageFilter {
  const PlaceholderMessageFilter({
    this.blockedKeywords = const ['placeholder_blocked_keyword'],
    this.maxLength = 2000,
  });

  final List<String> blockedKeywords;
  final int maxLength;

  @override
  Future<FilterResult> checkMessage(String message) async {
    // TODO: Replace this placeholder with a proper ToS and content
    // moderation implementation (enforced on the Hono backend).

    final trimmed = message.trim();

    if (trimmed.isEmpty) {
      return const FilterResult.blocked('Message cannot be empty.');
    }

    if (trimmed.length > maxLength) {
      return const FilterResult.blocked('That message is a little too long.');
    }

    final normalized = trimmed.toLowerCase();
    final containsBlockedKeyword = blockedKeywords.any(
      (keyword) => normalized.contains(keyword.toLowerCase()),
    );

    if (containsBlockedKeyword) {
      return const FilterResult.blocked('This message cannot be processed.');
    }

    return const FilterResult.allowed();
  }
}
