import 'package:flutter/material.dart';

import '../models/chibi.dart';
import '../theme/app_theme.dart';
import 'chibi/chibi_face.dart';

/// Fixed pink header with the companion's circular avatar and name.
///
/// Nothing character-specific is hardcoded: pass any [name] and [avatar].
/// The header extends under the status bar and pads itself with the top
/// safe-area inset.
class ChatHeader extends StatelessWidget {
  const ChatHeader({
    super.key,
    required this.name,
    this.avatar,
    this.face,
    this.onBack,
    this.onAvatarTap,
    this.onSettingsTap,
  });

  final String name;

  /// Profile picture, e.g. `AssetImage('assets/characters/mochi.png')`.
  /// If null or it fails to load, the first letter of [name] is shown.
  final ImageProvider? avatar;

  /// The companion's saved look: its face shows when there is no [avatar]
  /// (or it can't be loaded), instead of the initial.
  final ChibiLook? face;

  /// Shows a back arrow when set.
  final VoidCallback? onBack;

  /// Opens the Bot Profile page. The avatar and name are tappable when set.
  final VoidCallback? onAvatarTap;

  /// Opens User Settings. Shows the user's own avatar button when set.
  final VoidCallback? onSettingsTap;

  static const double avatarSize = 44;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final topInset = MediaQuery.paddingOf(context).top;

    return Container(
      padding: EdgeInsets.fromLTRB(
          onBack != null ? 4 : 16, topInset + 10, onSettingsTap != null ? 8 : 16, 12),
      decoration: BoxDecoration(
        color: p.headerBackground,
        boxShadow: [
          BoxShadow(color: p.shadow, blurRadius: 6, offset: const Offset(0, 2)),
        ],
      ),
      child: Row(
        children: [
          if (onBack != null)
            IconButton(
              onPressed: onBack,
              icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20),
              color: p.textPrimary,
              tooltip: 'Back',
            ),
          Expanded(
            child: Semantics(
              button: onAvatarTap != null,
              label: onAvatarTap != null ? 'Open $name\'s profile' : null,
              child: GestureDetector(
                onTap: onAvatarTap,
                behavior: HitTestBehavior.opaque,
                child: Row(
                  children: [
                    _Avatar(name: name, image: avatar, face: face, size: avatarSize),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w600,
                          color: p.textPrimary,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          if (onSettingsTap != null)
            IconButton(
              key: const ValueKey('chat-header-settings'),
              onPressed: onSettingsTap,
              tooltip: 'Settings',
              icon: CircleAvatar(
                radius: 17,
                backgroundColor: p.profileAccent,
                child: Icon(Icons.person_rounded,
                    size: 22, color: p.onAvatarPlaceholder),
              ),
            ),
        ],
      ),
    );
  }
}

class _Avatar extends StatelessWidget {
  const _Avatar({required this.name, required this.image, required this.face, required this.size});

  final String name;
  final ImageProvider? image;
  final ChibiLook? face;
  final double size;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final initial = name.trim().isEmpty ? '?' : name.trim()[0].toUpperCase();

    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: Border.all(color: p.inputField, width: 2),
      ),
      child: CircleAvatar(
        backgroundColor: p.userBubble,
        foregroundImage: image,
        // Keeps the letter fallback if the image can't be loaded.
        onForegroundImageError: image == null ? null : (_, _) {},
        child: face != null
            ? ChibiFace(look: face!, background: p.userBubble)
            : Text(
                initial,
                style: TextStyle(fontWeight: FontWeight.w600, color: p.accent),
              ),
      ),
    );
  }
}
