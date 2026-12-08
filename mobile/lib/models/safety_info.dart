/// Safety metadata returned by the backend with every reply.
///
/// Mirrors `SafetyInfo` in `backend/src/types/chat.types.ts`. The app decides
/// what to show (e.g. the crisis card) from these fields only, never from the
/// text of the AI reply.
library;

/// Thrown when JSON from the backend doesn't match the expected contract.
class ContractException extends FormatException {
  const ContractException(super.message);
}

T _field<T>(Map<String, dynamic> json, String key) {
  final value = json[key];
  if (value is T) return value;
  throw ContractException('Expected "$key" to be $T, got ${value.runtimeType}');
}

enum MessageCategory {
  normal,
  safetySensitive,
  potentiallyDisallowed,
  unknown;

  static MessageCategory fromJson(Object? value) => switch (value) {
        'normal' => normal,
        'safety_sensitive' => safetySensitive,
        'potentially_disallowed' => potentiallyDisallowed,
        // Tolerate categories added to the backend later.
        _ => unknown,
      };
}

enum CrisisContactKind { crisisLine, emergency }

class CrisisContact {
  const CrisisContact({
    required this.id,
    required this.label,
    required this.value,
    required this.dial,
    required this.kind,
  });

  factory CrisisContact.fromJson(Map<String, dynamic> json) => CrisisContact(
        id: _field<String>(json, 'id'),
        label: _field<String>(json, 'label'),
        value: _field<String>(json, 'value'),
        dial: _field<String>(json, 'dial'),
        kind: json['kind'] == 'emergency'
            ? CrisisContactKind.emergency
            : CrisisContactKind.crisisLine,
      );

  final String id;
  final String label;

  /// Display form, e.g. `+62 811 3855 472`.
  final String value;

  /// Dialable form, e.g. `+628113855472`.
  final String dial;
  final CrisisContactKind kind;

  Uri get telUri => Uri(scheme: 'tel', path: dial);
}

class CrisisResources {
  const CrisisResources({
    required this.locale,
    required this.region,
    required this.contacts,
    required this.emergencyGuidance,
  });

  factory CrisisResources.fromJson(Map<String, dynamic> json) =>
      CrisisResources(
        locale: _field<String>(json, 'locale'),
        region: _field<String>(json, 'region'),
        contacts: _field<List<dynamic>>(json, 'contacts')
            .map((c) => CrisisContact.fromJson(c as Map<String, dynamic>))
            .toList(growable: false),
        emergencyGuidance: _field<String>(json, 'emergencyGuidance'),
      );

  final String locale;
  final String region;

  /// May be empty if no verified contact exists for the region yet; the
  /// emergency guidance is still shown then.
  final List<CrisisContact> contacts;
  final String emergencyGuidance;

  /// Identifies "the same card" for de-duplication.
  String get signature =>
      '$locale:${contacts.map((c) => c.id).join(',')}';
}

class SafetyInfo {
  const SafetyInfo({
    required this.categories,
    required this.safetyBehaviorApplied,
    required this.contentSafetyApplied,
    required this.showCrisisResources,
    this.crisisResources,
  });

  /// A reply with no safety layers (used by the mock service).
  static const normal = SafetyInfo(
    categories: [MessageCategory.normal],
    safetyBehaviorApplied: false,
    contentSafetyApplied: false,
    showCrisisResources: false,
  );

  factory SafetyInfo.fromJson(Map<String, dynamic> json) {
    final show = _field<bool>(json, 'showCrisisResources');
    final resources = json['crisisResources'];
    if (show && resources is! Map<String, dynamic>) {
      throw const ContractException(
          'showCrisisResources is true but crisisResources is missing');
    }
    return SafetyInfo(
      categories: _field<List<dynamic>>(json, 'categories')
          .map(MessageCategory.fromJson)
          .toList(growable: false),
      safetyBehaviorApplied: _field<bool>(json, 'safetyBehaviorApplied'),
      contentSafetyApplied: _field<bool>(json, 'contentSafetyApplied'),
      showCrisisResources: show,
      crisisResources: show
          ? CrisisResources.fromJson(resources as Map<String, dynamic>)
          : null,
    );
  }

  final List<MessageCategory> categories;
  final bool safetyBehaviorApplied;
  final bool contentSafetyApplied;
  final bool showCrisisResources;

  /// Non-null exactly when [showCrisisResources] is true.
  final CrisisResources? crisisResources;
}
