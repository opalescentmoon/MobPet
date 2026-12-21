import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';

import 'chat_log.dart';

/// The device side of push notifications (Firebase Cloud Messaging).
///
/// The app's Notifications switch is a preference stored on the server; the
/// operating system's permission is separate. Both must allow it before the
/// inactivity notification can appear. This service handles the OS side:
/// asking for permission, the device token and its refreshes, and taps.
abstract interface class PushNotificationService {
  /// False when Firebase is not configured for this build.
  bool get isAvailable;

  /// Sets up listeners. [onToken] gets the token now and whenever it rotates;
  /// [onOpened] runs when the user taps a notification (including the one
  /// that launched the app).
  Future<void> start({
    required Future<void> Function(String token) onToken,
    required void Function(Map<String, String> data) onOpened,
  });

  /// Asks the OS (Android 13+ / iOS shows a dialog). True when allowed.
  Future<bool> requestPermission();

  /// True when the OS currently allows notifications. Never prompts.
  Future<bool> hasPermission();

  Future<String?> token();

  /// Forgets this device's token locally (after sign-out).
  Future<void> deleteToken();

  /// "android" or "ios", as the backend expects.
  String get platform;
}

/// Used when no Firebase config was given: push is off, everything else works.
class DisabledPushNotificationService implements PushNotificationService {
  const DisabledPushNotificationService();

  @override
  bool get isAvailable => false;
  @override
  Future<void> start({
    required Future<void> Function(String token) onToken,
    required void Function(Map<String, String> data) onOpened,
  }) async {}
  @override
  Future<bool> requestPermission() async => false;
  @override
  Future<bool> hasPermission() async => false;
  @override
  Future<String?> token() async => null;
  @override
  Future<void> deleteToken() async {}
  @override
  String get platform => 'android';
}

/// Public Firebase app config (not secrets: they identify the app, the
/// server's service account is what can send). Given at build time:
///
///   flutter run --dart-define=FIREBASE_API_KEY=... \
///     --dart-define=FIREBASE_APP_ID=... \
///     --dart-define=FIREBASE_MESSAGING_SENDER_ID=... \
///     --dart-define=FIREBASE_PROJECT_ID=...
class FirebaseConfig {
  const FirebaseConfig({
    required this.apiKey,
    required this.appId,
    required this.messagingSenderId,
    required this.projectId,
  });

  static const fromEnvironment = FirebaseConfig(
    apiKey: String.fromEnvironment('FIREBASE_API_KEY'),
    appId: String.fromEnvironment('FIREBASE_APP_ID'),
    messagingSenderId: String.fromEnvironment('FIREBASE_MESSAGING_SENDER_ID'),
    projectId: String.fromEnvironment('FIREBASE_PROJECT_ID'),
  );

  final String apiKey;
  final String appId;
  final String messagingSenderId;
  final String projectId;

  bool get isComplete =>
      [apiKey, appId, messagingSenderId, projectId].every((v) => v.isNotEmpty);

  FirebaseOptions toOptions() => FirebaseOptions(
        apiKey: apiKey,
        appId: appId,
        messagingSenderId: messagingSenderId,
        projectId: projectId,
      );
}

/// Uses FCM registration tokens (`getToken` / `onTokenRefresh`), which the
/// backend sends to with the HTTP v1 API's `message.token`. firebase_messaging
/// 17 marks them deprecated in favour of Installation-ID registration, which
/// needs an opt-in manifest flag and a different send target; the token API
/// is still the default and fully supported by FCM.
// ignore_for_file: deprecated_member_use
class FirebasePushNotificationService implements PushNotificationService {
  FirebasePushNotificationService._();

  /// Initialises Firebase, or returns the disabled service when the build has
  /// no Firebase config or initialisation fails.
  static Future<PushNotificationService> create(FirebaseConfig config) async {
    if (!config.isComplete) {
      chatLog('push', {'status': 'disabled', 'reason': 'no Firebase config'});
      return const DisabledPushNotificationService();
    }
    try {
      await Firebase.initializeApp(options: config.toOptions());
      return FirebasePushNotificationService._();
    } on Object catch (e) {
      chatLog('push', {'status': 'disabled', 'reason': e.runtimeType.toString()});
      return const DisabledPushNotificationService();
    }
  }

  FirebaseMessaging get _messaging => FirebaseMessaging.instance;
  StreamSubscription<String>? _tokenSub;
  StreamSubscription<RemoteMessage>? _openSub;

  @override
  bool get isAvailable => true;

  @override
  String get platform => defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';

  @override
  Future<void> start({
    required Future<void> Function(String token) onToken,
    required void Function(Map<String, String> data) onOpened,
  }) async {
    await _tokenSub?.cancel();
    await _openSub?.cancel();
    _tokenSub = _messaging.onTokenRefresh.listen((t) => unawaited(onToken(t)));
    _openSub = FirebaseMessaging.onMessageOpenedApp
        .listen((m) => onOpened(_stringData(m.data)));
    final initial = await _messaging.getInitialMessage();
    if (initial != null) onOpened(_stringData(initial.data));
  }

  @override
  Future<bool> requestPermission() async {
    final settings = await _messaging.requestPermission();
    return _allowed(settings.authorizationStatus);
  }

  @override
  Future<bool> hasPermission() async =>
      _allowed((await _messaging.getNotificationSettings()).authorizationStatus);

  @override
  Future<String?> token() async {
    try {
      return await _messaging.getToken();
    } on Object {
      return null; // e.g. no Play services, or offline at first launch.
    }
  }

  @override
  Future<void> deleteToken() async {
    try {
      await _messaging.deleteToken();
    } on Object {
      // Best effort: the server already removed it with the session.
    }
  }

  static bool _allowed(AuthorizationStatus s) =>
      s == AuthorizationStatus.authorized || s == AuthorizationStatus.provisional;

  static Map<String, String> _stringData(Map<String, dynamic> data) =>
      data.map((k, v) => MapEntry(k, '$v'));
}
