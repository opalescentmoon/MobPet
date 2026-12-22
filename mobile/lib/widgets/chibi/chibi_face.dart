import 'package:flutter/material.dart';

import '../../models/chibi.dart';
import 'chibi_figure.dart';

/// The companion's face from its saved look: the default profile picture
/// wherever no picture was uploaded (landing page, Bot Profile, chat header).
///
/// Drawn on the device by the same renderer as the landing page, so it is
/// always the current look and nothing is stored or uploaded. An uploaded
/// picture is drawn over it and never replaced by it.
class ChibiFace extends StatelessWidget {
  const ChibiFace({super.key, required this.look, required this.background});

  final ChibiLook look;
  final Color background;

  /// Head and hair, centred on the face (canvas pixels, see ChibiRig).
  static const view = Rect.fromLTWH(128, 80, 240, 240);

  @override
  Widget build(BuildContext context) => ClipOval(
    child: ColoredBox(
      color: background,
      child: SizedBox.expand(
        child: ChibiFigure(key: const ValueKey('chibi-face'), look: look, motion: ChibiMotion.still, view: view),
      ),
    ),
  );
}
