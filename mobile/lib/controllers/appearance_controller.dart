import 'package:flutter/material.dart';

import '../models/appearance.dart';
import '../services/local_store.dart';

/// The app's Light / Dark / System Default choice. `MaterialApp` listens to
/// it, so a change repaints every screen at once, without a restart.
///
/// Cached on the device so the right theme shows from the first frame; the
/// account's saved value (User Settings) wins once it has loaded.
class AppearanceController extends ChangeNotifier {
  AppearanceController({required this._store});

  final LocalStore _store;
  AppearancePreference _preference = AppearancePreference.system;

  AppearancePreference get preference => _preference;
  ThemeMode get themeMode => _preference.themeMode;

  Future<void> load() async {
    _preference = AppearancePreference.fromApi(await _store.read(LocalKeys.appearance));
    notifyListeners();
  }

  Future<void> set(AppearancePreference value) async {
    if (value == _preference) return;
    _preference = value;
    notifyListeners();
    await _store.write(LocalKeys.appearance, value.apiValue);
  }

  /// Back to System Default (after sign-out: the choice belonged to the account).
  Future<void> reset() async {
    _preference = AppearancePreference.system;
    notifyListeners();
    await _store.delete(LocalKeys.appearance);
  }
}
