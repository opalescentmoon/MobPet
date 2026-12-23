import '../models/appearance.dart';
import '../models/bot_profile.dart';
import '../models/chat_message.dart';
import '../models/chibi.dart';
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

  /// The companion's saved look (the Wardrobe). The default look when none
  /// was saved yet.
  Future<ChibiLook> getAppearance();

  /// Replaces the saved look; returns it as stored.
  Future<ChibiLook> saveAppearance(ChibiLook look);

  /// The saved chat with the companion (latest messages, oldest first), so
  /// it is still there after signing out and back in.
  Future<List<ChatMessage>> getChatHistory();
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

  @override
  Future<ChibiLook> getAppearance() async => ChibiLook.fromJson(_map(await _api.get('/api/me/character/appearance')));

  @override
  Future<ChibiLook> saveAppearance(ChibiLook look) async =>
      ChibiLook.fromJson(_map(await _api.put('/api/me/character/appearance', look.toJson())));

  @override
  Future<List<ChatMessage>> getChatHistory() async {
    final messages = _map(await _api.get('/api/me/character/messages'))['messages'];
    if (messages is! List) return const [];
    return [for (final m in messages.whereType<Map<String, dynamic>>()) ?ChatMessage.fromHistoryJson(m)];
  }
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
  ChibiLook _look = ChibiLook.standard;

  @override
  Future<ChibiLook> getAppearance() async => _look;

  @override
  Future<ChibiLook> saveAppearance(ChibiLook look) async => _look = look;

  /// The offline preview keeps no chat between launches.
  @override
  Future<List<ChatMessage>> getChatHistory() async => const [];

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
