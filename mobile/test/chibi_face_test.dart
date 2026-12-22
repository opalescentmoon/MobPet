import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/models/bot_profile.dart';
import 'package:mobile/models/chibi.dart';
import 'package:mobile/pages/bot_profile.dart';
import 'package:mobile/theme/app_theme.dart';
import 'package:mobile/widgets/chat_header.dart';
import 'package:mobile/widgets/chibi/chibi_face.dart';
import 'package:mobile/widgets/chibi/chibi_figure.dart';
import 'package:mobile/widgets/home/home_widgets.dart';
import 'package:mobile/widgets/profile/profile_widgets.dart';

import 'support/profile_fakes.dart';

const look = ChibiLook(frontHair: 2, backHair: 3, hairColor: HairColor.red, iris: IrisColor.green);
const picture = 'https://example.com/me.png';

Widget host(Widget child) => MaterialApp(theme: AppTheme.light, home: Scaffold(body: child));

final face = find.byType(ChibiFace);
ChibiLook faceLook(WidgetTester tester) =>
    tester.widget<ChibiFigure>(find.descendant(of: face, matching: find.byType(ChibiFigure))).look;

bool showsNetworkPicture(WidgetTester tester, String url) => tester
    .widgetList<Image>(find.byType(Image))
    .any((i) => i.image is NetworkImage && (i.image as NetworkImage).url == url);

void main() {
  group('the chibi face is the default profile picture', () {
    test('is the head of the saved look, inside the canvas', () {
      const v = ChibiFace.view;
      expect(v.width, v.height, reason: 'square, for a round picture');
      expect(v.left, greaterThanOrEqualTo(0));
      expect(v.top, greaterThanOrEqualTo(0));
      expect(v.right, lessThanOrEqualTo(ChibiRig.canvas));
      expect(v.bottom, lessThanOrEqualTo(ChibiRig.canvas));
    });

    testWidgets('landing page circle: the face when there is no picture', (tester) async {
      await tester.pumpWidget(host(const CompanionAvatarButton(name: 'Luna', face: look)));
      expect(faceLook(tester), look);
      expect(find.byType(Image).evaluate().where((e) => (e.widget as Image).image is NetworkImage), isEmpty);
    });

    testWidgets('landing page circle: an uploaded picture wins over the face', (tester) async {
      await tester.pumpWidget(host(const CompanionAvatarButton(name: 'Luna', imageUrl: picture, face: look)));
      expect(showsNetworkPicture(tester, picture), isTrue);
      expect(face, findsNothing);
    });

    testWidgets('landing page circle: a plain circle while the look loads', (tester) async {
      await tester.pumpWidget(host(const CompanionAvatarButton(name: 'Luna')));
      expect(face, findsNothing);
      expect(find.byKey(const ValueKey('home-avatar')), findsOneWidget);
    });

    testWidgets('profile picture: picture, else face, else the person icon', (tester) async {
      await tester.pumpWidget(host(const ProfileAvatar(face: look)));
      expect(faceLook(tester), look);
      expect(find.byIcon(Icons.person_rounded), findsNothing);

      await tester.pumpWidget(host(ProfileAvatar(image: _Pending(), face: look)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('profile-picture')), findsOneWidget);
      expect(face, findsNothing, reason: 'the picture wins');

      await tester.pumpWidget(host(const ProfileAvatar()));
      expect(face, findsNothing);
      expect(find.byIcon(Icons.person_rounded), findsOneWidget);
    });

    testWidgets('a picture that cannot be loaded falls back to the face', (tester) async {
      await tester.pumpWidget(host(ProfileAvatar(image: _Broken(), face: look)));
      await tester.pumpAndSettle();
      expect(faceLook(tester), look);

      await tester.pumpWidget(host(CompanionAvatarButton(name: 'Luna', imageUrl: 'not a url', face: look)));
      await tester.pumpAndSettle();
      expect(faceLook(tester), look);
    });

    testWidgets('chat header: the face instead of the initial', (tester) async {
      await tester.pumpWidget(host(const ChatHeader(name: 'Luna', face: look)));
      expect(faceLook(tester), look);
      expect(find.text('L'), findsNothing);

      await tester.pumpWidget(host(const ChatHeader(name: 'Luna')));
      expect(face, findsNothing);
      expect(find.text('L'), findsOneWidget);
    });

    testWidgets('chat header: an uploaded picture is drawn over the face', (tester) async {
      await tester.pumpWidget(host(const ChatHeader(name: 'Luna', avatar: NetworkImage(picture), face: look)));
      final avatar = tester.widget<CircleAvatar>(find.byType(CircleAvatar).first);
      expect((avatar.foregroundImage! as NetworkImage).url, picture, reason: 'the picture is in front');
      expect(face, findsOneWidget, reason: 'the face is only behind it, if the picture fails');
    });

    testWidgets('Bot Profile: the face until a picture is uploaded; the picture is never replaced', (tester) async {
      final service = FakeProfileService(bot: const BotProfile(id: 'c1', name: 'Kiki'));
      await tester.pumpWidget(MaterialApp(theme: AppTheme.light, home: BotProfilePage(service: service, face: look)));
      await tester.pumpAndSettle();
      expect(faceLook(tester), look);

      final withPicture = FakeProfileService(bot: const BotProfile(id: 'c1', name: 'Kiki', avatarUrl: picture));
      await tester.pumpWidget(
        MaterialApp(theme: AppTheme.light, home: BotProfilePage(key: UniqueKey(), service: withPicture, face: look)),
      );
      await tester.pumpAndSettle();
      final avatar = tester.widget<ProfileAvatar>(find.byType(ProfileAvatar));
      expect((avatar.image! as NetworkImage).url, picture, reason: 'the uploaded picture is shown');
      expect(avatar.face, look, reason: 'the face stays only as the fallback');
    });
  });
}

/// An image that always fails to load.
class _Broken extends ImageProvider<_Broken> {
  @override
  Future<_Broken> obtainKey(ImageConfiguration configuration) => SynchronousFuture(this);

  @override
  ImageStreamCompleter loadImage(_Broken key, ImageDecoderCallback decode) =>
      OneFrameImageStreamCompleter(Future<ImageInfo>.error(StateError('unreachable')));
}

/// An image that is still loading (never finishes).
class _Pending extends ImageProvider<_Pending> {
  @override
  Future<_Pending> obtainKey(ImageConfiguration configuration) => SynchronousFuture(this);

  @override
  ImageStreamCompleter loadImage(_Pending key, ImageDecoderCallback decode) =>
      OneFrameImageStreamCompleter(Completer<ImageInfo>().future);
}
