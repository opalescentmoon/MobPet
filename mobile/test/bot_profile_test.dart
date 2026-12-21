import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/models/bot_profile.dart';
import 'package:mobile/pages/bot_profile.dart';
import 'package:mobile/theme/app_theme.dart';
import 'package:mobile/widgets/profile/profile_widgets.dart';

import 'support/profile_fakes.dart';

Widget host(Widget page) => MaterialApp(theme: AppTheme.light, home: page);

/// Pushes [page] over a blank route so back navigation can be tested.
Widget pushedHost(Widget page) => MaterialApp(
      theme: AppTheme.light,
      home: Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: TextButton(
              onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => page)),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );

TextField field(WidgetTester tester, String key) =>
    tester.widget<TextField>(find.byKey(ValueKey(key)));

void main() {
  group('Bot Profile page', () {
    testWidgets('loads the saved profile into the fields', (tester) async {
      final service = FakeProfileService(
          bot: const BotProfile(
              id: 'c1', name: 'Kiki', gender: Gender.female, bio: 'From the moon.', personality: 'Shy'));
      await tester.pumpWidget(host(BotProfilePage(service: service)));
      await tester.pumpAndSettle();

      expect(field(tester, 'bot-name').controller!.text, 'Kiki');
      expect(field(tester, 'bot-bio').controller!.text, 'From the moon.');
      expect(field(tester, 'bot-personality').controller!.text, 'Shy');
      expect(find.text('Female'), findsOneWidget);
      expect(find.byKey(const ValueKey('profile-avatar')), findsOneWidget);
      expect(tester.getSize(find.byKey(const ValueKey('profile-avatar'))), const Size(144, 144));
    });

    testWidgets('saves only the changed fields, including gender', (tester) async {
      final service = FakeProfileService();
      BotProfile? saved;
      await tester.pumpWidget(host(BotProfilePage(service: service, onSaved: (b) => saved = b)));
      await tester.pumpAndSettle();

      // Nothing changed yet: Save is disabled.
      expect(tester.widget<TextButton>(find.byKey(const ValueKey('profile-save'))).onPressed, isNull);

      await tester.enterText(find.byKey(const ValueKey('bot-name')), 'Momo');
      await tester.tap(find.byKey(const ValueKey('bot-gender')));
      await tester.pumpAndSettle();
      expect(find.text('Non-binary'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('gender-non_binary')));
      await tester.pumpAndSettle();
      expect(find.text('Non-binary'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('profile-save')));
      await tester.pump();
      expect(find.byKey(const ValueKey('profile-save')), findsNothing, reason: 'spinner while saving');
      await tester.pumpAndSettle();

      expect(service.botPatches, [
        {'name': 'Momo', 'gender': 'non_binary'}
      ]);
      expect(saved?.name, 'Momo');
      expect(find.textContaining('Saved'), findsOneWidget);
    });

    testWidgets('an empty name cannot be saved', (tester) async {
      final service = FakeProfileService();
      await tester.pumpWidget(host(BotProfilePage(service: service)));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('bot-name')), '   ');
      await tester.pump();
      expect(find.text('Give your companion a name'), findsOneWidget);
      expect(tester.widget<TextButton>(find.byKey(const ValueKey('profile-save'))).onPressed, isNull);
    });

    testWidgets('bio stops at 800 and personality at 500, with live counters', (tester) async {
      await tester.pumpWidget(host(BotProfilePage(service: FakeProfileService(
          bot: const BotProfile(id: 'c1', name: 'Mochi')))));
      await tester.pumpAndSettle();

      expect(find.text('0 / 800'), findsOneWidget);
      expect(find.text('0 / 500'), findsOneWidget);

      await tester.enterText(find.byKey(const ValueKey('bot-bio')), 'b' * 900);
      await tester.enterText(find.byKey(const ValueKey('bot-personality')), 'p' * 650);
      await tester.pump();

      expect(field(tester, 'bot-bio').controller!.text.length, 800);
      expect(field(tester, 'bot-personality').controller!.text.length, 500);
      expect(find.text('800 / 800'), findsOneWidget);
      expect(find.text('500 / 500'), findsOneWidget);

      await tester.enterText(find.byKey(const ValueKey('bot-bio')), 'Hello');
      await tester.pump();
      expect(find.text('5 / 800'), findsOneWidget);
    });

    testWidgets('bio and personality keep a fixed height and scroll inside', (tester) async {
      await tester.pumpWidget(host(BotProfilePage(service: FakeProfileService(
          bot: const BotProfile(id: 'c1', name: 'Mochi')))));
      await tester.pumpAndSettle();

      final bio = field(tester, 'bot-bio');
      expect(bio.minLines, bio.maxLines);
      expect(bio.maxLines, greaterThan(1));
      final personality = field(tester, 'bot-personality');
      expect(personality.minLines, personality.maxLines);

      final before = tester.getSize(find.byKey(const ValueKey('bot-bio')));
      await tester.enterText(find.byKey(const ValueKey('bot-bio')), List.filled(40, 'line').join('\n'));
      await tester.pump();
      expect(tester.getSize(find.byKey(const ValueKey('bot-bio'))), before);
    });

    testWidgets('a failed save keeps the typed text and says so', (tester) async {
      final service = FakeProfileService()..failNextUpdate = networkError;
      await tester.pumpWidget(host(BotProfilePage(service: service)));
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const ValueKey('bot-personality')), 'Grumpy but kind');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('profile-save')));
      await tester.pumpAndSettle();

      expect(find.text(networkError.message), findsOneWidget);
      expect(field(tester, 'bot-personality').controller!.text, 'Grumpy but kind');
      // Still dirty: can retry.
      expect(tester.widget<TextButton>(find.byKey(const ValueKey('profile-save'))).onPressed, isNotNull);
    });

    testWidgets('leaving with unsaved edits asks first', (tester) async {
      await tester.pumpWidget(pushedHost(BotProfilePage(service: FakeProfileService())));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const ValueKey('bot-name')), 'Changed');
      await tester.pump();
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(find.text('Discard changes?'), findsOneWidget);

      await tester.tap(find.text('Keep editing'));
      await tester.pumpAndSettle();
      expect(find.byType(BotProfilePage), findsOneWidget);

      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Discard'));
      await tester.pumpAndSettle();
      expect(find.byType(BotProfilePage), findsNothing);
    });

    testWidgets('a load failure offers a retry', (tester) async {
      final service = FakeProfileService()..failLoad = networkError;
      await tester.pumpWidget(host(BotProfilePage(service: service)));
      await tester.pumpAndSettle();
      expect(find.text(networkError.message), findsOneWidget);

      service.failLoad = null;
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('bot-name')), findsOneWidget);
    });
  });

  group('Utf16LengthLimitingFormatter', () {
    TextEditingValue format(String oldText, String newText, int max) =>
        Utf16LengthLimitingFormatter(max).formatEditUpdate(
          TextEditingValue(text: oldText),
          TextEditingValue(text: newText),
        );

    test('counts UTF-16 units like the backend and never splits an emoji', () {
      // '😀' is 2 UTF-16 units.
      expect(format('', 'abc😀', 4).text, 'abc', reason: 'emoji would need 5 units');
      expect(format('', 'ab😀', 4).text, 'ab😀');
    });

    test('an oversized paste keeps the previous text', () {
      expect(format('hello', 'x' * 10, 3).text, 'hello');
    });
  });

  test('BotProfile.changesFrom sends only edits', () {
    const before = BotProfile(id: 'c', name: 'A', bio: 'x');
    expect(before.copyWith(bio: 'y').changesFrom(before), {'bio': 'y'});
    expect(before.copyWith(gender: Gender.male).changesFrom(before), {'gender': 'male'});
    expect(before.changesFrom(before), isEmpty);
  });
}
