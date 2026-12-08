/// The companion the user is chatting with.
///
/// Character data is kept apart from the UI, so the chat header and the chat
/// service both read from this model and nothing is hardcoded in a widget.
/// When the profile/personality pages exist, they will produce this object.
class Character {
  const Character({
    required this.id,
    required this.name,
    this.avatarAsset,
  });

  final String id;

  /// Display name shown in the chat header.
  final String name;

  /// Local asset path for the circular profile picture, for example
  /// `assets/characters/mochi_avatar.png`. When null, or when the asset can't
  /// be loaded, the header falls back to the first letter of [name].
  final String? avatarAsset;
}
