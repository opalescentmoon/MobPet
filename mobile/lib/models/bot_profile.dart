import 'character.dart';

/// The Gender field of the Bot Profile page. [apiValue] is what the backend
/// sends and accepts.
enum Gender {
  male('male', 'Male'),
  female('female', 'Female'),
  nonBinary('non_binary', 'Non-binary'),
  unspecified('unspecified', 'Unspecified');

  const Gender(this.apiValue, this.label);

  final String apiValue;
  final String label;

  static Gender fromApi(Object? value) => Gender.values
      .firstWhere((g) => g.apiValue == value, orElse: () => Gender.unspecified);
}

/// Field limits shared with the backend (routes/me.routes.ts). Counted in
/// UTF-16 code units, like the server, so an emoji counts as 2.
abstract final class BotProfileLimits {
  static const name = 60;
  static const bio = 800;
  static const personality = 500;
}

/// The companion's identity as edited on the Bot Profile page.
class BotProfile {
  const BotProfile({
    required this.id,
    required this.name,
    this.gender = Gender.unspecified,
    this.bio = '',
    this.personality = '',
    this.avatarUrl,
  });

  factory BotProfile.fromJson(Map<String, dynamic> json) => BotProfile(
        id: json['id'] as String,
        name: json['name'] as String,
        gender: Gender.fromApi(json['gender']),
        bio: json['bio'] as String? ?? '',
        personality: json['personality'] as String? ?? '',
        avatarUrl: json['avatarUrl'] as String?,
      );

  final String id;
  final String name;
  final Gender gender;
  final String bio;
  final String personality;

  /// Always null for now: profile picture upload has no storage yet.
  final String? avatarUrl;

  BotProfile copyWith({String? name, Gender? gender, String? bio, String? personality}) =>
      BotProfile(
        id: id,
        name: name ?? this.name,
        gender: gender ?? this.gender,
        bio: bio ?? this.bio,
        personality: personality ?? this.personality,
        avatarUrl: avatarUrl,
      );

  /// Only the fields that differ from [before], as the PATCH body.
  Map<String, Object> changesFrom(BotProfile before) => {
        if (name != before.name) 'name': name,
        if (gender != before.gender) 'gender': gender.apiValue,
        if (bio != before.bio) 'bio': bio,
        if (personality != before.personality) 'personality': personality,
      };

  /// The chat screen's character. A signed-in backend ignores the profile
  /// fields and reads the saved profile itself; they matter for the offline
  /// preview and the header.
  Character toCharacter({Character? base}) => Character(
        id: id,
        name: name,
        avatarAsset: base?.avatarAsset,
        gender: gender == Gender.unspecified ? null : gender.label,
        bio: bio.isEmpty ? null : bio,
        personality: personality.isEmpty ? null : personality,
        styleRules: base?.styleRules ?? const [],
        userNickname: base?.userNickname,
      );
}
