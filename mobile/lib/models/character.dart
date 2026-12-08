/// The companion the user is chatting with.
///
/// Character data is kept apart from the UI, so the chat header and the chat
/// service both read from this model and nothing is hardcoded in a widget.
/// When the profile/personality pages exist, they will produce this object.
///
/// Text fields may use `{{char}}` and `{{user}}`; the backend fills them in.
class Character {
  const Character({
    required this.id,
    required this.name,
    this.avatarAsset,
    this.gender,
    this.bio,
    this.personality,
    this.styleRules = const [],
    this.userNickname,
    this.additionalInstructions,
  });

  final String id;

  /// Display name shown in the chat header.
  final String name;

  /// Local asset path for the circular profile picture, for example
  /// `assets/characters/mochi_avatar.png`. When null, or when the asset can't
  /// be loaded, the header falls back to the first letter of [name].
  final String? avatarAsset;

  final String? gender;

  /// Bio / description. Part of the character's identity.
  final String? bio;
  final String? personality;

  /// How the character writes: tone, pet names, emoji use, etc.
  final List<String> styleRules;

  /// What the character calls the user.
  final String? userNickname;

  /// Extra custom instructions written by the user.
  final String? additionalInstructions;

  /// The `character` object of `POST /api/chat`. UI-only fields (id,
  /// avatar) are not sent.
  Map<String, dynamic> toProfileJson() => {
        'name': name,
        if (gender != null) 'gender': gender,
        if (bio != null) 'bio': bio,
        if (personality != null) 'personality': personality,
        if (styleRules.isNotEmpty) 'styleRules': styleRules,
        if (userNickname != null) 'userNickname': userNickname,
        if (additionalInstructions != null)
          'additionalInstructions': additionalInstructions,
      };
}
