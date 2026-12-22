import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../controllers/pet_overlay_controller.dart';
import '../theme/app_theme.dart';
import '../widgets/home/home_widgets.dart';
import '../widgets/home/wardrobe_sheet.dart';

/// The landing page after sign-in: the companion in the middle, its profile
/// picture top left, settings / chat / wardrobe top right, and "Show Mochi"
/// at the bottom to bring it onto the screen over other apps.
class HomePage extends StatelessWidget {
  const HomePage({
    super.key,
    required this.name,
    required this.overlay,
    required this.onOpenBotProfile,
    required this.onOpenSettings,
    required this.onOpenChat,
    this.avatarUrl,
    this.loading = false,
    this.loadError,
    this.onRetry,
  });

  /// The selected companion's name; null while it loads.
  final String? name;
  final String? avatarUrl;
  final bool loading;

  /// Why the companion could not be loaded, if it couldn't.
  final String? loadError;
  final VoidCallback? onRetry;

  final PetOverlayController overlay;
  final VoidCallback onOpenBotProfile;
  final VoidCallback onOpenSettings;
  final VoidCallback onOpenChat;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: p.overlayStyle,
      child: Scaffold(
        backgroundColor: p.homeBackground,
        body: SafeArea(
          child: LayoutBuilder(
            builder: (context, constraints) {
              // The companion scales with the screen but leaves room for the
              // buttons around it.
              final chibiWidth = math.min(constraints.maxWidth * 0.42, 210.0);
              final chibiHeight = math.min(chibiWidth * 1.6, constraints.maxHeight * 0.38);
              return Stack(
                children: [
                  Positioned(
                    top: HomeMetrics.edgePadding,
                    left: HomeMetrics.edgePadding,
                    child: CompanionAvatarButton(
                      name: name ?? 'your companion',
                      imageUrl: avatarUrl,
                      onTap: onOpenBotProfile,
                    ),
                  ),
                  Positioned(
                    top: HomeMetrics.edgePadding,
                    right: HomeMetrics.edgePadding,
                    child: Column(
                      children: [
                        HomeNavButton(
                          key: const ValueKey('home-settings'),
                          icon: Icons.settings_outlined,
                          label: 'Settings',
                          onTap: onOpenSettings,
                        ),
                        const SizedBox(height: HomeMetrics.navGap),
                        HomeNavButton(
                          key: const ValueKey('home-chat'),
                          icon: Icons.chat_bubble_outline_rounded,
                          label: 'Chat',
                          onTap: onOpenChat,
                        ),
                        const SizedBox(height: HomeMetrics.navGap),
                        HomeNavButton(
                          key: const ValueKey('home-wardrobe'),
                          icon: Icons.door_sliding_outlined,
                          label: 'Wardrobe',
                          onTap: () => showWardrobeSheet(context, companionName: name),
                        ),
                      ],
                    ),
                  ),
                  Align(
                    alignment: const Alignment(0, 0.02),
                    child: SizedBox(
                      width: chibiWidth,
                      height: chibiHeight,
                      child: ChibiDisplay(name: name, loading: loading),
                    ),
                  ),
                  Align(
                    alignment: Alignment.bottomCenter,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(24, 0, 24, 56),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (loadError != null) _LoadError(message: loadError!, onRetry: onRetry),
                          ListenableBuilder(
                            listenable: overlay,
                            builder: (context, _) => _PetAction(name: name, overlay: overlay),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class _LoadError extends StatelessWidget {
  const _LoadError({required this.message, this.onRetry});

  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        children: [
          Text(message, key: const ValueKey('home-load-error'), textAlign: TextAlign.center,
              style: TextStyle(fontSize: 13.5, color: p.textSecondary)),
          if (onRetry != null)
            TextButton(onPressed: onRetry, child: const Text('Try again')),
        ],
      ),
    );
  }
}

/// "Show Mochi" / "Hide Mochi", with the permission and failure flows.
class _PetAction extends StatelessWidget {
  const _PetAction({required this.name, required this.overlay});

  final String? name;
  final PetOverlayController overlay;

  @override
  Widget build(BuildContext context) {
    final name = this.name;
    final active = overlay.isActive;
    return PetActionButton(
      label: name == null ? 'Show' : (active ? 'Hide $name' : 'Show $name'),
      busy: overlay.status == PetOverlayStatus.starting,
      onPressed: name == null ? null : () => active ? _hide(context, name) : _show(context, name),
    );
  }

  Future<void> _hide(BuildContext context, String name) async {
    await overlay.hide();
    if (context.mounted) _snack(context, '$name is back home.');
  }

  Future<void> _show(BuildContext context, String name) async {
    final status = await overlay.show(name: name);
    if (!context.mounted) return;
    switch (status) {
      case PetOverlayStatus.active:
        _snack(context, '$name is on your screen. Double-tap $name to come back here, or tap once to show × and hide $name.');
      case PetOverlayStatus.permissionRequired:
        await _explainPermission(context, name);
      case PetOverlayStatus.unsupported:
        await showDialog<void>(
          context: context,
          builder: (context) => AlertDialog(
            title: Text('Show $name on your screen'),
            content: Text(
                'Bringing $name on top of other apps is available on Android only for now.'),
            actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('OK'))],
          ),
        );
      case PetOverlayStatus.failed:
        _snack(context, overlay.error ?? '$name could not be shown. Please try again.');
      case PetOverlayStatus.unknown || PetOverlayStatus.inactive || PetOverlayStatus.starting:
        break;
    }
  }

  Future<void> _explainPermission(BuildContext context, String name) async {
    final open = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        key: const ValueKey('overlay-permission-dialog'),
        title: Text('Let $name walk on your screen'),
        content: Text(
          'To keep $name visible while you use other apps, MobPet needs the '
          '"Display over other apps" permission.\n\n'
          'On the next screen, find MobPet and turn it on, then come back. '
          '$name only takes a small spot and you can hide it any time.',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Not now')),
          TextButton(
            key: const ValueKey('overlay-open-settings'),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Open settings'),
          ),
        ],
      ),
    );
    if (open == true) {
      await overlay.openPermissionSettings(name: name);
    } else {
      overlay.cancelPermissionRequest();
    }
  }

  /// Floats above the main button, so it never covers "Hide".
  void _snack(BuildContext context, String message) => ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      content: Text(message),
      behavior: SnackBarBehavior.floating,
      margin: const EdgeInsets.fromLTRB(24, 0, 24, 56 + HomeMetrics.actionHeight + 16),
    ));
}
