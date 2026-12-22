import 'dart:math' as math;

import 'package:flutter/foundation.dart';

/// The chibi companion's artwork: which layers make it up, and how it moves.
///
/// Every PNG under `assets/characters/` is a 512×512 layer on the same canvas,
/// so stacking them in order draws the whole character. Coordinates below are
/// in those canvas pixels.
///
/// The Android overlay draws the same character natively
/// (`android/.../overlay/ChibiSprite.kt`). It receives the layers from
/// [ChibiLook.layers], and repeats [ChibiRig] and [ChibiPose]: keep the two in step.

/// How a layer moves. Layers sharing a part move together.
enum ChibiPart {
  /// Hair, head, brows, mouth: bob with breathing and steps.
  head,

  /// Eye shape and iris: like [head], and they blink.
  eyes,

  /// Body and top.
  torso,

  /// The front arm (`L_arm`, on the viewer's right), with its sleeve.
  armLeft,

  /// The back arm (`R_Arm`, behind the body), with its sleeve.
  armRight,

  /// The front leg (`L_leg`), with its trouser leg.
  legLeft,

  /// The back leg (`R_leg`), with its trouser leg.
  legRight,

  /// The halo floats above the head.
  halo,
}

@immutable
class ChibiLayer {
  const ChibiLayer(this.asset, this.part, {this.clipTop, this.clipBottom});

  final String asset;
  final ChibiPart part;

  /// Only the band between these canvas rows is drawn (null: no limit).
  /// Hides skin that clothes cover at rest, so it can't show when the limbs
  /// move apart: the body below the shirt, the legs above the trouser hem.
  final double? clipTop;
  final double? clipBottom;

  Map<String, Object> toJson() => {
        'asset': asset,
        'part': part.name,
        'clipTop': ?clipTop,
        'clipBottom': ?clipBottom,
      };

  @override
  bool operator ==(Object other) =>
      other is ChibiLayer &&
      other.asset == asset &&
      other.part == part &&
      other.clipTop == clipTop &&
      other.clipBottom == clipBottom;
  @override
  int get hashCode => Object.hash(asset, part, clipTop, clipBottom);
  @override
  String toString() => 'ChibiLayer($asset, ${part.name})';
}

enum HairColor {
  /// The default, dark grey.
  natural('', 'grey', 'Grey', 0xFF666168),
  brown('_brown', 'brown', 'Brown', 0xFF7F6665),
  red('_red', 'red', 'Red', 0xFFA36467),
  yellow('_yellow', 'yellow', 'Yellow', 0xFFE8DCCE);

  const HairColor(this.suffix, this.apiValue, this.label, this.swatch);

  /// Added to the file name of both hair layers.
  final String suffix;

  /// Stored by the backend (`hairColor`).
  final String apiValue;
  final String label;

  /// The colour as it looks in the artwork (ARGB), for the colour buttons.
  final int swatch;

  static HairColor? fromApi(Object? value) => values.where((c) => c.apiValue == value).firstOrNull;
}

enum IrisColor {
  /// The default, blue.
  blue('', 'blue', 'Blue', 0xFFA5C4F2),
  green('_green', 'green', 'Green', 0xFF9DD6B1),
  yellow('_yellow', 'yellow', 'Yellow', 0xFFD6986C);

  const IrisColor(this.suffix, this.apiValue, this.label, this.swatch);

  final String suffix;
  final String apiValue;
  final String label;
  final int swatch;

  static IrisColor? fromApi(Object? value) => values.where((c) => c.apiValue == value).firstOrNull;
}

/// What the companion wears and looks like, as chosen in the Wardrobe. Every
/// choice starts at the default colour and the first option.
///
/// The backend stores it as stable ids ([toJson]), never file paths: the
/// artwork ships with the app.
@immutable
class ChibiLook {
  const ChibiLook({
    this.frontHair = 1,
    this.backHair = 1,
    this.hairColor = HairColor.natural,
    this.eyes = 1,
    this.iris = IrisColor.blue,
    this.mouth = 1,
    this.top = 1,
    this.bottom = 1,
    this.accessory = 1,
  }) : assert(frontHair >= 1 && frontHair <= hairStyles),
       assert(backHair >= 1 && backHair <= hairStyles),
       assert(eyes >= 1 && eyes <= eyeShapes),
       assert(mouth >= 1 && mouth <= mouths),
       assert(top >= 1 && top <= tops),
       assert(bottom >= 1 && bottom <= bottoms),
       assert(accessory >= 0 && accessory <= accessories);

  /// Default colours, first option of everything.
  static const standard = ChibiLook();

  /// Front and back hair each come in this many styles, freely combined.
  static const hairStyles = 4;
  static const eyeShapes = 2;
  static const mouths = 2;
  static const tops = 2;
  static const bottoms = 2;
  static const accessories = 1;

  /// The fringe and sides, drawn in front of the face.
  final int frontHair;

  /// The hair behind the head.
  final int backHair;

  /// Colours both hair layers.
  final HairColor hairColor;
  final int eyes;
  final IrisColor iris;
  final int mouth;
  final int top;
  final int bottom;

  /// 0 for none.
  final int accessory;

  /// The same look with some choices changed. [accessory] 0 removes it.
  ChibiLook copyWith({
    int? frontHair,
    int? backHair,
    HairColor? hairColor,
    int? eyes,
    IrisColor? iris,
    int? mouth,
    int? top,
    int? bottom,
    int? accessory,
  }) => ChibiLook(
    frontHair: frontHair ?? this.frontHair,
    backHair: backHair ?? this.backHair,
    hairColor: hairColor ?? this.hairColor,
    eyes: eyes ?? this.eyes,
    iris: iris ?? this.iris,
    mouth: mouth ?? this.mouth,
    top: top ?? this.top,
    bottom: bottom ?? this.bottom,
    accessory: accessory ?? this.accessory,
  );

  /// The only accessory so far.
  static const halo = 'halo';

  /// As the backend stores it (`/api/me/character/appearance`).
  Map<String, Object?> toJson() => {
    'frontHair': 'front_hair_$frontHair',
    'backHair': 'back_hair_$backHair',
    'hairColor': hairColor.apiValue,
    'eyes': 'eyes_$eyes',
    'iris': iris.apiValue,
    'mouth': 'mouth_$mouth',
    'top': 'top_${top.toString().padLeft(2, '0')}',
    'bottom': 'bottom_${bottom.toString().padLeft(2, '0')}',
    'accessory': accessory == 1 ? halo : null,
  };

  /// Reads [toJson]. A value this app version doesn't have (added in a later
  /// release) falls back to the default for that choice.
  factory ChibiLook.fromJson(Map<String, dynamic> json) {
    int option(String key, String prefix, int count, int fallback) {
      final value = json[key];
      if (value is! String || !value.startsWith(prefix)) return fallback;
      final n = int.tryParse(value.substring(prefix.length));
      return n != null && n >= 1 && n <= count ? n : fallback;
    }

    const d = standard;
    return ChibiLook(
      frontHair: option('frontHair', 'front_hair_', hairStyles, d.frontHair),
      backHair: option('backHair', 'back_hair_', hairStyles, d.backHair),
      hairColor: HairColor.fromApi(json['hairColor']) ?? d.hairColor,
      eyes: option('eyes', 'eyes_', eyeShapes, d.eyes),
      iris: IrisColor.fromApi(json['iris']) ?? d.iris,
      mouth: option('mouth', 'mouth_', mouths, d.mouth),
      top: option('top', 'top_', tops, d.top),
      bottom: option('bottom', 'bottom_', bottoms, d.bottom),
      accessory: json['accessory'] == halo ? 1 : 0,
    );
  }

  /// The lowest row of each top: the body's skin is drawn just past it.
  static const _shirtHem = {1: 352.0, 2: 372.0};

  /// Where each bottom's trouser legs end and the ankles show. Missing: the
  /// bottom covers the legs completely, so bare legs are not drawn.
  static const _trouserHem = {1: 419.0};

  static const _root = 'assets/characters';
  static const _p = 'asset_sprite_layer_';

  /// "", "2", "3"... as the artwork names its options.
  static String _n(int option) => option == 1 ? '' : '$option';

  /// Back to front. The back limbs (`R_`) sit behind the body, the front
  /// limbs (`L_`) in front of it; each limb is followed by its clothing.
  List<ChibiLayer> get layers {
    final color = hairColor.suffix;
    // Second and later outfits are named "2_body_outfit", ...
    final topDir = '$_root/outfit/tops/top_${top.toString().padLeft(2, '0')}/$_p${top == 1 ? '' : '${top}_'}';
    final bottomDir =
        '$_root/outfit/bottoms/bottom_${bottom.toString().padLeft(2, '0')}/$_p${bottom == 1 ? '' : '${bottom}_'}';
    const base = '$_root/body/base/$_p';
    final ankles = _trouserHem[bottom];
    return [
      ChibiLayer('$_root/body/hair/back/${_p}back_hair${_n(backHair)}$color.png', ChibiPart.head),
      const ChibiLayer('${base}R_Arm.png', ChibiPart.armRight),
      ChibiLayer('${topDir}R_arm_outfit.png', ChibiPart.armRight),
      ChibiLayer('${base}BODY.png', ChibiPart.torso, clipBottom: _shirtHem[top]! + 3),
      // Legs between the body and the shirt: the shirt covers the waist.
      if (ankles != null) ChibiLayer('${base}R_leg.png', ChibiPart.legRight, clipTop: ankles),
      ChibiLayer('${bottomDir}R_leg_outfit.png', ChibiPart.legRight),
      if (ankles != null) ChibiLayer('${base}L_leg.png', ChibiPart.legLeft, clipTop: ankles),
      ChibiLayer('${bottomDir}L_outfit_leg.png', ChibiPart.legLeft),
      ChibiLayer('${topDir}body_outfit.png', ChibiPart.torso),
      const ChibiLayer('${base}L_arm.png', ChibiPart.armLeft),
      ChibiLayer('${topDir}L_outfit_arm.png', ChibiPart.armLeft),
      const ChibiLayer('${base}head.png', ChibiPart.head),
      ChibiLayer('$_root/body/eyes/iris/${_p}iris${iris.suffix}.png', ChibiPart.eyes),
      ChibiLayer('$_root/body/eyes/${_p}eye$eyes.png', ChibiPart.eyes),
      const ChibiLayer('$_root/body/eyes/${_p}brow.png', ChibiPart.head),
      ChibiLayer('$_root/body/mouth/${_p}mouth${_n(mouth)}.png', ChibiPart.head),
      ChibiLayer('$_root/body/hair/front/${_p}front_hair${_n(frontHair)}$color.png', ChibiPart.head),
      if (accessory == 1) const ChibiLayer('$_root/accessory/${_p}accessory.png', ChibiPart.halo),
    ];
  }

  @override
  bool operator ==(Object other) =>
      other is ChibiLook &&
      other.frontHair == frontHair &&
      other.backHair == backHair &&
      other.hairColor == hairColor &&
      other.eyes == eyes &&
      other.iris == iris &&
      other.mouth == mouth &&
      other.top == top &&
      other.bottom == bottom &&
      other.accessory == accessory;

  @override
  int get hashCode => Object.hash(frontHair, backHair, hairColor, eyes, iris, mouth, top, bottom, accessory);

  @override
  String toString() => 'ChibiLook(${toJson()})';
}

/// Fixed points of the artwork, in canvas pixels.
abstract final class ChibiRig {
  static const canvas = 512.0;

  /// The part of the canvas the character occupies (halo to shoes, with
  /// room for movement): what gets shown.
  /// Wide enough for the widest hairstyle (4: x 128 to 390) as it sways.
  static const viewLeft = 110.0;
  static const viewTop = 45.0;
  static const viewWidth = 296.0;
  static const viewHeight = 410.0;

  /// Arms turn at the shoulders.
  static const shoulderLeft = (x: 266.0, y: 292.0);
  static const shoulderRight = (x: 238.0, y: 292.0);

  /// Both legs swing from the crotch, so the waist stays joined.
  static const crotch = (x: 251.0, y: 348.0);

  /// Blinks squash the eyes towards this line.
  static const eyeLine = 216.0;

  /// The body sways around a point between the feet.
  static const feet = (x: 252.0, y: 445.0);
}

/// One moment of movement. Angles in radians, clockwise on screen;
/// distances in canvas pixels, positive downwards.
///
/// The artwork faces left, so clockwise swings a leg or arm forward.
@immutable
class ChibiPose {
  const ChibiPose({
    this.legLeft = 0,
    this.legRight = 0,
    this.armLeft = 0,
    this.armRight = 0,
    this.bodyY = 0,
    this.headY = 0,
    this.haloY = 0,
    this.sway = 0,
    this.eyeOpen = 1,
  });

  /// Standing still (also while being dragged).
  static const still = ChibiPose();

  /// Seconds per breath, per sway, per halo float, between blinks, per
  /// stride (two steps).
  static const breathPeriod = 3.2;
  static const swayPeriod = 4.4;
  static const haloPeriod = 2.6;
  static const blinkPeriod = 4.2;
  static const blinkLength = 0.18;
  static const stridePeriod = 1.2;

  /// How far the legs swing each way. With [stridePeriod] this sets the
  /// walking speed: each step covers about 2 × leg length × sin(this).
  static const legSwing = 0.22;

  /// Standing: breathes, sways from the feet, arms follow, the halo floats,
  /// blinks.
  factory ChibiPose.idle(double t) {
    final breath = math.sin(2 * math.pi * t / breathPeriod);
    return ChibiPose(
      bodyY: breath * 1.4,
      headY: breath * 2.6,
      // Outwards on the in-breath (the front arm turns anticlockwise to go out).
      armLeft: -0.06 * breath,
      armRight: 0.06 * breath,
      haloY: math.sin(2 * math.pi * t / haloPeriod) * 4,
      sway: math.sin(2 * math.pi * t / swayPeriod) * 0.035,
      eyeOpen: _blink(t),
    );
  }

  /// Walking: the front leg steps forward first (crossing in front), then the
  /// back leg; each arm swings opposite its leg. The body rises as the legs
  /// pass each other.
  factory ChibiPose.walk(double t) {
    final s = math.sin(2 * math.pi * t / stridePeriod);
    final rise = -(1 - s * s) * 2.5;
    return ChibiPose(
      legLeft: legSwing * s,
      legRight: -legSwing * s,
      armLeft: -0.2 * s,
      armRight: 0.2 * s,
      bodyY: rise,
      headY: rise,
      haloY: math.sin(2 * math.pi * t / haloPeriod) * 2,
    );
  }

  final double legLeft;
  final double legRight;
  final double armLeft;
  final double armRight;
  final double bodyY;
  final double headY;

  /// On top of [headY].
  final double haloY;

  /// The whole body leans from the feet.
  final double sway;

  /// 1 open, close to 0 mid-blink.
  final double eyeOpen;

  /// A quick close and open at the end of every [blinkPeriod].
  static double _blink(double t) {
    final into = t % blinkPeriod - (blinkPeriod - blinkLength);
    if (into <= 0) return 1;
    return math.max(0.1, 1 - math.sin(math.pi * into / blinkLength));
  }
}
