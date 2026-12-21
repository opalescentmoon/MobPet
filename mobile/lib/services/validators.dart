import '../models/user_settings.dart';

/// Client-side checks mirroring the backend's (routes/validation.ts). They
/// give instant feedback; the server checks everything again.
abstract final class Validators {
  static final _email = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
  static final _username = RegExp(r'^[a-z0-9_.]+$');

  /// Null when valid, otherwise the message to show.
  static String? email(String? value) {
    final v = (value ?? '').trim();
    if (v.isEmpty) return 'Enter your email';
    if (v.length > 254 || !_email.hasMatch(v)) return 'Enter a valid email address';
    return null;
  }

  static String? username(String? value) {
    final v = (value ?? '').trim().toLowerCase();
    if (v.length < 3) return 'At least 3 characters';
    if (v.length > 30) return 'At most 30 characters';
    if (!_username.hasMatch(v)) return 'Use only letters, numbers, "_" and "."';
    return null;
  }

  /// Rules for a new password.
  static String? newPassword(String? value) {
    final v = value ?? '';
    if (v.length < 8) return 'At least 8 characters';
    if (v.length > 128) return 'At most 128 characters';
    if (!RegExp('[A-Za-z]').hasMatch(v) || !RegExp(r'\d').hasMatch(v)) {
      return 'Use at least one letter and one number';
    }
    return null;
  }

  static String? required(String? value, [String message = 'Required']) =>
      (value ?? '').isEmpty ? message : null;

  static String? confirmation(String? value, String password) =>
      value != password ? 'Passwords do not match' : null;

  /// No future dates (device clock; the server re-checks) and nothing absurdly old.
  static String? birthday(CalendarDate? value, {CalendarDate? today}) {
    if (value == null) return null;
    if (value.isAfter(today ?? CalendarDate.today())) return "A birthday can't be in the future";
    if (UserSettingsLimits.earliestBirthday.isAfter(value)) return 'Please choose a later date';
    return null;
  }
}
