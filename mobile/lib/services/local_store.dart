import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Small key/value storage on the device: the session token and the cached
/// appearance preference. Injectable so tests never touch the platform.
abstract interface class LocalStore {
  Future<String?> read(String key);
  Future<void> write(String key, String value);
  Future<void> delete(String key);
}

/// Android Keystore / iOS Keychain backed. The session token lives here,
/// never in plain shared preferences.
class SecureLocalStore implements LocalStore {
  SecureLocalStore([FlutterSecureStorage? storage])
      : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  @override
  Future<String?> read(String key) async {
    try {
      return await _storage.read(key: key);
    } on Object {
      // A corrupted keystore entry must not crash the app: treat as absent.
      return null;
    }
  }

  @override
  Future<void> write(String key, String value) =>
      _storage.write(key: key, value: value);

  @override
  Future<void> delete(String key) => _storage.delete(key: key);
}

class MemoryLocalStore implements LocalStore {
  MemoryLocalStore([Map<String, String>? initial]) : values = {...?initial};

  final Map<String, String> values;

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async => values[key] = value;

  @override
  Future<void> delete(String key) async => values.remove(key);
}

/// Keys used in [LocalStore].
abstract final class LocalKeys {
  static const sessionToken = 'mobpet.session_token';
  static const appearance = 'mobpet.appearance';
}
