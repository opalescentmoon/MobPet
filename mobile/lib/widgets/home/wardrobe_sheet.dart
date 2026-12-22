import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../controllers/wardrobe_controller.dart';
import '../../models/chibi.dart';
import '../../models/wardrobe.dart';
import '../../theme/app_theme.dart';
import '../chibi/chibi_figure.dart';

/// Opens the Wardrobe over the landing page. True when a new look was saved.
///
/// [animation] runs the sheet's slide (the caller owns it), so the landing
/// page can move the companion up in step with it. The barrier is clear: the
/// companion above the sheet is the live preview.
Future<bool> showWardrobeSheet(
  BuildContext context, {
  required WardrobeController controller,
  required AnimationController animation,
}) async {
  final saved = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    // Dragging is handled by the sheet itself: the built-in drag closes
    // without asking, which would lose unsaved changes.
    enableDrag: false,
    showDragHandle: false,
    backgroundColor: Colors.transparent,
    elevation: 0,
    barrierColor: Colors.transparent,
    transitionAnimationController: animation,
    builder: (context) => WardrobeSheet(controller: controller, animation: animation),
  );
  return saved ?? false;
}

/// Asks before throwing away changes. True: discard.
Future<bool> confirmDiscardLook(BuildContext context) async =>
    await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        key: const ValueKey('wardrobe-discard-dialog'),
        title: const Text('Discard changes?'),
        content: const Text("The new look hasn't been saved. Close the wardrobe and keep the old look?"),
        actions: [
          TextButton(
            key: const ValueKey('wardrobe-keep-editing'),
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Keep editing'),
          ),
          TextButton(
            key: const ValueKey('wardrobe-discard'),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Discard'),
          ),
        ],
      ),
    ) ??
    false;

class WardrobeSheet extends StatefulWidget {
  const WardrobeSheet({super.key, required this.controller, required this.animation});

  final WardrobeController controller;
  final AnimationController animation;

  /// Half the screen.
  static double heightFor(Size screen) => screen.height * 0.5;

  /// The part of the character each category's pictures show (canvas pixels,
  /// see ChibiRig), measured from the artwork.
  static Rect viewOf(WardrobeCategory category) => switch (category) {
    WardrobeCategory.frontHair => const Rect.fromLTWH(135, 74, 240, 240),
    WardrobeCategory.backHair => const Rect.fromLTWH(114, 73, 290, 290),
    WardrobeCategory.eyes => const Rect.fromLTWH(157, 127, 160, 160),
    WardrobeCategory.mouth => const Rect.fromLTWH(190, 214, 80, 80),
    WardrobeCategory.top => const Rect.fromLTWH(191, 264, 120, 120),
    WardrobeCategory.bottom => const Rect.fromLTWH(194, 338, 112, 112),
    WardrobeCategory.accessory => const Rect.fromLTWH(161, 20, 180, 180),
  };

  @override
  State<WardrobeSheet> createState() => _WardrobeSheetState();
}

class _WardrobeSheetState extends State<WardrobeSheet> {
  WardrobeController get _c => widget.controller;

  /// Closes, asking first when there are unsaved changes.
  void _close() {
    if (!_c.hasChanges && !_c.saving) {
      Navigator.pop(context, false);
    } else {
      Navigator.maybePop(context); // PopScope below asks.
    }
  }

  Future<void> _onBlockedPop() async {
    if (_c.saving) return;
    if (await confirmDiscardLook(context) && mounted) {
      _c.discard();
      Navigator.pop(context, false);
    }
  }

  Future<void> _save() async {
    final changed = _c.hasChanges;
    if (await _c.save() && mounted) Navigator.pop(context, changed);
  }

  // Swipe down to close, following the finger.
  void _onDragUpdate(DragUpdateDetails d, double height) {
    widget.animation.value -= (d.primaryDelta ?? 0) / height;
  }

  void _onDragEnd(DragEndDetails d) {
    final flung = d.primaryVelocity != null && d.primaryVelocity! > 700;
    if (flung || widget.animation.value < 0.6) {
      if (_c.hasChanges || _c.saving) widget.animation.forward();
      _close();
    } else {
      widget.animation.forward();
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final mq = MediaQuery.of(context);
    final height = math.min(WardrobeSheet.heightFor(mq.size), mq.size.height - mq.padding.top);
    return ListenableBuilder(
      listenable: _c,
      builder: (context, _) => PopScope<bool>(
        canPop: !_c.hasChanges && !_c.saving,
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop) _onBlockedPop();
        },
        child: GestureDetector(
          onVerticalDragUpdate: (d) => _onDragUpdate(d, height),
          onVerticalDragEnd: _onDragEnd,
          child: Semantics(
            container: true,
            label: 'Wardrobe',
            explicitChildNodes: true,
            child: Container(
              key: const ValueKey('wardrobe-sheet'),
              height: height,
              decoration: BoxDecoration(
                color: p.wardrobeBackground,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
              ),
              clipBehavior: Clip.antiAlias,
              child: SafeArea(
                top: false,
                child: Column(
                  children: [
                    _Header(controller: _c, onSave: _save),
                    _ColorRow(controller: _c),
                    _CategoryBand(controller: _c),
                    Expanded(child: _OptionGrid(controller: _c)),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Drag handle, save errors, and the round Save button (upper right).
class _Header extends StatelessWidget {
  const _Header({required this.controller, required this.onSave});

  final WardrobeController controller;
  final VoidCallback onSave;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final error = controller.error;
    return SizedBox(
      height: 60,
      child: Stack(
        children: [
          Align(
            alignment: const Alignment(0, -0.75),
            child: Container(
              width: 36,
              height: 4,
              decoration: BoxDecoration(
                color: p.wardrobeAccent.withValues(alpha: 0.5),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
          ),
          if (error != null)
            Positioned(
              left: 18,
              right: 76,
              top: 14,
              bottom: 4,
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  error,
                  key: const ValueKey('wardrobe-error'),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 13, color: p.danger, fontWeight: FontWeight.w600),
                ),
              ),
            ),
          Positioned(
            right: 16,
            top: 10,
            child: _SaveButton(saving: controller.saving, onPressed: onSave),
          ),
        ],
      ),
    );
  }
}

class _SaveButton extends StatelessWidget {
  const _SaveButton({required this.saving, required this.onPressed});

  final bool saving;
  final VoidCallback onPressed;

  static const size = 46.0;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Tooltip(
      message: 'Save',
      child: Material(
        key: const ValueKey('wardrobe-save'),
        color: p.wardrobeSave,
        shape: const CircleBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: saving ? null : onPressed,
          child: SizedBox.square(
            dimension: size,
            child: Center(
              child: saving
                  ? SizedBox.square(
                      dimension: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.5,
                        color: p.wardrobeAccent,
                        semanticsLabel: 'Saving',
                      ),
                    )
                  : Icon(Icons.check_rounded, size: 28, color: p.wardrobeAccent, semanticLabel: 'Save'),
            ),
          ),
        ),
      ),
    );
  }
}

/// The colours of the current category's options; collapses when it has
/// none.
class _ColorRow extends StatelessWidget {
  const _ColorRow({required this.controller});

  final WardrobeController controller;

  static const swatch = 34.0;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final colors = controller.category.colors;
    return AnimatedSize(
      duration: const Duration(milliseconds: 180),
      alignment: Alignment.topCenter,
      child: colors.isEmpty
          ? const SizedBox(width: double.infinity)
          : SizedBox(
              key: const ValueKey('wardrobe-colors'),
              height: swatch + 18,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.fromLTRB(18, 2, 18, 12),
                itemCount: colors.length,
                separatorBuilder: (_, _) => const SizedBox(width: 12),
                itemBuilder: (context, i) {
                  final color = colors[i];
                  final selected = color.isIn(controller.draft);
                  final fill = Color(color.argb);
                  return Semantics(
                    button: true,
                    selected: selected,
                    label: color.label,
                    excludeSemantics: true,
                    child: Tooltip(
                      message: color.label,
                      child: GestureDetector(
                        key: ValueKey('wardrobe-color-${color.id}'),
                        onTap: () => controller.choose(color),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 150),
                          width: swatch,
                          height: swatch,
                          decoration: BoxDecoration(
                            color: fill,
                            borderRadius: BorderRadius.circular(6),
                            border: Border.all(
                              color: p.wardrobeAccent.withValues(alpha: selected ? 1 : 0.55),
                              width: selected ? 3 : 1.5,
                            ),
                          ),
                          child: selected
                              ? Icon(
                                  Icons.check_rounded,
                                  size: 18,
                                  color: fill.computeLuminance() > 0.45 ? const Color(0xFF4A3A40) : Colors.white,
                                )
                              : null,
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
    );
  }
}

/// The band of category buttons; scrolls sideways.
class _CategoryBand extends StatelessWidget {
  const _CategoryBand({required this.controller});

  final WardrobeController controller;

  static const height = 70.0;
  static const cellWidth = 78.0;
  static const tile = 50.0;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Container(
      color: p.wardrobeBand,
      height: height,
      child: ListView(
        key: const ValueKey('wardrobe-categories'),
        scrollDirection: Axis.horizontal,
        children: [
          for (final category in WardrobeCategory.values)
            _categoryCell(context, p, category, selected: category == controller.category),
        ],
      ),
    );
  }

  Widget _categoryCell(BuildContext context, MobPetPalette p, WardrobeCategory category, {required bool selected}) =>
      Semantics(
        button: true,
        selected: selected,
        label: category.label,
        excludeSemantics: true,
        child: Tooltip(
          message: category.label,
          child: GestureDetector(
            key: ValueKey('wardrobe-category-${category.name}'),
            onTap: () => controller.selectCategory(category),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 150),
              width: cellWidth,
              color: selected ? p.wardrobeSelected : Colors.transparent,
              alignment: Alignment.center,
              child: Container(
                width: tile,
                height: tile,
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(color: p.wardrobeTile, borderRadius: BorderRadius.circular(6)),
                child: _Thumbnail(look: controller.draft, category: category),
              ),
            ),
          ),
        ),
      );
}

/// The current category's options, as pictures of the companion wearing
/// each one.
class _OptionGrid extends StatelessWidget {
  const _OptionGrid({required this.controller});

  final WardrobeController controller;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final category = controller.category;
    final options = category.options;
    return LayoutBuilder(
      builder: (context, constraints) {
        // About 76 logical pixels per square, 3 to 6 columns.
        final columns = ((constraints.maxWidth - 32 + 14) / (76 + 14)).floor().clamp(3, 6);
        return GridView.builder(
          key: ValueKey('wardrobe-grid-${category.name}'),
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 20),
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: columns,
            mainAxisSpacing: 14,
            crossAxisSpacing: 14,
          ),
          itemCount: options.length,
          itemBuilder: (context, i) {
            final option = options[i];
            final selected = option.isIn(controller.draft);
            return Semantics(
              button: true,
              selected: selected,
              label: option.label,
              excludeSemantics: true,
              child: GestureDetector(
                key: ValueKey('wardrobe-option-${category.name}-${option.id}'),
                onTap: () => controller.choose(option),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 150),
                  padding: const EdgeInsets.all(5),
                  decoration: BoxDecoration(
                    color: p.wardrobeTile,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(color: selected ? p.wardrobeAccent : Colors.transparent, width: 3),
                  ),
                  child: option.id == 'remove'
                      ? _RemoveTile(color: p.wardrobeAccent)
                      : _Thumbnail(look: option.apply(controller.draft), category: category),
                ),
              ),
            );
          },
        );
      },
    );
  }
}

class _RemoveTile extends StatelessWidget {
  const _RemoveTile({required this.color});

  final Color color;

  @override
  Widget build(BuildContext context) => FittedBox(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(Icons.block_rounded, size: 30, color: color),
        const SizedBox(height: 2),
        Text(
          'Remove',
          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: color),
        ),
      ],
    ),
  );
}

/// The companion in [look], showing only [category]'s part of the canvas.
/// The same renderer as the landing page, standing still.
class _Thumbnail extends StatelessWidget {
  const _Thumbnail({required this.look, required this.category});

  final ChibiLook look;
  final WardrobeCategory category;

  @override
  Widget build(BuildContext context) =>
      ChibiFigure(look: look, motion: ChibiMotion.still, view: WardrobeSheet.viewOf(category));
}
