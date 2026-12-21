import '../models/appearance.dart';
import '../models/bot_profile.dart';
import '../models/user_settings.dart';
import 'api_client.dart';

/// Bot Profile and User Settings data. [HttpProfileService] talks to the
/// backend; [OfflineProfileService] keeps everything in memory for the
/// offline preview (no backend configured).
abstract interface class ProfileService {
  Future<BotProfile> getBotProfile();

  /// [changes] holds only the edited fields (see [BotProfile.changesFrom]).
  Future<BotProfile> updateBotProfile(Map<String, Object> changes);

  Future<UserSettings> getSettings();

  /// Keys: `nickname` (String or null), `birthday` (`YYYY-MM-DD` or null),
  /// `notificationsEnabled` (bool), `appearance` (`light`/`dark`/`system`).
  Future<UserSettings> updateSettings(Map<String, Object?> changes);
}

class HttpProfileService implements ProfileService {
  HttpProfileService(this._api);

  final ApiClient _api;

  @override
  Future<BotProfile> getBotProfile() async =>
      BotProfile.fromJson(_map(await _api.get('/api/me/character')));

  @override
  Future<BotProfile> updateBotProfile(Map<String, Object> changes) async =>
      BotProfile.fromJson(_map(await _api.patch('/api/me/character', changes)));

  @override
  Future<UserSettings> getSettings() async =>
      UserSettings.fromJson(_map(await _api.get('/api/me/settings')));

  @override
  Future<UserSettings> updateSettings(Map<String, Object?> changes) async =>
      UserSettings.fromJson(_map(await _api.patch('/api/me/settings', changes)));
}

Map<String, dynamic> _map(Object? data) {
  if (data is Map<String, dynamic>) return data;
  throw const ApiException(
      statusCode: 500,
      code: 'INVALID_RESPONSE',
      message: 'The server sent something unexpected. Please try again.');
}

/// In-memory profile for the offline preview: edits last until the app
/// closes and never reach a server.
class OfflineProfileService implements ProfileService {
  OfflineProfileService({required this._bot, UserSettings? settings})
      : _settings = settings ??
            const UserSettings(username: 'preview', email: 'preview@example.com');

  BotProfile _bot;
  UserSettings _settings;

  @override
  Future<BotProfile> getBotProfile() async => _bot;

  @override
  Future<BotProfile> updateBotProfile(Map<String, Object> changes) async {
    _bot = _bot.copyWith(
      name: changes['name'] as String?,
      gender: changes.containsKey('gender') ? Gender.fromApi(changes['gender']) : null,
      bio: changes['bio'] as String?,
      personality: changes['personality'] as String?,
    );
    return _bot;
  }

  @override
  Future<UserSettings> getSettings() async => _settings;

  @override
  Future<UserSettings> updateSettings(Map<String, Object?> changes) async {
    _settings = _settings.copyWith(
      nickname: changes.containsKey('nickname') ? () => changes['nickname'] as String? : null,
      birthday: changes.containsKey('birthday')
          ? () => CalendarDate.tryParse(changes['birthday'])
          : null,
      notificationsEnabled: changes['notificationsEnabled'] as bool?,
      appearance: changes.containsKey('appearance')
          ? AppearancePreference.fromApi(changes['appearance'])
          : null,
    );
    return _settings;
  }
}
