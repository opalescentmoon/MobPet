import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../controllers/pet_overlay_controller.dart';
import '../controllers/wardrobe_controller.dart';
import '../models/chibi.dart';
import '../theme/app_theme.dart';
import '../widgets/home/home_widgets.dart';
import '../widgets/home/wardrobe_sheet.dart';

/// The landing page after sign-in: the companion in the middle, its profile
/// picture top left, settings / chat / wardrobe top right, and "Show Mochi"
/// at the bottom to bring it onto the screen over other apps.
///
/// The Wardrobe opens over the lower half of this page: the three buttons
/// fade away and the companion moves up above the sheet, where it shows the
/// look being tried on.
class HomePage extends StatefulWidget {
  const HomePage({
    super.key,
    required this.name,
    required this.overlay,
    required this.onOpenBotProfile,
    required this.onOpenSettings,
    required this.onOpenChat,
    this.look,
    this.onSaveLook,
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

  /// The companion's saved look; null while it loads.
  final ChibiLook? look;

  /// Stores a look chosen in the Wardrobe and returns it as stored.
  final Future<ChibiLook> Function(ChibiLook look)? onSaveLook;

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> with SingleTickerProviderStateMixin {
  /// The Wardrobe sheet's slide: 0 closed, 1 open. Drives the companion's
  /// move and the buttons' fade too.
  late final AnimationController _wardrobe = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 320),
    reverseDuration: const Duration(milliseconds: 260),
  );

  /// The open Wardrobe visit, if any.
  WardrobeController? _editing;

  @override
  void dispose() {
    _wardrobe.dispose();
    _editing?.dispose();
    super.dispose();
  }

  Future<void> _openWardrobe() async {
    final save = widget.onSaveLook;
    final look = widget.look;
    if (_editing != null || save == null) return;
    if (look == null) {
      _snack(context, 'Just a moment, still getting ${widget.name ?? 'your companion'} ready.');
      return;
    }
    final editing = WardrobeController(saved: look, save: save);
    setState(() => _editing = editing);
    final saved = await showWardrobeSheet(context, controller: editing, animation: _wardrobe);
    if (!mounted) return;
    setState(() => _editing = null);
    editing.dispose();
    if (saved) _snack(context, '${widget.name ?? 'Your companion'} has a new look!');
  }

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
              final chibiHeight = math.min(
                math.min(constraints.maxWidth * 0.42, 210.0) * 1.6,
                constraints.maxHeight * 0.38,
              );
              final chibiWidth = chibiHeight * ChibiRig.viewWidth / ChibiRig.viewHeight;
              return AnimatedBuilder(
                animation: _wardrobe,
                builder: (context, _) => _layout(context, constraints, chibiWidth, chibiHeight),
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _layout(BuildContext context, BoxConstraints constraints, double chibiWidth, double chibiHeight) {
    final name = widget.name;
    final mq = MediaQuery.of(context);
    final open = Curves.easeOutCubic.transform(_wardrobe.value.clamp(0.0, 1.0));

    // Closed: a little below the middle. Open: centred in the space above the
    // sheet (in this SafeArea's coordinates), shrunk if it would not fit.
    final above = mq.size.height - WardrobeSheet.heightFor(mq.size) - mq.padding.top;
    final openHeight = math.min(chibiHeight, math.max(above - 28, 0.0));
    final height = chibiHeight + (openHeight - chibiHeight) * open;
    final width = chibiWidth * height / chibiHeight;
    // Where Alignment(0, 0.02) puts it.
    final closedCenter = (constraints.maxHeight - chibiHeight) / 2 * 1.02 + chibiHeight / 2;
    final center = closedCenter + (above / 2 - closedCenter) * open;
    final buttonsShown = open < 1;
    final editing = _editing;

    return Stack(
      children: [
        Positioned(
          top: HomeMetrics.edgePadding,
          left: HomeMetrics.edgePadding,
          child: CompanionAvatarButton(
            name: name ?? 'your companion',
            imageUrl: widget.avatarUrl,
            face: widget.look,
            onTap: widget.onOpenBotProfile,
          ),
        ),
        if (buttonsShown)
          Positioned(
            top: HomeMetrics.edgePadding,
            right: HomeMetrics.edgePadding,
            child: IgnorePointer(
              ignoring: open > 0,
              child: Opacity(
                opacity: 1 - open,
                child: Column(
                  children: [
                    HomeNavButton(
                      key: const ValueKey('home-settings'),
                      icon: Icons.settings_outlined,
                      label: 'Settings',
                      onTap: widget.onOpenSettings,
                    ),
                    const SizedBox(height: HomeMetrics.navGap),
                    HomeNavButton(
                      key: const ValueKey('home-chat'),
                      icon: Icons.chat_bubble_outline_rounded,
                      label: 'Chat',
                      onTap: widget.onOpenChat,
                    ),
                    const SizedBox(height: HomeMetrics.navGap),
                    HomeNavButton(
                      key: const ValueKey('home-wardrobe'),
                      icon: Icons.door_sliding_outlined,
                      label: 'Wardrobe',
                      onTap: _openWardrobe,
                    ),
                  ],
                ),
              ),
            ),
          ),
        Positioned(
          key: const ValueKey('home-chibi-slot'),
          left: (constraints.maxWidth - width) / 2,
          top: center - height / 2,
          width: width,
          height: height,
          child: editing == null
              ? ChibiDisplay(name: name, loading: widget.loading, look: widget.look ?? ChibiLook.standard)
              // While the Wardrobe is open: the look being tried on.
              : ListenableBuilder(
                  listenable: editing,
                  builder: (context, _) => ChibiDisplay(name: name, look: editing.draft),
                ),
        ),
        Align(
          alignment: Alignment.bottomCenter,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 56),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (widget.loadError != null) _LoadError(message: widget.loadError!, onRetry: widget.onRetry),
                ListenableBuilder(
                  listenable: widget.overlay,
                  builder: (context, _) => _PetAction(name: name, overlay: widget.overlay),
                ),
              ],
            ),
          ),
        ),
      ],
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
          Text(
            message,
            key: const ValueKey('home-load-error'),
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 13.5, color: p.textSecondary),
          ),
          if (onRetry != null) TextButton(onPressed: onRetry, child: const Text('Try again')),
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
        _snack(
          context,
          '$name is on your screen. Double-tap $name to come back here, or tap once to show × and hide $name.',
        );
      case PetOverlayStatus.permissionRequired:
        await _explainPermission(context, name);
      case PetOverlayStatus.unsupported:
        await showDialog<void>(
          context: context,
          builder: (context) => AlertDialog(
            title: Text('Show $name on your screen'),
            content: Text('Bringing $name on top of other apps is available on Android only for now.'),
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
}

/// Floats above the main button, so it never covers "Hide".
void _snack(BuildContext context, String message) => ScaffoldMessenger.of(context)
  ..hideCurrentSnackBar()
  ..showSnackBar(
    SnackBar(
      content: Text(message),
      behavior: SnackBarBehavior.floating,
      margin: const EdgeInsets.fromLTRB(24, 0, 24, 56 + HomeMetrics.actionHeight + 16),
    ),
  );
