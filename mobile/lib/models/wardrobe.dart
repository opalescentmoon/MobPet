import 'chibi.dart';

/// One choice in the Wardrobe grid or colour row: how it changes a look, and
/// whether a look has it.
class WardrobeOption {
  const WardrobeOption({required this.id, required this.label, required this.apply, required this.isIn});

  /// Stable within its category; used for widget keys.
  final String id;

  /// What a screen reader says.
  final String label;
  final ChibiLook Function(ChibiLook look) apply;
  final bool Function(ChibiLook look) isIn;
}

/// A colour of the options in a category (hair, iris).
class WardrobeColor extends WardrobeOption {
  const WardrobeColor({
    required super.id,
    required super.label,
    required super.apply,
    required super.isIn,
    required this.argb,
  });

  final int argb;
}

/// The Wardrobe's tabs. Every option is one the artwork has; multi-part
/// choices are one option (a top is its body and both sleeves, a bottom both
/// legs), so they can't mismatch. Front and back hair are separate choices in
/// one shared colour.
///
/// No Brows tab: there is one brow in the artwork, so nothing to choose.
/// Adding brows (or any category) means a [ChibiLook] field, its files in
/// [ChibiLook.layers], a tab here, and the backend catalog
/// (`backend/src/config/wardrobe-catalog.ts`).
enum WardrobeCategory {
  frontHair('Front hair'),
  backHair('Back hair'),
  eyes('Eyes'),
  mouth('Mouth'),
  top('Tops'),
  bottom('Bottoms'),
  accessory('Accessories');

  const WardrobeCategory(this.label);

  final String label;

  List<WardrobeOption> get options => switch (this) {
    frontHair => [
      for (var n = 1; n <= ChibiLook.hairStyles; n++)
        WardrobeOption(
          id: '$n',
          label: 'Front hair $n',
          apply: (l) => l.copyWith(frontHair: n),
          isIn: (l) => l.frontHair == n,
        ),
    ],
    backHair => [
      for (var n = 1; n <= ChibiLook.hairStyles; n++)
        WardrobeOption(
          id: '$n',
          label: 'Back hair $n',
          apply: (l) => l.copyWith(backHair: n),
          isIn: (l) => l.backHair == n,
        ),
    ],
    eyes => [
      for (var n = 1; n <= ChibiLook.eyeShapes; n++)
        WardrobeOption(
          id: '$n',
          label: 'Eyes $n',
          apply: (l) => l.copyWith(eyes: n),
          isIn: (l) => l.eyes == n,
        ),
    ],
    mouth => [
      for (var n = 1; n <= ChibiLook.mouths; n++)
        WardrobeOption(
          id: '$n',
          label: 'Mouth $n',
          apply: (l) => l.copyWith(mouth: n),
          isIn: (l) => l.mouth == n,
        ),
    ],
    top => [
      for (var n = 1; n <= ChibiLook.tops; n++)
        WardrobeOption(
          id: '$n',
          label: 'Top $n',
          apply: (l) => l.copyWith(top: n),
          isIn: (l) => l.top == n,
        ),
    ],
    bottom => [
      for (var n = 1; n <= ChibiLook.bottoms; n++)
        WardrobeOption(
          id: '$n',
          label: 'Bottom $n',
          apply: (l) => l.copyWith(bottom: n),
          isIn: (l) => l.bottom == n,
        ),
    ],
    accessory => [
      // Always first: take the accessory off.
      WardrobeOption(
        id: 'remove',
        label: 'Remove accessory',
        apply: (l) => l.copyWith(accessory: 0),
        isIn: (l) => l.accessory == 0,
      ),
      for (var n = 1; n <= ChibiLook.accessories; n++)
        WardrobeOption(
          id: '$n',
          label: 'Halo',
          apply: (l) => l.copyWith(accessory: n),
          isIn: (l) => l.accessory == n,
        ),
    ],
  };

  /// Empty when the category's artwork comes in one colour.
  List<WardrobeColor> get colors => switch (this) {
    // One colour for both layers: picking it on either tab colours all the hair.
    frontHair || backHair => [
      for (final c in HairColor.values)
        WardrobeColor(
          id: c.apiValue,
          label: '${c.label} hair',
          argb: c.swatch,
          apply: (l) => l.copyWith(hairColor: c),
          isIn: (l) => l.hairColor == c,
        ),
    ],
    eyes => [
      for (final c in IrisColor.values)
        WardrobeColor(
          id: c.apiValue,
          label: '${c.label} eyes',
          argb: c.swatch,
          apply: (l) => l.copyWith(iris: c),
          isIn: (l) => l.iris == c,
        ),
    ],
    mouth || top || bottom || accessory => const [],
  };
}
