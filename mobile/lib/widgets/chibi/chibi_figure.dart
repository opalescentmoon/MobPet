import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';

import '../../models/chibi.dart';

enum ChibiMotion {
  /// Standing: breathing, blinking, the halo floating.
  idle,

  /// Walking (a waddle seen from the front).
  walk,

  /// Not moving at all.
  still,
}

/// The companion drawn from its layered artwork ([ChibiLook.layers]) and
/// animated with [ChibiPose]. Fills the space it gets, keeping its shape.
///
/// Stands still when the system asks for fewer animations.
class ChibiFigure extends StatefulWidget {
  const ChibiFigure({
    super.key,
    this.look = ChibiLook.standard,
    this.motion = ChibiMotion.idle,
    this.facingRight = false,
    this.view = fullView,
  });

  /// The whole character, with room for its movement.
  static const fullView = Rect.fromLTWH(ChibiRig.viewLeft, ChibiRig.viewTop, ChibiRig.viewWidth, ChibiRig.viewHeight);

  final ChibiLook look;
  final ChibiMotion motion;

  /// The artwork looks slightly to the viewer's left; this mirrors it.
  final bool facingRight;

  /// Which part of the 512×512 canvas to show, in canvas pixels. The
  /// Wardrobe's thumbnails show one part of the character this way (its
  /// hair, its top...), drawn by this same widget.
  final Rect view;

  /// An endless animation never lets `pumpAndSettle` finish, so widget tests
  /// turn this off (test/flutter_test_config.dart). Tests of the animation
  /// itself turn it back on.
  @visibleForTesting
  static bool animate = true;

  /// About 30 frames a second: smooth for this kind of movement, and half
  /// the work of 60.
  static const frameInterval = Duration(milliseconds: 33);

  /// Where a layer of [part] goes in [pose], in canvas pixels.
  @visibleForTesting
  static Matrix4 matrixFor(ChibiPart part, ChibiPose pose) {
    final m = Matrix4.identity();
    _rotateAbout(m, pose.sway, ChibiRig.feet.x, ChibiRig.feet.y);
    switch (part) {
      case ChibiPart.legLeft:
        _rotateAbout(m, pose.legLeft, ChibiRig.crotch.x, ChibiRig.crotch.y);
      case ChibiPart.legRight:
        _rotateAbout(m, pose.legRight, ChibiRig.crotch.x, ChibiRig.crotch.y);
      case ChibiPart.torso:
        m.translateByDouble(0, pose.bodyY, 0, 1);
      case ChibiPart.armLeft:
        m.translateByDouble(0, pose.bodyY, 0, 1);
        _rotateAbout(m, pose.armLeft, ChibiRig.shoulderLeft.x, ChibiRig.shoulderLeft.y);
      case ChibiPart.armRight:
        m.translateByDouble(0, pose.bodyY, 0, 1);
        _rotateAbout(m, pose.armRight, ChibiRig.shoulderRight.x, ChibiRig.shoulderRight.y);
      case ChibiPart.head:
        m.translateByDouble(0, pose.headY, 0, 1);
      case ChibiPart.eyes:
        m
          ..translateByDouble(0, pose.headY + ChibiRig.eyeLine, 0, 1)
          ..scaleByDouble(1, pose.eyeOpen, 1, 1)
          ..translateByDouble(0, -ChibiRig.eyeLine, 0, 1);
      case ChibiPart.halo:
        m.translateByDouble(0, pose.headY + pose.haloY, 0, 1);
    }
    return m;
  }

  static void _rotateAbout(Matrix4 m, double angle, double x, double y) {
    if (angle == 0) return;
    m
      ..translateByDouble(x, y, 0, 1)
      ..rotateZ(angle)
      ..translateByDouble(-x, -y, 0, 1);
  }

  @override
  State<ChibiFigure> createState() => _ChibiFigureState();
}

class _ChibiFigureState extends State<ChibiFigure> with SingleTickerProviderStateMixin {
  late final Ticker _ticker = createTicker(_onTick);

  /// Animation time before the ticker's current run (it counts from zero
  /// on every start), so the movement continues where it paused.
  Duration _before = Duration.zero;
  Duration _run = Duration.zero;

  /// The time of the frame on screen.
  Duration _shown = Duration.zero;

  bool get _wantsToMove =>
      widget.motion != ChibiMotion.still &&
      ChibiFigure.animate &&
      !(MediaQuery.maybeDisableAnimationsOf(context) ?? false);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncTicker();
  }

  @override
  void didUpdateWidget(ChibiFigure oldWidget) {
    super.didUpdateWidget(oldWidget);
    _syncTicker();
  }

  void _syncTicker() {
    if (_wantsToMove && !_ticker.isActive) {
      _ticker.start();
    } else if (!_wantsToMove && _ticker.isActive) {
      _ticker.stop();
      _before += _run;
      _run = Duration.zero;
    }
  }

  void _onTick(Duration elapsed) {
    _run = elapsed;
    final now = _before + elapsed;
    if (now - _shown < ChibiFigure.frameInterval) return;
    setState(() => _shown = now);
  }

  @override
  void dispose() {
    _ticker.dispose();
    super.dispose();
  }

  /// Inside the layer's transform, so the band moves with the limb.
  static Widget _clipped(ChibiLayer layer, Widget image) {
    if (layer.clipTop == null && layer.clipBottom == null) return image;
    return ClipRect(clipper: _Band(layer.clipTop, layer.clipBottom), child: image);
  }

  ChibiPose get _pose {
    if (!_wantsToMove) return ChibiPose.still;
    final t = _shown.inMicroseconds / Duration.microsecondsPerSecond;
    return switch (widget.motion) {
      ChibiMotion.idle => ChibiPose.idle(t),
      ChibiMotion.walk => ChibiPose.walk(t),
      ChibiMotion.still => ChibiPose.still,
    };
  }

  @override
  Widget build(BuildContext context) {
    final pose = _pose;
    final view = widget.view;
    return FittedBox(
      child: SizedBox(
        width: view.width,
        height: view.height,
        child: ClipRect(
          child: Transform.flip(
            flipX: widget.facingRight,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                for (final layer in widget.look.layers)
                  Positioned(
                    left: -view.left,
                    top: -view.top,
                    width: ChibiRig.canvas,
                    height: ChibiRig.canvas,
                    child: Transform(
                      transform: ChibiFigure.matrixFor(layer.part, pose),
                      child: _clipped(
                        layer,
                        Image.asset(
                          layer.asset,
                          key: ValueKey(layer.asset),
                          gaplessPlayback: true,
                          filterQuality: FilterQuality.medium,
                          excludeFromSemantics: true,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// The rows between [top] and [bottom] (canvas pixels) of a layer.
class _Band extends CustomClipper<Rect> {
  const _Band(this.top, this.bottom);

  final double? top;
  final double? bottom;

  @override
  Rect getClip(Size size) {
    final scale = size.height / ChibiRig.canvas;
    return Rect.fromLTRB(0, (top ?? 0) * scale, size.width, (bottom ?? ChibiRig.canvas) * scale);
  }

  @override
  bool shouldReclip(_Band oldClipper) => oldClipper.top != top || oldClipper.bottom != bottom;
}
