import 'dart:async';

import 'package:mobile/models/chat_message.dart';
import 'package:mobile/models/bot_profile.dart';
import 'package:mobile/models/chibi.dart';
import 'package:mobile/models/user_settings.dart';
import 'package:mobile/services/api_client.dart';
import 'package:mobile/services/auth_service.dart';
import 'package:mobile/services/profile_service.dart';

const wrongPassword =
    ApiException(statusCode: 403, code: 'WRONG_PASSWORD', message: 'Your current password is incorrect.');

const networkError = ApiException(statusCode: 0, code: 'NETWORK', message: 'No connection. Please try again.');

/// In-memory [ProfileService] that records PATCH bodies and can fail on demand.
class FakeProfileService implements ProfileService {
  FakeProfileService({BotProfile? bot, UserSettings? settings})
      : bot = bot ??
            const BotProfile(id: 'c1', name: 'Mochi', bio: 'A small cloud cat.', personality: 'Playful'),
        settings = settings ?? const UserSettings(username: 'bun', email: 'bun@example.com');

  BotProfile bot;
  UserSettings settings;
  final botPatches = <Map<String, Object>>[];
  final settingsPatches = <Map<String, Object?>>[];
  ApiException? failNextUpdate;
  ApiException? failLoad;

  /// When set, getBotProfile waits for it (to observe the loading state).
  Future<void>? botGate;

  ChibiLook look = ChibiLook.standard;
  final savedLooks = <ChibiLook>[];
  ApiException? failAppearanceLoad;

  /// When set, saveAppearance waits for it (to observe the saving state).
  Completer<void>? saveGate;

  /// What getChatHistory returns (the server's saved chat).
  List<ChatMessage> history = [];
  ApiException? failHistoryLoad;
  int historyLoads = 0;

  @override
  Future<List<ChatMessage>> getChatHistory() async {
    historyLoads++;
    if (failHistoryLoad != null) throw failHistoryLoad!;
    return history;
  }

  @override
  Future<ChibiLook> getAppearance() async {
    if (failAppearanceLoad != null) throw failAppearanceLoad!;
    return look;
  }

  @override
  Future<ChibiLook> saveAppearance(ChibiLook look) async {
    savedLooks.add(look);
    if (saveGate != null) await saveGate!.future;
    await Future<void>.delayed(const Duration(milliseconds: 5));
    _maybeFail();
    return this.look = look;
  }

  @override
  Future<BotProfile> getBotProfile() async {
    if (botGate != null) await botGate;
    if (failLoad != null) throw failLoad!;
    return bot;
  }

  @override
  Future<BotProfile> updateBotProfile(Map<String, Object> changes) async {
    await Future<void>.delayed(const Duration(milliseconds: 5));
    botPatches.add(changes);
    _maybeFail();
    final offline = OfflineProfileService(bot: bot);
    return bot = await offline.updateBotProfile(changes);
  }

  @override
  Future<UserSettings> getSettings() async {
    if (failLoad != null) throw failLoad!;
    return settings;
  }

  @override
  Future<UserSettings> updateSettings(Map<String, Object?> changes) async {
    await Future<void>.delayed(const Duration(milliseconds: 5));
    settingsPatches.add(changes);
    _maybeFail();
    final offline = OfflineProfileService(bot: bot, settings: settings);
    return settings = await offline.updateSettings(changes);
  }

  void _maybeFail() {
    final e = failNextUpdate;
    if (e != null) {
      failNextUpdate = null;
      throw e;
    }
  }
}

/// Records calls; answers like the backend.
class FakeAuthService implements AuthService {
  final calls = <String>[];
  ApiException? failNext;
  int _sessions = 0;
  String? lastDeletePassword;
  final pushTokens = <String>{};

  static const user = AccountUser(id: 'u1', username: 'bun', email: 'bun@example.com');

  SignInResult _session() => SignInResult(token: 'token-${++_sessions}', user: user);

  Future<void> _call(String name) async {
    calls.add(name);
    await Future<void>.delayed(const Duration(milliseconds: 5));
    final e = failNext;
    if (e != null) {
      failNext = null;
      throw e;
    }
  }

  @override
  Future<SignInResult> register({required String username, required String email, required String password}) async {
    await _call('register');
    return _session();
  }

  @override
  Future<SignInResult> login({required String identifier, required String password}) async {
    await _call('login');
    return _session();
  }

  @override
  Future<void> logout() => _call('logout');

  @override
  Future<AccountUser> me() async {
    await _call('me');
    return user;
  }

  @override
  Future<String> changeEmail({required String newEmail, required String currentPassword}) async {
    await _call('changeEmail');
    return newEmail.trim().toLowerCase();
  }

  @override
  Future<SignInResult> changePassword({
    required String currentPassword,
    required String newPassword,
    required String confirmNewPassword,
  }) async {
    await _call('changePassword');
    return _session();
  }

  @override
  Future<void> deleteAccount({required String password}) async {
    lastDeletePassword = password;
    await _call('deleteAccount');
  }

  @override
  Future<void> registerPushToken(String token, {required String platform}) async {
    await _call('registerPushToken');
    pushTokens.add(token);
  }

  @override
  Future<void> removePushToken(String token) async {
    await _call('removePushToken');
    pushTokens.remove(token);
  }
}
