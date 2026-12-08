/// The outcome of running a message through a [MessageFilter].
enum FilterStatus { allowed, blocked }

/// Structured filtering decision.
///
/// Mirrors the JSON the Hono backend will return:
/// `{"status": "blocked", "reason": "This message cannot be processed."}`
/// `{"status": "allowed", "reason": null}`
class FilterResult {
  const FilterResult({required this.status, this.reason});

  const FilterResult.allowed() : this(status: FilterStatus.allowed);

  const FilterResult.blocked(String reason)
      : this(status: FilterStatus.blocked, reason: reason);

  factory FilterResult.fromJson(Map<String, dynamic> json) => FilterResult(
        status: json['status'] == 'blocked'
            ? FilterStatus.blocked
            : FilterStatus.allowed,
        reason: json['reason'] as String?,
      );

  final FilterStatus status;
  final String? reason;

  bool get isAllowed => status == FilterStatus.allowed;
  bool get isBlocked => status == FilterStatus.blocked;

  Map<String, dynamic> toJson() => {'status': status.name, 'reason': reason};
}
