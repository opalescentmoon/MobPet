import 'appearance.dart';

/// A calendar date with no time and no time zone, so a birthday can never
/// move by a day. Travels as `YYYY-MM-DD`.
class CalendarDate implements Comparable<CalendarDate> {
  const CalendarDate(this.year, this.month, this.day);

  /// Today on this device. Only used to stop future dates in the picker; the
  /// server checks again against its own clock.
  factory CalendarDate.today([DateTime? now]) {
    final n = now ?? DateTime.now();
    return CalendarDate(n.year, n.month, n.day);
  }

  factory CalendarDate.fromDateTime(DateTime d) =>
      CalendarDate(d.year, d.month, d.day);

  /// Null for anything that is not a real `YYYY-MM-DD` date.
  static CalendarDate? tryParse(Object? value) {
    if (value is! String) return null;
    final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(value);
    if (m == null) return null;
    final date = CalendarDate(
        int.parse(m.group(1)!), int.parse(m.group(2)!), int.parse(m.group(3)!));
    final check = DateTime.utc(date.year, date.month, date.day);
    return check.month == date.month && check.day == date.day ? date : null;
  }

  final int year;
  final int month;
  final int day;

  /// Local midnight, for the date picker.
  DateTime toDateTime() => DateTime(year, month, day);

  String toIso() =>
      '${year.toString().padLeft(4, '0')}-${month.toString().padLeft(2, '0')}-${day.toString().padLeft(2, '0')}';

  static const _months = [
    'January', 'February', 'March', 'April', 'May', 'June', 'July', //
    'August', 'September', 'October', 'November', 'December',
  ];

  /// "29 February 2004".
  String format() => '$day ${_months[month - 1]} $year';

  @override
  int compareTo(CalendarDate other) =>
      toIso().compareTo(other.toIso());

  bool isAfter(CalendarDate other) => compareTo(other) > 0;

  @override
  bool operator ==(Object other) =>
      other is CalendarDate && other.toIso() == toIso();

  @override
  int get hashCode => toIso().hashCode;

  @override
  String toString() => toIso();
}

abstract final class UserSettingsLimits {
  static const nickname = 60;
  static final earliestBirthday = const CalendarDate(1900, 1, 1);
}

/// The signed-in user's own profile and preferences (User Settings page).
class UserSettings {
  const UserSettings({
    required this.username,
    required this.email,
    this.nickname,
    this.birthday,
    this.notificationsEnabled = true,
    this.appearance = AppearancePreference.system,
  });

  factory UserSettings.fromJson(Map<String, dynamic> json) => UserSettings(
        username: json['username'] as String? ?? '',
        email: json['email'] as String? ?? '',
        nickname: json['nickname'] as String?,
        birthday: CalendarDate.tryParse(json['birthday']),
        notificationsEnabled: json['notificationsEnabled'] as bool? ?? true,
        appearance: AppearancePreference.fromApi(json['appearance']),
      );

  final String username;
  final String email;

  /// What the companion calls the user. Null when not set.
  final String? nickname;
  final CalendarDate? birthday;
  final bool notificationsEnabled;
  final AppearancePreference appearance;

  UserSettings copyWith({
    String? email,
    String? Function()? nickname,
    CalendarDate? Function()? birthday,
    bool? notificationsEnabled,
    AppearancePreference? appearance,
  }) =>
      UserSettings(
        username: username,
        email: email ?? this.email,
        nickname: nickname != null ? nickname() : this.nickname,
        birthday: birthday != null ? birthday() : this.birthday,
        notificationsEnabled: notificationsEnabled ?? this.notificationsEnabled,
        appearance: appearance ?? this.appearance,
      );
}
