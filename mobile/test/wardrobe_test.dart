import 'dart:async';

import 'dart:ui' show Tristate;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/controllers/appearance_controller.dart';
import 'package:mobile/controllers/wardrobe_controller.dart';
import 'package:mobile/main.dart';
import 'package:mobile/models/appearance.dart';
import 'package:mobile/models/bot_profile.dart';
import 'package:mobile/models/chibi.dart';
import 'package:mobile/models/wardrobe.dart';
import 'package:mobile/services/chat_service.dart';
import 'package:mobile/services/local_store.dart';
import 'package:mobile/theme/app_theme.dart';
import 'package:mobile/widgets/chat_header.dart';
import 'package:mobile/widgets/chibi/chibi_face.dart';
import 'package:mobile/widgets/chibi/chibi_figure.dart';

import 'support/fakes.dart';
import 'support/overlay_fakes.dart';
import 'support/profile_fakes.dart';

/// The landing page on a 360×780 phone, as the app builds it.
class Wardrobe {
  Wardrobe({ChibiLook saved = ChibiLook.standard})
    : profile = FakeProfileService(
        bot: const BotProfile(id: 'c2', name: 'Luna'),
      )..look = saved;

  final FakeProfileService profile;
  final overlay = FakePetOverlay();
  final appearance = AppearanceController(store: MemoryLocalStore());

  Future<void> pump(WidgetTester tester, {AppearancePreference theme = AppearancePreference.light}) async {
    tester.view.physicalSize = const Size(1080, 2340);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.runAsync(() => appearance.set(theme));
    // The account's settings load with the page and apply their theme.
    profile.settings = profile.settings.copyWith(appearance: theme);
    await tester.pumpWidget(
      ListenableBuilder(
        listenable: appearance,
        builder: (context, _) => MaterialApp(
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: appearance.themeMode,
          home: HomeShell(
            profile: profile,
            appearance: appearance,
            chatService: ScriptedChatService((m) => ChatReply(reply: m)),
            petOverlay: overlay,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }
}

/// Includes widgets built off screen (tabs past the band's edge).
Finder key(String k) => find.byKey(ValueKey(k), skipOffstage: false);
final sheet = key('wardrobe-sheet');

Future<void> open(WidgetTester tester) async {
  await tester.tap(key('home-wardrobe'));
  await tester.pumpAndSettle();
}

Future<void> tapKey(WidgetTester tester, String k) async {
  await tester.ensureVisible(key(k));
  await tester.pumpAndSettle();
  await tester.tap(key(k));
  await tester.pumpAndSettle();
}

/// The companion on the landing page (the preview while the sheet is open).
ChibiFigure preview(WidgetTester tester) => tester.widget<ChibiFigure>(key('chibi-figure'));
List<String> previewFiles(WidgetTester tester) => [for (final l in preview(tester).look.layers) l.asset];

/// The look shown in an option's picture.
ChibiLook optionLook(WidgetTester tester, String k) =>
    tester.widget<ChibiFigure>(find.descendant(of: key(k), matching: find.byType(ChibiFigure))).look;

/// The look drawn as the profile picture inside [f].
ChibiLook faceIn(WidgetTester tester, Finder f) => tester
    .widget<ChibiFigure>(
      find.descendant(
        of: find.descendant(of: f, matching: find.byType(ChibiFace)),
        matching: find.byType(ChibiFigure),
      ),
    )
    .look;

bool isSelected(WidgetTester tester, String k) =>
    tester.getSemantics(key(k)).flagsCollection.isSelected == Tristate.isTrue;

Color decorationColor(WidgetTester tester, Finder f) =>
    (tester.widget<Container>(f).decoration as BoxDecoration?)?.color ?? tester.widget<Container>(f).color!;

Future<void> tapOutside(WidgetTester tester) async {
  await tester.tapAt(const Offset(30, 200));
  await tester.pumpAndSettle();
}

Future<void> swipeDown(WidgetTester tester) async {
  final top = tester.getRect(sheet).top;
  await tester.dragFrom(Offset(100, top + 20), const Offset(0, 300));
  await tester.pumpAndSettle();
}

void main() {
  group('opening and closing', () {
    testWidgets('slides up to half the screen; the buttons go and the companion moves above it', (tester) async {
      await Wardrobe().pump(tester);
      final before = tester.getRect(key('home-chibi-slot'));
      expect(key('home-settings'), findsOneWidget);

      await tester.tap(key('home-wardrobe'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 120));
      final halfway = tester.getRect(key('home-chibi-slot'));
      expect(halfway.center.dy, lessThan(before.center.dy), reason: 'moves with the sheet, not after it');
      await tester.pumpAndSettle();

      final rect = tester.getRect(sheet);
      expect(rect.height, closeTo(390, 1), reason: 'half of 780');
      expect(rect.bottom, 780);
      final radius = (tester.widget<Container>(sheet).decoration! as BoxDecoration).borderRadius! as BorderRadius;
      expect(radius.topLeft, const Radius.circular(24));
      expect(radius.topRight, const Radius.circular(24));

      for (final k in ['home-settings', 'home-chat', 'home-wardrobe']) {
        expect(key(k), findsNothing, reason: '$k hides while the wardrobe is open');
      }
      final after = tester.getRect(key('home-chibi-slot'));
      expect(after.bottom, lessThanOrEqualTo(rect.top), reason: 'fully visible above the sheet');
      expect(after.top, greaterThanOrEqualTo(0));
      expect(after.center.dx, closeTo(180, 1));

      await tapOutside(tester);
      expect(sheet, findsNothing);
      for (final k in ['home-settings', 'home-chat', 'home-wardrobe']) {
        expect(key(k), findsOneWidget, reason: '$k is back');
      }
      expect(tester.getRect(key('home-chibi-slot')), before);
    });

    testWidgets('swipe down closes it; so does Back', (tester) async {
      await Wardrobe().pump(tester);
      await open(tester);
      await swipeDown(tester);
      expect(sheet, findsNothing);

      await open(tester);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(sheet, findsNothing);
    });

    testWidgets('a short drag springs back', (tester) async {
      await Wardrobe().pump(tester);
      await open(tester);
      final top = tester.getRect(sheet).top;
      await tester.dragFrom(Offset(100, top + 20), const Offset(0, 60));
      await tester.pumpAndSettle();
      expect(tester.getRect(sheet).top, top);
    });

    testWidgets('starts from the saved look, loaded when the page opens', (tester) async {
      const saved = ChibiLook(frontHair: 2, backHair: 3, hairColor: HairColor.red, top: 2, accessory: 0);
      await Wardrobe(saved: saved).pump(tester);
      expect(preview(tester).look, saved);

      await open(tester);
      expect(preview(tester).look, saved);
      expect(isSelected(tester, 'wardrobe-option-frontHair-2'), isTrue);
      expect(isSelected(tester, 'wardrobe-color-red'), isTrue);
      await tapKey(tester, 'wardrobe-category-backHair');
      expect(isSelected(tester, 'wardrobe-option-backHair-3'), isTrue);
    });
  });

  group('categories', () {
    testWidgets('one tab per category; Hair first and selected', (tester) async {
      await Wardrobe().pump(tester);
      await open(tester);
      for (final c in WardrobeCategory.values) {
        expect(key('wardrobe-category-${c.name}'), findsOneWidget);
      }
      expect(isSelected(tester, 'wardrobe-category-frontHair'), isTrue);
      expect(key('wardrobe-grid-frontHair'), findsOneWidget);
    });

    testWidgets('the band scrolls sideways instead of squeezing the tabs', (tester) async {
      await Wardrobe().pump(tester);
      await open(tester);
      final band = tester.getRect(key('wardrobe-categories'));
      final last = key('wardrobe-category-accessory');
      expect(tester.getRect(last).left, greaterThan(band.right), reason: 'starts off screen');
      expect(tester.getSize(key('wardrobe-category-frontHair')).width, 78);

      await tester.drag(key('wardrobe-categories'), const Offset(-300, 0));
      await tester.pumpAndSettle();
      expect(tester.getRect(last).right, lessThanOrEqualTo(band.right));
      await tester.tap(last);
      await tester.pumpAndSettle();
      expect(isSelected(tester, 'wardrobe-category-accessory'), isTrue);
      expect(key('wardrobe-grid-accessory'), findsOneWidget);
    });

    testWidgets('switching category changes the grid and the colours, and keeps the tab selected', (tester) async {
      await Wardrobe().pump(tester);
      await open(tester);
      expect([for (final c in HairColor.values) key('wardrobe-color-${c.apiValue}')], everyElement(findsOneWidget));
      await tapKey(tester, 'wardrobe-category-backHair');
      expect([for (final c in HairColor.values) key('wardrobe-color-${c.apiValue}')], everyElement(findsOneWidget));

      await tapKey(tester, 'wardrobe-category-eyes');
      expect(key('wardrobe-grid-eyes'), findsOneWidget);
      expect(key('wardrobe-color-brown'), findsNothing, reason: 'hair colours are not eye colours');
      expect([for (final c in IrisColor.values) key('wardrobe-color-${c.apiValue}')], everyElement(findsOneWidget));

      await tapKey(tester, 'wardrobe-category-mouth');
      expect(key('wardrobe-colors'), findsNothing, reason: 'one colour only: no row');

      await tapKey(tester, 'wardrobe-option-mouth-2');
      expect(isSelected(tester, 'wardrobe-category-mouth'), isTrue, reason: 'still in Mouth');
    });

    testWidgets('options are pictures of the companion, not file names', (tester) async {
      await Wardrobe().pump(tester);
      await open(tester);
      for (var n = 1; n <= 4; n++) {
        final k = 'wardrobe-option-frontHair-$n';
        expect(find.descendant(of: key(k), matching: find.byType(ChibiFigure)), findsOneWidget);
        expect(optionLook(tester, k).frontHair, n);
      }
      expect(find.textContaining('.png'), findsNothing);
      expect(find.textContaining('asset_sprite'), findsNothing);
    });
  });

  group('choosing', () {
    late Wardrobe w;

    Future<void> start(WidgetTester tester) async {
      w = Wardrobe();
      await w.pump(tester);
      await open(tester);
    }

    testWidgets('front and back hair are chosen separately, at once, without saving', (tester) async {
      await start(tester);
      expect(isSelected(tester, 'wardrobe-category-frontHair'), isTrue, reason: 'the first tab');
      await tapKey(tester, 'wardrobe-option-frontHair-3');
      expect(preview(tester).look, const ChibiLook(frontHair: 3));
      var files = previewFiles(tester);
      expect(files, contains(endsWith('front/asset_sprite_layer_front_hair3.png')));
      expect(files, contains(endsWith('back/asset_sprite_layer_back_hair.png')), reason: 'back hair unchanged');
      expect(isSelected(tester, 'wardrobe-option-frontHair-3'), isTrue);
      expect(isSelected(tester, 'wardrobe-option-frontHair-1'), isFalse);

      await tapKey(tester, 'wardrobe-category-backHair');
      expect(key('wardrobe-grid-backHair'), findsOneWidget);
      expect(isSelected(tester, 'wardrobe-option-backHair-1'), isTrue);
      await tapKey(tester, 'wardrobe-option-backHair-2');
      expect(preview(tester).look, const ChibiLook(frontHair: 3, backHair: 2));
      files = previewFiles(tester);
      expect(files, contains(endsWith('front/asset_sprite_layer_front_hair3.png')), reason: 'the mix is kept');
      expect(files, contains(endsWith('back/asset_sprite_layer_back_hair2.png')));
      expect(files.where((f) => f.contains('/hair/')), hasLength(2));
      expect(optionLook(tester, 'wardrobe-option-backHair-4').frontHair, 3, reason: 'pictures show the chosen fringe');
      expect(w.profile.savedLooks, isEmpty, reason: 'choosing does not save');
    });

    testWidgets('one hair colour for both layers, from either tab, keeping both styles', (tester) async {
      await start(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-4');
      await tapKey(tester, 'wardrobe-category-backHair');
      await tapKey(tester, 'wardrobe-option-backHair-2');
      await tapKey(tester, 'wardrobe-color-yellow');
      var files = previewFiles(tester);
      expect(files, contains(endsWith('front_hair4_yellow.png')));
      expect(files, contains(endsWith('back_hair2_yellow.png')));
      expect(isSelected(tester, 'wardrobe-color-yellow'), isTrue);
      expect(
        optionLook(tester, 'wardrobe-option-backHair-1').hairColor,
        HairColor.yellow,
        reason: 'the pictures show the chosen colour',
      );

      await tapKey(tester, 'wardrobe-category-frontHair');
      expect(isSelected(tester, 'wardrobe-color-yellow'), isTrue, reason: 'the same colour on the other tab');
      await tapKey(tester, 'wardrobe-color-red');
      files = previewFiles(tester);
      expect(files, contains(endsWith('front_hair4_red.png')));
      expect(files, contains(endsWith('back_hair2_red.png')));
    });

    testWidgets('eye shape and iris colour are separate choices', (tester) async {
      await start(tester);
      await tapKey(tester, 'wardrobe-category-eyes');
      await tapKey(tester, 'wardrobe-option-eyes-2');
      await tapKey(tester, 'wardrobe-color-green');
      expect(preview(tester).look, ChibiLook.standard.copyWith(eyes: 2, iris: IrisColor.green));
      final files = previewFiles(tester);
      expect(files, contains(endsWith('asset_sprite_layer_eye2.png')));
      expect(files, contains(endsWith('asset_sprite_layer_iris_green.png')));

      await tapKey(tester, 'wardrobe-option-eyes-1');
      expect(preview(tester).look.iris, IrisColor.green, reason: 'the colour stays');
    });

    testWidgets('mouth', (tester) async {
      await start(tester);
      await tapKey(tester, 'wardrobe-category-mouth');
      await tapKey(tester, 'wardrobe-option-mouth-2');
      expect(previewFiles(tester), contains(endsWith('asset_sprite_layer_mouth2.png')));
      expect(previewFiles(tester), isNot(contains(endsWith('asset_sprite_layer_mouth.png'))));
    });

    testWidgets('a top changes its body piece and both sleeves', (tester) async {
      await start(tester);
      await tapKey(tester, 'wardrobe-category-top');
      await tapKey(tester, 'wardrobe-option-top-2');
      final tops = previewFiles(tester).where((f) => f.contains('/tops/')).toList();
      expect(tops, [
        endsWith('top_02/asset_sprite_layer_2_R_arm_outfit.png'),
        endsWith('top_02/asset_sprite_layer_2_body_outfit.png'),
        endsWith('top_02/asset_sprite_layer_2_L_outfit_arm.png'),
      ]);
    });

    testWidgets('a bottom changes both legs', (tester) async {
      await start(tester);
      await tapKey(tester, 'wardrobe-category-bottom');
      await tapKey(tester, 'wardrobe-option-bottom-2');
      final bottoms = previewFiles(tester).where((f) => f.contains('/bottoms/')).toList();
      expect(bottoms, hasLength(2));
      expect(bottoms, everyElement(contains('bottom_02/asset_sprite_layer_2_')));
      expect(bottoms.any((f) => f.contains('R_leg')) && bottoms.any((f) => f.contains('L_outfit_leg')), isTrue);
    });

    testWidgets('accessories: Remove comes first and takes it off; the halo puts it back', (tester) async {
      await start(tester);
      await tapKey(tester, 'wardrobe-category-accessory');
      final options = find.descendant(of: key('wardrobe-grid-accessory'), matching: find.byType(GestureDetector));
      expect(tester.widget<GestureDetector>(options.first).key, const ValueKey('wardrobe-option-accessory-remove'));
      expect(
        find.descendant(of: key('wardrobe-option-accessory-remove'), matching: find.text('Remove')),
        findsOneWidget,
      );
      expect(isSelected(tester, 'wardrobe-option-accessory-1'), isTrue);

      await tapKey(tester, 'wardrobe-option-accessory-remove');
      expect(previewFiles(tester).where((f) => f.contains('accessory')), isEmpty);
      expect(isSelected(tester, 'wardrobe-option-accessory-remove'), isTrue);
      expect(isSelected(tester, 'wardrobe-option-accessory-1'), isFalse);

      await tapKey(tester, 'wardrobe-option-accessory-1');
      expect(previewFiles(tester), contains(endsWith('asset_sprite_layer_accessory.png')));
    });

    testWidgets('only Accessories has a Remove option', (tester) async {
      await start(tester);
      for (final c in WardrobeCategory.values.where((c) => c != WardrobeCategory.accessory)) {
        expect(c.options.where((o) => o.id == 'remove'), isEmpty, reason: c.label);
      }
    });
  });

  group('saving', () {
    testWidgets('Save stores the draft, closes, and the page shows the new look', (tester) async {
      final w = Wardrobe();
      await w.pump(tester);
      await open(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-2');
      await tapKey(tester, 'wardrobe-category-backHair');
      await tapKey(tester, 'wardrobe-option-backHair-4');
      await tapKey(tester, 'wardrobe-color-brown');
      await tester.tap(key('wardrobe-save'));
      await tester.pumpAndSettle();

      const expected = ChibiLook(frontHair: 2, backHair: 4, hairColor: HairColor.brown);
      expect(w.profile.savedLooks, [expected]);
      expect(sheet, findsNothing);
      expect(preview(tester).look, expected);
      expect(find.text('Luna has a new look!'), findsOneWidget);

      await open(tester);
      expect(preview(tester).look, expected, reason: 'reopening starts from the saved look');
      expect(isSelected(tester, 'wardrobe-option-frontHair-2'), isTrue);
    });

    testWidgets('nothing changed: closes without a request', (tester) async {
      final w = Wardrobe();
      await w.pump(tester);
      await open(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-2');
      await tapKey(tester, 'wardrobe-option-frontHair-1'); // back to what was saved
      await tester.tap(key('wardrobe-save'));
      await tester.pumpAndSettle();
      expect(w.profile.savedLooks, isEmpty);
      expect(sheet, findsNothing);
      expect(find.text('Luna has a new look!'), findsNothing);
    });

    testWidgets('one request however often Save is tapped; choices are locked while saving', (tester) async {
      final w = Wardrobe();
      w.profile.saveGate = Completer<void>();
      await w.pump(tester);
      await open(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-2');
      await tester.tap(key('wardrobe-save'));
      await tester.pump();
      expect(find.bySemanticsLabel('Saving'), findsOneWidget);
      await tester.tap(key('wardrobe-save'));
      await tester.tap(key('wardrobe-option-frontHair-3'));
      await tester.pump();
      expect(w.profile.savedLooks, hasLength(1));
      expect(preview(tester).look.frontHair, 2);

      w.profile.saveGate!.complete();
      await tester.pumpAndSettle();
      expect(w.profile.savedLooks, [const ChibiLook(frontHair: 2)]);
      expect(sheet, findsNothing);
    });

    testWidgets('a failed save stays open, says why, and keeps the draft', (tester) async {
      final w = Wardrobe();
      w.profile.failNextUpdate = networkError;
      await w.pump(tester);
      await open(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-3');
      await tester.tap(key('wardrobe-save'));
      await tester.pumpAndSettle();

      expect(sheet, findsOneWidget);
      expect(find.text("Couldn't save. No connection. Please try again."), findsOneWidget);
      expect(preview(tester).look.frontHair, 3);

      await tester.tap(key('wardrobe-save')); // try again
      await tester.pumpAndSettle();
      expect(sheet, findsNothing);
      expect(w.profile.look.frontHair, 3);
    });

    testWidgets('a saved look reaches the companion on screen', (tester) async {
      final w = Wardrobe();
      await w.pump(tester);
      await tester.tap(key('home-pet-action'));
      await tester.pumpAndSettle();
      expect(w.overlay.starts, ['Luna']);

      await open(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-4');
      await tester.tap(key('wardrobe-save'));
      await tester.pumpAndSettle();
      expect(w.overlay.starts, ['Luna', 'Luna']);
      expect(w.overlay.sprite, const ChibiLook(frontHair: 4).layers);
    });

    testWidgets('a saved look becomes the profile picture: landing page, Bot Profile and chat', (tester) async {
      const saved = ChibiLook(frontHair: 3, backHair: 2);
      final w = Wardrobe(saved: saved);
      await w.pump(tester);
      expect(faceIn(tester, key('home-avatar')), saved, reason: 'no picture uploaded: the face');

      await open(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-4');
      await tapKey(tester, 'wardrobe-color-red');
      expect(faceIn(tester, key('home-avatar')), saved, reason: 'the draft is not the picture yet');
      await tester.tap(key('wardrobe-save'));
      await tester.pumpAndSettle();
      const now = ChibiLook(frontHair: 4, backHair: 2, hairColor: HairColor.red);
      expect(faceIn(tester, key('home-avatar')), now);
      expect(w.profile.botPatches, isEmpty, reason: 'nothing is uploaded or stored for the picture');

      await tester.tap(key('home-avatar'));
      await tester.pumpAndSettle();
      expect(faceIn(tester, key('profile-avatar')), now);
      await tester.pageBack();
      await tester.pumpAndSettle();

      await tester.tap(key('home-chat'));
      await tester.pumpAndSettle();
      expect(faceIn(tester, find.byType(ChatHeader)), now);
    });

    testWidgets('an uploaded picture stays when a look is saved', (tester) async {
      final w = Wardrobe();
      w.profile.bot = const BotProfile(id: 'c2', name: 'Luna', avatarUrl: 'https://example.com/luna.png');
      await w.pump(tester);
      await open(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-2');
      await tester.tap(key('wardrobe-save'));
      await tester.pumpAndSettle();

      final pictures = tester
          .widgetList<Image>(find.descendant(of: key('home-avatar'), matching: find.byType(Image)))
          .map((i) => i.image)
          .whereType<NetworkImage>();
      expect(pictures.single.url, 'https://example.com/luna.png');
      expect(w.profile.botPatches, isEmpty, reason: 'the picture is not touched');
    });
  });

  group('unsaved changes', () {
    testWidgets('tapping outside asks; Keep editing keeps the draft, Discard restores the saved look', (tester) async {
      final w = Wardrobe();
      await w.pump(tester);
      await open(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-3');

      await tapOutside(tester);
      expect(key('wardrobe-discard-dialog'), findsOneWidget);
      await tester.tap(key('wardrobe-keep-editing'));
      await tester.pumpAndSettle();
      expect(sheet, findsOneWidget);
      expect(preview(tester).look.frontHair, 3);

      await tapOutside(tester);
      await tester.tap(key('wardrobe-discard'));
      await tester.pumpAndSettle();
      expect(sheet, findsNothing);
      expect(preview(tester).look, ChibiLook.standard);
      expect(w.profile.savedLooks, isEmpty);

      await open(tester);
      expect(isSelected(tester, 'wardrobe-option-frontHair-1'), isTrue, reason: 'the discarded draft is gone');
    });

    testWidgets('swiping down asks too, and the sheet stays up while asking', (tester) async {
      await Wardrobe().pump(tester);
      await open(tester);
      final top = tester.getRect(sheet).top;
      await tapKey(tester, 'wardrobe-option-frontHair-2');
      await swipeDown(tester);
      expect(key('wardrobe-discard-dialog'), findsOneWidget);
      await tester.tap(key('wardrobe-keep-editing'));
      await tester.pumpAndSettle();
      expect(tester.getRect(sheet).top, top);
    });

    testWidgets('Back asks too', (tester) async {
      await Wardrobe().pump(tester);
      await open(tester);
      await tapKey(tester, 'wardrobe-option-frontHair-2');
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(key('wardrobe-discard-dialog'), findsOneWidget);
      await tester.tap(key('wardrobe-discard'));
      await tester.pumpAndSettle();
      expect(sheet, findsNothing);
    });
  });

  group('themes', () {
    Color bandColor(WidgetTester tester) => tester
        .widget<Container>(find.ancestor(of: key('wardrobe-categories'), matching: find.byType(Container)).first)
        .color!;
    Color cellColor(WidgetTester tester, String category) =>
        (tester
                    .widget<AnimatedContainer>(
                      find
                          .descendant(of: key('wardrobe-category-$category'), matching: find.byType(AnimatedContainer))
                          .first,
                    )
                    .decoration
                as BoxDecoration?)
            ?.color ??
        Colors.transparent;
    Color saveColor(WidgetTester tester) => tester.widget<Material>(key('wardrobe-save')).color!;
    Color saveIcon(WidgetTester tester) => tester
        .widget<Icon>(find.descendant(of: key('wardrobe-save'), matching: find.byIcon(Icons.check_rounded)))
        .color!;

    testWidgets('light', (tester) async {
      await Wardrobe().pump(tester);
      await open(tester);
      expect(decorationColor(tester, sheet), const Color(0xFFFFD8E4));
      expect(bandColor(tester), const Color(0xFFD17E7E));
      expect(cellColor(tester, 'frontHair'), const Color(0xFFFFCBCB));
      expect(cellColor(tester, 'eyes'), Colors.transparent);
      expect(saveColor(tester), const Color(0xFFFFCBCB));
      expect(saveIcon(tester), const Color(0xFFD17E7E));
    });

    testWidgets('dark, with the artwork unchanged', (tester) async {
      await Wardrobe().pump(tester, theme: AppearancePreference.dark);
      await open(tester);
      expect(Theme.of(tester.element(sheet)).brightness, Brightness.dark);
      expect(decorationColor(tester, sheet), const Color(0xFF292128));
      expect(bandColor(tester), const Color(0xFF493842));
      expect(cellColor(tester, 'frontHair'), const Color(0xFF65434F));
      expect(saveColor(tester), const Color(0xFF493842));
      expect(saveIcon(tester), const Color(0xFFE9A0AD));
      // No colour filter on the companion: same files, drawn as they are.
      expect(find.descendant(of: key('chibi-figure'), matching: find.byType(ColorFiltered)), findsNothing);
      expect(preview(tester).look, ChibiLook.standard);
    });
  });

  group('WardrobeController', () {
    test('draft vs saved; save makes the draft the saved look; discard restores it', () async {
      final stored = <ChibiLook>[];
      final c = WardrobeController(
        saved: ChibiLook.standard,
        save: (l) async {
          stored.add(l);
          return l;
        },
      );
      expect(c.hasChanges, isFalse);
      c.choose(WardrobeCategory.frontHair.options[2]);
      expect(c.draft.frontHair, 3);
      expect(c.saved, ChibiLook.standard);
      expect(c.hasChanges, isTrue);

      c.discard();
      expect(c.draft, ChibiLook.standard);

      c.choose(WardrobeCategory.top.options[1]);
      expect(await c.save(), isTrue);
      expect(stored, [const ChibiLook(top: 2)]);
      expect(c.saved, const ChibiLook(top: 2));
      expect(c.hasChanges, isFalse);
      expect(await c.save(), isTrue);
      expect(stored, hasLength(1), reason: 'nothing to save');
    });
  });
}
