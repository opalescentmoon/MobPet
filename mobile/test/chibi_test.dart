import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/controllers/pet_overlay_controller.dart';
import 'package:mobile/models/chibi.dart';
import 'package:mobile/widgets/chibi/chibi_figure.dart';

import 'support/overlay_fakes.dart';

void main() {
  group('ChibiLook: which artwork makes up the companion', () {
    test('the standard look: default colours and the first option of everything', () {
      final names = ChibiLook.standard.layers.map((l) => l.asset.split('/').last).toList();
      expect(names, [
        'asset_sprite_layer_back_hair.png',
        // Arms: R_arm -> R_arm_outfit -> body -> body_outfit -> L_arm -> L_outfit_arm;
        // legs: R_leg -> R_leg_outfit -> L_leg -> L_outfit_leg, under the shirt.
        'asset_sprite_layer_R_Arm.png',
        'asset_sprite_layer_R_arm_outfit.png',
        'asset_sprite_layer_BODY.png',
        'asset_sprite_layer_R_leg.png',
        'asset_sprite_layer_R_leg_outfit.png',
        'asset_sprite_layer_L_leg.png',
        'asset_sprite_layer_L_outfit_leg.png',
        'asset_sprite_layer_body_outfit.png',
        'asset_sprite_layer_L_arm.png',
        'asset_sprite_layer_L_outfit_arm.png',
        'asset_sprite_layer_head.png',
        'asset_sprite_layer_iris.png',
        'asset_sprite_layer_eye1.png',
        'asset_sprite_layer_brow.png',
        'asset_sprite_layer_mouth.png',
        'asset_sprite_layer_front_hair.png',
        'asset_sprite_layer_accessory.png',
      ]);
      final paths = ChibiLook.standard.layers.map((l) => l.asset).join(' ');
      expect(paths, contains('/top_01/'));
      expect(paths, contains('/bottom_01/'));
    });

    test('back to front: back limbs behind the body, trousers over the body, shirt over the trousers', () {
      final layers = ChibiLook.standard.layers;
      int at(String name) => layers.indexWhere((l) => l.asset.endsWith('$name.png'));
      expect(at('asset_sprite_layer_back_hair'), 0);
      expect(at('asset_sprite_layer_R_arm_outfit'), lessThan(at('asset_sprite_layer_BODY')));
      expect(at('asset_sprite_layer_BODY'), lessThan(at('asset_sprite_layer_R_leg_outfit')),
          reason: 'otherwise the skin covers the waist of the trousers');
      expect(at('asset_sprite_layer_L_outfit_leg'), lessThan(at('asset_sprite_layer_body_outfit')));
      expect(at('asset_sprite_layer_body_outfit'), lessThan(at('asset_sprite_layer_L_arm')));
      expect(at('asset_sprite_layer_head'), lessThan(at('asset_sprite_layer_eye1')));
      expect(at('asset_sprite_layer_front_hair'), greaterThan(at('asset_sprite_layer_eye1')));
      expect(layers.last.part, ChibiPart.halo);
    });

    test('every combination of options points at artwork that exists', () {
      final looks = [
        for (var hair = 1; hair <= ChibiLook.hairStyles; hair++)
          for (final color in HairColor.values)
            for (var eyes = 1; eyes <= ChibiLook.eyeShapes; eyes++)
              for (final iris in IrisColor.values)
                for (var outfit = 1; outfit <= ChibiLook.tops; outfit++)
                  ChibiLook(
                    hairStyle: hair,
                    hairColor: color,
                    eyes: eyes,
                    iris: iris,
                    mouth: outfit,
                    top: outfit,
                    bottom: outfit,
                    accessory: outfit - 1,
                  ),
      ];
      final missing = {
        for (final look in looks)
          for (final layer in look.layers)
            if (!File(layer.asset).existsSync()) layer.asset,
      };
      expect(missing, isEmpty);
      expect(const ChibiLook(accessory: 0).layers.any((l) => l.part == ChibiPart.halo), isFalse);
    });

    test('limbs move with their clothes', () {
      for (final layer in ChibiLook.standard.layers) {
        final file = layer.asset.split('/').last;
        if (file.contains('L_arm') || file.contains('L_outfit_arm')) expect(layer.part, ChibiPart.armLeft, reason: file);
        if (file.contains('R_Arm') || file.contains('R_arm')) expect(layer.part, ChibiPart.armRight, reason: file);
        if (file.contains('L_leg') || file.contains('L_outfit_leg')) expect(layer.part, ChibiPart.legLeft, reason: file);
        if (file.contains('R_leg')) expect(layer.part, ChibiPart.legRight, reason: file);
      }
    });

    test('skin that clothes cover is cut off, so it never shows when the legs split', () {
      ChibiLayer named(ChibiLook look, String name) => look.layers.singleWhere((l) => l.asset.endsWith('$name.png'));
      // The body stops just below the shirt hem.
      expect(named(ChibiLook.standard, 'asset_sprite_layer_BODY').clipBottom, 355);
      expect(named(const ChibiLook(top: 2), 'asset_sprite_layer_BODY').clipBottom, 375);
      // Bare legs only show below the trouser hem (the ankles)...
      expect(named(ChibiLook.standard, 'asset_sprite_layer_R_leg').clipTop, 419);
      expect(named(ChibiLook.standard, 'asset_sprite_layer_L_leg').clipTop, 419);
      // ...and not at all under full-length trousers.
      expect(const ChibiLook(bottom: 2).layers.where((l) => l.asset.contains('/base/') && l.asset.contains('_leg')),
          isEmpty);
    });

    test('sent to the overlay as {asset, part, clips}', () {
      expect(ChibiLook.standard.layers.first.toJson(), {
        'asset': 'assets/characters/body/hair/back/asset_sprite_layer_back_hair.png',
        'part': 'head',
      });
      final body = ChibiLook.standard.layers.singleWhere((l) => l.asset.endsWith('BODY.png'));
      expect(body.toJson()['clipBottom'], 355);
    });
  });

  group('ChibiPose', () {
    test('still is the artwork as drawn', () {
      for (final part in ChibiPart.values) {
        expect(ChibiFigure.matrixFor(part, ChibiPose.still), Matrix4.identity(), reason: part.name);
      }
    });

    test('idle: breathes, eyes open most of the time and blink at the end of each cycle', () {
      final quarter = ChibiPose.idle(ChibiPose.breathPeriod / 4);
      expect(quarter.headY, greaterThan(quarter.bodyY), reason: 'the head moves a little more than the body');
      expect(quarter.legLeft + quarter.legRight, 0, reason: 'feet stay on the ground');
      final leaning = ChibiPose.idle(ChibiPose.swayPeriod / 4);
      expect(leaning.sway.abs(), greaterThan(0.03), reason: 'sways enough to see');
      expect(ChibiPose.idle(1).eyeOpen, 1);
      final midBlink = ChibiPose.blinkPeriod - ChibiPose.blinkLength / 2;
      expect(ChibiPose.idle(midBlink).eyeOpen, lessThan(0.2));
      expect(ChibiPose.idle(ChibiPose.blinkPeriod + 1).eyeOpen, 1);
    });

    test('walk: the front leg steps forward first, then the back leg; arms opposite', () {
      // The artwork faces left: forward is clockwise (positive).
      final first = ChibiPose.walk(ChibiPose.stridePeriod / 4);
      expect(first.legLeft, closeTo(ChibiPose.legSwing, 1e-9), reason: 'front leg forward, crossing in front');
      expect(first.legRight, closeTo(-ChibiPose.legSwing, 1e-9));
      expect(first.armLeft, lessThan(0), reason: 'its arm swings back');
      expect(first.armRight, greaterThan(0));
      final second = ChibiPose.walk(ChibiPose.stridePeriod * 3 / 4);
      expect(second.legRight, closeTo(ChibiPose.legSwing, 1e-9), reason: 'then the back leg');
      expect(second.legLeft, closeTo(-ChibiPose.legSwing, 1e-9));
      final passing = ChibiPose.walk(0);
      expect(passing.bodyY, lessThan(first.bodyY), reason: 'rises as the legs pass each other');
    });

    test('legs swing from the crotch, so the waist stays joined', () {
      final leg = ChibiFigure.matrixFor(ChibiPart.legRight, const ChibiPose(legRight: 0.22));
      final crotch = MatrixUtils.transformPoint(leg, Offset(ChibiRig.crotch.x, ChibiRig.crotch.y));
      expect(crotch.dx, closeTo(ChibiRig.crotch.x, 0.001));
      expect(crotch.dy, closeTo(ChibiRig.crotch.y, 0.001));
      final foot = MatrixUtils.transformPoint(leg, Offset(ChibiRig.crotch.x, ChibiRig.crotch.y + 90));
      expect(foot.dx, lessThan(ChibiRig.crotch.x - 15), reason: 'forward is to the left');
    });

    test('arms turn at the shoulder, eyes close towards the eye line', () {
      const pose = ChibiPose(armRight: 0.3);
      final arm = ChibiFigure.matrixFor(ChibiPart.armRight, pose);
      final shoulder = MatrixUtils.transformPoint(arm, Offset(ChibiRig.shoulderRight.x, ChibiRig.shoulderRight.y));
      expect(shoulder.dx, closeTo(ChibiRig.shoulderRight.x, 0.001));
      expect(shoulder.dy, closeTo(ChibiRig.shoulderRight.y, 0.001));
      final hand = MatrixUtils.transformPoint(arm, Offset(ChibiRig.shoulderRight.x - 30, ChibiRig.shoulderRight.y + 60));
      expect(hand.dx, lessThan(ChibiRig.shoulderRight.x - 30), reason: 'the hand moves outwards');

      const blink = ChibiPose(eyeOpen: 0.1);
      final eyes = ChibiFigure.matrixFor(ChibiPart.eyes, blink);
      expect(MatrixUtils.transformPoint(eyes, const Offset(0, ChibiRig.eyeLine)).dy, closeTo(ChibiRig.eyeLine, 0.001));
      expect(MatrixUtils.transformPoint(eyes, const Offset(0, ChibiRig.eyeLine + 20)).dy,
          closeTo(ChibiRig.eyeLine + 2, 0.001));
    });
  });

  group('ChibiFigure', () {
    tearDown(() => ChibiFigure.animate = false);

    Future<void> pumpFigure(WidgetTester tester, Widget figure, {bool reduceMotion = false}) =>
        tester.pumpWidget(MaterialApp(
          home: MediaQuery(
            data: MediaQueryData(size: const Size(400, 800), disableAnimations: reduceMotion),
            child: Center(child: SizedBox(width: 210, height: 336, child: figure)),
          ),
        ));

    List<Matrix4> transforms(WidgetTester tester) => tester
        .widgetList<Transform>(find.descendant(of: find.byType(ChibiFigure), matching: find.byType(Transform)))
        .where((t) => t.child is Image)
        .map((t) => t.transform.clone())
        .toList();

    testWidgets('draws every layer of the look, filling its space', (tester) async {
      await pumpFigure(tester, const ChibiFigure());
      final images = tester.widgetList<Image>(find.byType(Image)).toList();
      expect(images.length, ChibiLook.standard.layers.length);
      expect(images.map((i) => (i.image as AssetImage).assetName), ChibiLook.standard.layers.map((l) => l.asset));
      final box = tester.getRect(
          find.descendant(of: find.byType(FittedBox), matching: find.byType(SizedBox)).first);
      // 210×336 is wider than the artwork's proportions: full height, centred.
      expect(box.height, closeTo(336, 1));
      expect(box.width, closeTo(336 * ChibiRig.viewWidth / ChibiRig.viewHeight, 1));
      expect(box.center.dx, closeTo(tester.getCenter(find.byType(ChibiFigure)).dx, 1));
    });

    testWidgets('idle: keeps moving over time', (tester) async {
      ChibiFigure.animate = true;
      await pumpFigure(tester, const ChibiFigure());
      await tester.pump(const Duration(milliseconds: 700));
      final a = transforms(tester);
      await tester.pump(const Duration(milliseconds: 800));
      final b = transforms(tester);
      expect(a, isNot(equals(b)));
      expect(tester.binding.hasScheduledFrame, isTrue, reason: 'still animating');
    });

    testWidgets('still, or reduced motion: the artwork as drawn, no animation running', (tester) async {
      ChibiFigure.animate = true;
      await pumpFigure(tester, const ChibiFigure(motion: ChibiMotion.still));
      await tester.pump(const Duration(seconds: 1));
      expect(transforms(tester).every((m) => m == Matrix4.identity()), isTrue);
      expect(tester.binding.hasScheduledFrame, isFalse);

      await pumpFigure(tester, const ChibiFigure(), reduceMotion: true);
      await tester.pump(const Duration(seconds: 1));
      expect(transforms(tester).every((m) => m == Matrix4.identity()), isTrue);
      expect(tester.binding.hasScheduledFrame, isFalse);
    });

    testWidgets('can face the other way', (tester) async {
      await pumpFigure(tester, const ChibiFigure(facingRight: true));
      final flip = tester.widget<Transform>(
          find.descendant(of: find.byType(ChibiFigure), matching: find.byType(Transform)).first);
      expect(flip.transform.entry(0, 0), -1);
    });
  });

  testWidgets('the overlay is sent the same look', (tester) async {
    final platform = FakePetOverlay();
    final overlay = PetOverlayController(platform);
    await overlay.attach();
    await overlay.show(name: 'Luna');
    expect(platform.sprite, ChibiLook.standard.layers);

    overlay.look = const ChibiLook(hairColor: HairColor.red);
    await overlay.show(name: 'Luna');
    expect(platform.sprite!.first.asset, endsWith('back_hair_red.png'));
    overlay.dispose();
  });
}
