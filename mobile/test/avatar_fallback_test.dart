// Audit: the character avatar is optional. A missing or unreadable asset must
// fall back to the first letter of the name and must not raise an error.
//
// CircleAvatar always draws its child letter, so finding the letter alone proves
// nothing. These tests therefore (1) load the image for real, and (2) include a
// control: a plain Image with the same missing asset DOES report an error in this
// test environment, so "no error" for the header is meaningful.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/widgets/chat_header.dart';

const _missing = AssetImage('assets/characters/does_not_exist.png');

Future<void> _letImagesLoad(WidgetTester tester) async {
  await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 300)));
  await tester.pump();
}

void main() {
  testWidgets('control: a plain Image with a missing asset does report an error',
      (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Image(image: _missing)));
    await _letImagesLoad(tester);
    expect(tester.takeException(), isNotNull,
        reason: 'if this fails, the test below cannot detect a load error');
  });

  testWidgets('the header with a missing avatar asset shows the initial and raises no error',
      (tester) async {
    await tester.pumpWidget(const MaterialApp(
      home: Scaffold(body: ChatHeader(name: 'Mochi', avatar: _missing)),
    ));
    await _letImagesLoad(tester);
    expect(find.text('M'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('no avatar: the initial is shown; an empty name shows "?"',
      (tester) async {
    await tester.pumpWidget(const MaterialApp(
      home: Scaffold(body: ChatHeader(name: 'mochi')),
    ));
    expect(find.text('M'), findsOneWidget);
    await tester.pumpWidget(const MaterialApp(
      home: Scaffold(body: ChatHeader(name: '  ')),
    ));
    expect(find.text('?'), findsOneWidget);
  });
}
