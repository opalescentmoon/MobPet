import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';

abstract final class HomeMetrics {
  static const double avatarSize = 54;
  static const double navButtonSize = 54;
  static const double navGap = 16;
  static const double edgePadding = 20;
  static const double actionWidth = 176;
  static const double actionMaxWidth = 280;
  static const double actionHeight = 50;
}

/// The companion's round profile picture (upper left). A solid circle until
/// a picture exists. Opens the Bot Profile.
class CompanionAvatarButton extends StatelessWidget {
  const CompanionAvatarButton({super.key, required this.name, this.imageUrl, this.onTap});

  final String name;

  /// The saved character picture, when there is one.
  final String? imageUrl;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final url = imageUrl;
    return Semantics(
      button: true,
      label: "Open $name's profile",
      child: Material(
        key: const ValueKey('home-avatar'),
        color: p.avatarPlaceholder,
        shape: const CircleBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox.square(
            dimension: HomeMetrics.avatarSize,
            child: url == null
                ? null
                : Image.network(
                    url,
                    fit: BoxFit.cover,
                    // Keep the plain circle if the picture can't be loaded.
                    errorBuilder: (_, _, _) => const SizedBox.shrink(),
                  ),
          ),
        ),
      ),
    );
  }
}

/// A round button on the right edge (settings, chat, wardrobe).
class HomeNavButton extends StatelessWidget {
  const HomeNavButton({super.key, required this.icon, required this.label, required this.onTap});

  final IconData icon;

  /// Tooltip and screen-reader label.
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Tooltip(
      message: label,
      child: Material(
        color: p.homeButton,
        shape: const CircleBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox.square(
            dimension: HomeMetrics.navButtonSize,
            child: Icon(icon, size: 28, color: p.homeIcon, semanticLabel: label),
          ),
        ),
      ),
    );
  }
}

/// Where the companion stands on the landing page.
///
/// For now a plain placeholder shape: there is no chibi artwork yet. It takes
/// the companion's [name] so the real sprite (its saved appearance, idle /
/// walk / interaction animations) can replace [_Placeholder] here without
/// changing the page.
class ChibiDisplay extends StatelessWidget {
  const ChibiDisplay({super.key, required this.name, this.loading = false});

  final String? name;

  /// The companion has not loaded yet: shown faded.
  final bool loading;

  @override
  Widget build(BuildContext context) => Semantics(
        image: true,
        label: name == null ? 'Your companion' : '$name (character art coming soon)',
        child: AnimatedOpacity(
          opacity: loading ? 0.35 : 1,
          duration: const Duration(milliseconds: 250),
          child: const _Placeholder(key: ValueKey('chibi-placeholder')),
        ),
      );
}

class _Placeholder extends StatelessWidget {
  const _Placeholder({super.key});

  @override
  Widget build(BuildContext context) => DecoratedBox(
        decoration: ShapeDecoration(
          color: MobPetPalette.of(context).avatarPlaceholder,
          shape: const OvalBorder(),
        ),
        child: const SizedBox.expand(),
      );
}

/// The main call to action at the bottom: "Show Mochi" / "Hide Mochi".
class PetActionButton extends StatelessWidget {
  const PetActionButton({super.key, required this.label, required this.onPressed, this.busy = false});

  final String label;
  final VoidCallback? onPressed;

  /// Waiting for the overlay to confirm: shows a spinner, can't be pressed.
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return ConstrainedBox(
      constraints: const BoxConstraints(
        minWidth: HomeMetrics.actionWidth,
        maxWidth: HomeMetrics.actionMaxWidth,
        minHeight: HomeMetrics.actionHeight,
      ),
      child: FilledButton(
        key: const ValueKey('home-pet-action'),
        onPressed: busy ? null : onPressed,
        style: FilledButton.styleFrom(
          backgroundColor: p.homeAction,
          foregroundColor: p.onHomeAction,
          disabledBackgroundColor: p.homeAction.withValues(alpha: busy ? 1 : 0.5),
          disabledForegroundColor: p.onHomeAction,
          minimumSize: const Size(HomeMetrics.actionWidth, HomeMetrics.actionHeight),
          padding: const EdgeInsets.symmetric(horizontal: 24),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600, letterSpacing: 0.2),
        ),
        child: busy
            ? SizedBox(
                width: 22,
                height: 22,
                child: CircularProgressIndicator(strokeWidth: 2.5, color: p.onHomeAction, semanticsLabel: 'Starting'),
              )
            : Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, softWrap: false),
      ),
    );
  }
}
