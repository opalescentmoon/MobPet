import 'package:flutter/material.dart';

/// The Color Appearance preference.
enum AppearancePreference {
  light('light', 'Light', ThemeMode.light),
  dark('dark', 'Dark', ThemeMode.dark),
  system('system', 'System Default', ThemeMode.system);

  const AppearancePreference(this.apiValue, this.label, this.themeMode);

  final String apiValue;
  final String label;
  final ThemeMode themeMode;

  static AppearancePreference fromApi(Object? value) =>
      AppearancePreference.values.firstWhere((a) => a.apiValue == value,
          orElse: () => AppearancePreference.system);
}
