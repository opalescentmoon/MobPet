import 'package:flutter/material.dart';

import '../../models/chibi.dart';
import '../../theme/app_theme.dart';
import '../chibi/chibi_face.dart';
import '../chibi/chibi_figure.dart';

abstract final class HomeMetrics {
  static const double avatarSize = 54;
  static const double navButtonSize = 54;
  static const double navGap = 16;
  static const double edgePadding = 20;
  static const double actionWidth = 176;
  static const double actionMaxWidth = 280;
  static const double actionHeight = 50;
}

/// The companion's round profile picture (upper left): the uploaded picture
/// if there is one, otherwise its chibi face. Opens the Bot Profile.
class CompanionAvatarButton extends StatelessWidget {
  const CompanionAvatarButton({super.key, required this.name, this.imageUrl, this.face, this.onTap});

  final String name;

  /// The uploaded character picture, when there is one.
  final String? imageUrl;

  /// The saved look, drawn when there is no picture (or it fails to load).
  /// Null while it loads: a plain circle.
  final ChibiLook? face;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final url = imageUrl;
    final look = face;
    final fallback = look == null ? null : ChibiFace(look: look, background: p.avatarPlaceholder);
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
                ? fallback
                : Image.network(
                    url,
                    fit: BoxFit.cover,
                    // The face (or the plain circle) if the picture can't be loaded.
                    errorBuilder: (_, _, _) => fallback ?? const SizedBox.shrink(),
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

/// Where the companion stands on the landing page: the chibi built from its
/// layered artwork, breathing, blinking and its halo floating.
class ChibiDisplay extends StatelessWidget {
  const ChibiDisplay({super.key, required this.name, this.loading = false, this.look = ChibiLook.standard});

  final String? name;

  /// The companion has not loaded yet: shown faded.
  final bool loading;

  /// What it wears. Every companion uses the default look until the
  /// Wardrobe exists.
  final ChibiLook look;

  @override
  Widget build(BuildContext context) => Semantics(
        image: true,
        label: name ?? 'Your companion',
        child: AnimatedOpacity(
          opacity: loading ? 0.35 : 1,
          duration: const Duration(milliseconds: 250),
          child: ChibiFigure(key: const ValueKey('chibi-figure'), look: look),
        ),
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
