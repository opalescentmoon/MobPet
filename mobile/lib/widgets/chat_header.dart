import 'package:flutter/material.dart';

import '../theme/app_colors.dart';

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
    this.onBack,
    this.onAvatarTap,
  });

  final String name;

  /// Profile picture, e.g. `AssetImage('assets/characters/mochi.png')`.
  /// If null or it fails to load, the first letter of [name] is shown.
  final ImageProvider? avatar;

  /// Shows a back arrow when set.
  final VoidCallback? onBack;

  /// Hook for opening the character profile later.
  final VoidCallback? onAvatarTap;

  static const double avatarSize = 44;

  @override
  Widget build(BuildContext context) {
    final topInset = MediaQuery.paddingOf(context).top;

    return Container(
      padding: EdgeInsets.fromLTRB(onBack != null ? 4 : 16, topInset + 10, 16, 12),
      decoration: const BoxDecoration(
        color: AppColors.headerBackground,
        boxShadow: [
          BoxShadow(color: AppColors.shadow, blurRadius: 6, offset: Offset(0, 2)),
        ],
      ),
      child: Row(
        children: [
          if (onBack != null)
            IconButton(
              onPressed: onBack,
              icon: const Icon(Icons.arrow_back_ios_new_rounded, size: 20),
              color: AppColors.textPrimary,
              tooltip: 'Back',
            ),
          GestureDetector(
            onTap: onAvatarTap,
            child: _Avatar(name: name, image: avatar, size: avatarSize),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w600,
                color: AppColors.textPrimary,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _Avatar extends StatelessWidget {
  const _Avatar({required this.name, required this.image, required this.size});

  final String name;
  final ImageProvider? image;
  final double size;

  @override
  Widget build(BuildContext context) {
    final initial = name.trim().isEmpty ? '?' : name.trim()[0].toUpperCase();

    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: Border.all(color: Colors.white, width: 2),
      ),
      child: CircleAvatar(
        backgroundColor: AppColors.userBubble,
        foregroundImage: image,
        // Keeps the letter fallback if the image can't be loaded.
        onForegroundImageError: image == null ? null : (_, _) {},
        child: Text(
          initial,
          style: const TextStyle(
            fontWeight: FontWeight.w600,
            color: AppColors.sendButton,
          ),
        ),
      ),
    );
  }
}
