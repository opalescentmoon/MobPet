import 'api_client.dart';

class AccountUser {
  const AccountUser({required this.id, required this.username, required this.email});

  factory AccountUser.fromJson(Map<String, dynamic> json) => AccountUser(
        id: json['id'] as String,
        username: json['username'] as String,
        email: json['email'] as String,
      );

  final String id;
  final String username;
  final String email;
}

/// A new session from register, sign-in or a password change.
class SignInResult {
  const SignInResult({required this.token, required this.user});

  factory SignInResult.fromJson(Object? data) {
    final json = data is Map<String, dynamic> ? data : const <String, dynamic>{};
    final token = json['token'];
    final user = json['user'];
    if (token is! String || user is! Map<String, dynamic>) {
      throw const ApiException(
          statusCode: 500,
          code: 'INVALID_RESPONSE',
          message: 'The server sent something unexpected. Please try again.');
    }
    return SignInResult(token: token, user: AccountUser.fromJson(user));
  }

  final String token;
  final AccountUser user;
}

/// Sign-in, sign-out and the Account Management actions. Every call that
/// changes something sensitive sends the current password again.
abstract interface class AuthService {
  Future<SignInResult> register({required String username, required String email, required String password});
  Future<SignInResult> login({required String identifier, required String password});

  /// Revokes the current session on the server.
  Future<void> logout();
  Future<AccountUser> me();

  /// Returns the stored (lower-case) email.
  Future<String> changeEmail({required String newEmail, required String currentPassword});

  /// Ends every session; the result is this device's new session.
  Future<SignInResult> changePassword({
    required String currentPassword,
    required String newPassword,
    required String confirmNewPassword,
  });

  Future<void> deleteAccount({required String password});

  Future<void> registerPushToken(String token, {required String platform});
  Future<void> removePushToken(String token);
}

class HttpAuthService implements AuthService {
  HttpAuthService(this._api);

  final ApiClient _api;

  @override
  Future<SignInResult> register({required String username, required String email, required String password}) async =>
      SignInResult.fromJson(await _api.post('/api/auth/register', {
        'username': username,
        'email': email,
        'password': password,
      }));

  @override
  Future<SignInResult> login({required String identifier, required String password}) async =>
      SignInResult.fromJson(await _api.post('/api/auth/login', {
        'identifier': identifier,
        'password': password,
      }));

  @override
  Future<void> logout() async => _api.post('/api/auth/logout');

  @override
  Future<AccountUser> me() async {
    final data = await _api.get('/api/me');
    return AccountUser.fromJson(data as Map<String, dynamic>);
  }

  @override
  Future<String> changeEmail({required String newEmail, required String currentPassword}) async {
    final data = await _api.post('/api/account/email', {
      'newEmail': newEmail,
      'currentPassword': currentPassword,
    });
    final user = (data as Map<String, dynamic>)['user'] as Map<String, dynamic>;
    return user['email'] as String;
  }

  @override
  Future<SignInResult> changePassword({
    required String currentPassword,
    required String newPassword,
    required String confirmNewPassword,
  }) async =>
      SignInResult.fromJson(await _api.post('/api/account/password', {
        'currentPassword': currentPassword,
        'newPassword': newPassword,
        'confirmNewPassword': confirmNewPassword,
      }));

  @override
  Future<void> deleteAccount({required String password}) async =>
      _api.post('/api/account/delete', {'password': password, 'confirmation': 'DELETE'});

  @override
  Future<void> registerPushToken(String token, {required String platform}) async =>
      _api.put('/api/me/push-token', {'token': token, 'platform': platform});

  @override
  Future<void> removePushToken(String token) async =>
      _api.delete('/api/me/push-token', {'token': token});
}
