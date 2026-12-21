import 'dart:async';

import 'package:flutter/foundation.dart';

import '../services/api_client.dart';
import '../services/auth_service.dart';
import '../services/chat_log.dart';
import '../services/local_store.dart';

enum SessionStatus {
  /// Reading the stored token at startup.
  restoring,
  signedOut,
  signedIn,
}

/// Who is signed in. Holds the session token in memory (and in secure
/// storage), and is the one place that ends a session: sign-out, an expired
/// or revoked session (any 401), or a deleted account.
class SessionController extends ChangeNotifier {
  SessionController({required this._store});

  final LocalStore _store;

  /// Set right after construction (the API client needs [token] first).
  late AuthService auth;

  /// Run before the server session is revoked (e.g. unregister the push
  /// token while the session can still authenticate that call).
  final List<Future<void> Function()> _beforeSignOut = [];

  SessionStatus _status = SessionStatus.restoring;
  String? _token;
  AccountUser? _user;
  String? _notice;
  int _generation = 0;

  SessionStatus get status => _status;

  /// Changes when a different sign-in starts (not on a password change), so
  /// screens holding per-account state can start fresh.
  int get generation => _generation;
  String? get token => _token;
  AccountUser? get user => _user;

  /// Why the user was signed out, when it was not their own choice.
  String? get notice => _notice;

  void addBeforeSignOut(Future<void> Function() hook) => _beforeSignOut.add(hook);
  void removeBeforeSignOut(Future<void> Function() hook) => _beforeSignOut.remove(hook);

  /// Startup: a stored token counts as signed in right away (the app works
  /// offline); the server's verdict arrives through [me] or any 401.
  Future<void> restore() async {
    _token = await _store.read(LocalKeys.sessionToken);
    _setStatus(_token == null ? SessionStatus.signedOut : SessionStatus.signedIn);
    if (_token != null) {
      unawaited(auth.me().then((u) {
        _user = u;
        notifyListeners();
      }).catchError((Object e) {
        // 401 already ended the session via handleUnauthorized; offline is fine.
      }));
    }
  }

  Future<void> signIn({required String identifier, required String password}) async =>
      _adopt(await auth.login(identifier: identifier, password: password));

  Future<void> register({required String username, required String email, required String password}) async =>
      _adopt(await auth.register(username: username, email: email, password: password));

  /// After a password change: the old session is gone, this is the new one.
  Future<void> replaceSession(SignInResult result) => _adopt(result, sameAccount: true);

  void updateEmail(String email) {
    final u = _user;
    if (u != null) {
      _user = AccountUser(id: u.id, username: u.username, email: email);
      notifyListeners();
    }
  }

  /// User-chosen sign-out: revoke the server session, then forget it here.
  /// Local data is cleared even if the server cannot be reached.
  Future<void> signOut() async {
    for (final hook in List.of(_beforeSignOut)) {
      try {
        await hook();
      } on Object catch (e) {
        chatLog('signout_hook_failed', {'error': e.runtimeType.toString()});
      }
    }
    try {
      await auth.logout();
    } on ApiException catch (e) {
      // Offline or already expired: the token is dropped locally anyway and
      // expires on the server by itself.
      chatLog('logout_failed', {'code': e.code});
    }
    await _clear(null);
  }

  /// The account was deleted on the server (its sessions are already revoked).
  Future<void> accountDeleted() => _clear('Your account was deleted.');

  /// Any authenticated call answered 401: the session expired or was revoked
  /// (password changed elsewhere, account deleted elsewhere).
  void handleUnauthorized() {
    if (_status != SessionStatus.signedIn) return;
    unawaited(_clear('Your session ended. Please sign in again.'));
  }

  Future<void> _adopt(SignInResult result, {bool sameAccount = false}) async {
    if (!sameAccount) _generation++;
    _token = result.token;
    _user = result.user;
    _notice = null;
    await _store.write(LocalKeys.sessionToken, result.token);
    _setStatus(SessionStatus.signedIn, force: true);
  }

  Future<void> _clear(String? notice) async {
    _token = null;
    _user = null;
    _notice = notice;
    await _store.delete(LocalKeys.sessionToken);
    _setStatus(SessionStatus.signedOut, force: true);
  }

  void _setStatus(SessionStatus status, {bool force = false}) {
    if (_status == status && !force) return;
    _status = status;
    notifyListeners();
  }
}
