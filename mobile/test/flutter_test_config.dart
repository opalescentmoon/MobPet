import 'dart:async';

import 'package:mobile/widgets/chibi/chibi_figure.dart';

/// Runs before every test file in this folder.
Future<void> testExecutable(FutureOr<void> Function() testMain) async {
  // The chibi's idle animation never ends, which would keep pumpAndSettle
  // waiting forever. test/chibi_test.dart turns it back on to test it.
  ChibiFigure.animate = false;
  await testMain();
}
