import 'dart:async';

import '../services/api_client.dart';
import '../services/auth_service.dart';
import '../services/chat_log.dart';
import '../services/push_notification_service.dart';

/// Connects the device's push token to the signed-in account.
///
/// - While signed in and the OS allows notifications, the current token is
///   registered with the backend, and again whenever it rotates.
/// - The OS permission prompt is shown only when the user wants
///   notifications (the Notifications preference is on).
/// - The Notifications preference itself lives on the server, which checks
///   it before every send; turning it off stops notifications even while the
///   token stays registered.
/// - On sign-out the token is removed from the account and from the device.
class PushCoordinator {
  PushCoordinator({
    required this._push,
    required this._auth,
    required this._openChat,
  });

  final PushNotificationService _push;
  final AuthService _auth;
  final void Function() _openChat;
  String? _registeredToken;

  bool get isAvailable => _push.isAvailable;

  /// After sign-in, once the user's settings are known.
  Future<void> activate({required bool notificationsEnabled}) async {
    if (!_push.isAvailable) return;
    await _push.start(
      onToken: _register,
      // Every MobPet notification leads back to the chat with the companion.
      onOpened: (_) => _openChat(),
    );
    final allowed = notificationsEnabled ? await _push.requestPermission() : await _push.hasPermission();
    if (allowed) await _registerCurrent();
  }

  /// The user switched Notifications. Returns false when they turned it on
  /// but the OS blocks notifications (the UI explains how to allow them).
  Future<bool> preferenceChanged(bool enabled) async {
    if (!enabled || !_push.isAvailable) return true;
    final allowed = await _push.requestPermission();
    if (allowed) await _registerCurrent();
    return allowed;
  }

  /// Before the session is revoked: the account forgets this device.
  Future<void> deactivate() async {
    final token = _registeredToken;
    _registeredToken = null;
    if (token != null) {
      try {
        await _auth.removePushToken(token);
      } on ApiException {
        // Revoking the session removes it on the server anyway.
      }
    }
    await _push.deleteToken();
  }

  Future<void> _registerCurrent() async {
    final token = await _push.token();
    if (token != null) await _register(token);
  }

  Future<void> _register(String token) async {
    if (token == _registeredToken) return;
    try {
      await _auth.registerPushToken(token, platform: _push.platform);
      _registeredToken = token;
    } on ApiException catch (e) {
      chatLog('push_register_failed', {'code': e.code});
    }
  }
}
