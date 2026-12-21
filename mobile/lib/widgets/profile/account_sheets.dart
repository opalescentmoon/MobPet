import 'package:flutter/material.dart';

import '../../services/api_client.dart';
import '../../services/auth_service.dart';
import '../../services/validators.dart';
import '../../theme/app_theme.dart';
import 'profile_widgets.dart';

/// Bottom sheet frame for an account form: title, explanation, fields, and a
/// primary button that shows progress and can't be pressed twice. Stays
/// above the keyboard.
class _AccountSheet extends StatelessWidget {
  const _AccountSheet({
    required this.title,
    required this.children,
    required this.actionLabel,
    required this.onAction,
    required this.busy,
    this.message,
    this.error,
    this.danger = false,
  });

  final String title;
  final String? message;
  final List<Widget> children;
  final String actionLabel;
  final VoidCallback? onAction;
  final bool busy;
  final String? error;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(title,
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: danger ? p.danger : p.profileAccent)),
              if (message != null) ...[
                const SizedBox(height: 8),
                Text(message!, style: TextStyle(fontSize: 14.5, height: 1.4, color: p.fieldText)),
              ],
              const SizedBox(height: 18),
              ...children,
              if (error != null) ...[
                const SizedBox(height: 12),
                Text(error!, style: TextStyle(fontSize: 13.5, color: p.danger)),
              ],
              const SizedBox(height: 20),
              FilledButton(
                key: const ValueKey('account-sheet-submit'),
                onPressed: busy ? null : onAction,
                style: danger
                    ? FilledButton.styleFrom(backgroundColor: p.danger, foregroundColor: p.onAvatarPlaceholder)
                    : null,
                child: busy
                    ? SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(strokeWidth: 2.5, color: p.onAvatarPlaceholder))
                    : Text(actionLabel),
              ),
              TextButton(
                onPressed: busy ? null : () => Navigator.pop(context),
                child: const Text('Cancel'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

Future<T?> _showSheet<T>(BuildContext context, Widget sheet) => showModalBottomSheet<T>(
      context: context,
      isScrollControlled: true,
      builder: (_) => sheet,
    );

// --- Change email -------------------------------------------------------------

/// Returns the new (stored, lower-case) email, or null when cancelled.
Future<String?> showChangeEmailSheet(BuildContext context, {required AuthService auth, required String currentEmail}) =>
    _showSheet<String>(context, _ChangeEmailSheet(auth: auth, currentEmail: currentEmail));

class _ChangeEmailSheet extends StatefulWidget {
  const _ChangeEmailSheet({required this.auth, required this.currentEmail});

  final AuthService auth;
  final String currentEmail;

  @override
  State<_ChangeEmailSheet> createState() => _ChangeEmailSheetState();
}

class _ChangeEmailSheetState extends State<_ChangeEmailSheet> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  bool _submitted = false;
  String? _error;
  Map<String, String> _fieldErrors = const {};

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  String? get _emailError {
    if (_fieldErrors['newEmail'] != null) return _fieldErrors['newEmail'];
    if (!_submitted) return null;
    final e = Validators.email(_email.text);
    if (e != null) return e;
    return _email.text.trim().toLowerCase() == widget.currentEmail ? 'That is already your email' : null;
  }

  String? get _passwordError => _submitted ? Validators.required(_password.text, 'Enter your current password') : null;

  Future<void> _submit() async {
    setState(() {
      _submitted = true;
      _error = null;
      _fieldErrors = const {};
    });
    if (_emailError != null || _passwordError != null) return;
    setState(() => _busy = true);
    try {
      final email = await widget.auth.changeEmail(newEmail: _email.text.trim(), currentPassword: _password.text);
      if (mounted) Navigator.pop(context, email);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.fieldErrors.isEmpty ? e.message : null;
          _fieldErrors = e.fieldErrors;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => _AccountSheet(
        title: 'Change Email',
        message: 'Your current email is ${widget.currentEmail}. Enter your password to confirm it\'s you.',
        actionLabel: 'Change Email',
        busy: _busy,
        error: _error,
        onAction: _submit,
        children: [
          ProfileTextField(
            label: 'New Email',
            fieldKey: const ValueKey('new-email'),
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            textCapitalization: TextCapitalization.none,
            autofillHints: const [AutofillHints.email],
            errorText: _emailError,
          ),
          const SizedBox(height: 14),
          ProfileTextField(
            label: 'Current Password',
            fieldKey: const ValueKey('email-current-password'),
            controller: _password,
            obscureText: true,
            textCapitalization: TextCapitalization.none,
            autofillHints: const [AutofillHints.password],
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => _submit(),
            errorText: _passwordError ?? _fieldErrors['currentPassword'],
          ),
        ],
      );
}

// --- Change password ------------------------------------------------------------

/// Returns the new session (every other session ended), or null when cancelled.
Future<SignInResult?> showChangePasswordSheet(BuildContext context, {required AuthService auth}) =>
    _showSheet<SignInResult>(context, _ChangePasswordSheet(auth: auth));

class _ChangePasswordSheet extends StatefulWidget {
  const _ChangePasswordSheet({required this.auth});

  final AuthService auth;

  @override
  State<_ChangePasswordSheet> createState() => _ChangePasswordSheetState();
}

class _ChangePasswordSheetState extends State<_ChangePasswordSheet> {
  final _current = TextEditingController();
  final _next = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  bool _submitted = false;
  String? _error;
  Map<String, String> _fieldErrors = const {};

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    _confirm.dispose();
    super.dispose();
  }

  String? _check(String field) {
    if (_fieldErrors[field] != null) return _fieldErrors[field];
    if (!_submitted) return null;
    return switch (field) {
      'currentPassword' => Validators.required(_current.text, 'Enter your current password'),
      'newPassword' => Validators.newPassword(_next.text) ??
          (_next.text == _current.text ? 'Choose a password different from the current one' : null),
      _ => Validators.confirmation(_confirm.text, _next.text),
    };
  }

  Future<void> _submit() async {
    setState(() {
      _submitted = true;
      _error = null;
      _fieldErrors = const {};
    });
    if (['currentPassword', 'newPassword', 'confirmNewPassword'].any((f) => _check(f) != null)) return;
    setState(() => _busy = true);
    try {
      final result = await widget.auth.changePassword(
        currentPassword: _current.text,
        newPassword: _next.text,
        confirmNewPassword: _confirm.text,
      );
      if (mounted) Navigator.pop(context, result);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.fieldErrors.isEmpty ? e.message : null;
          _fieldErrors = e.fieldErrors;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => _AccountSheet(
        title: 'Change Password',
        message: 'You will stay signed in here. Other devices will be signed out.',
        actionLabel: 'Change Password',
        busy: _busy,
        error: _error,
        onAction: _submit,
        children: [
          ProfileTextField(
            label: 'Current Password',
            fieldKey: const ValueKey('current-password'),
            controller: _current,
            obscureText: true,
            textCapitalization: TextCapitalization.none,
            autofillHints: const [AutofillHints.password],
            errorText: _check('currentPassword'),
          ),
          const SizedBox(height: 14),
          ProfileTextField(
            label: 'New Password',
            fieldKey: const ValueKey('new-password'),
            controller: _next,
            obscureText: true,
            textCapitalization: TextCapitalization.none,
            autofillHints: const [AutofillHints.newPassword],
            hintText: 'At least 8 characters, a letter and a number',
            errorText: _check('newPassword'),
          ),
          const SizedBox(height: 14),
          ProfileTextField(
            label: 'Confirm New Password',
            fieldKey: const ValueKey('confirm-password'),
            controller: _confirm,
            obscureText: true,
            textCapitalization: TextCapitalization.none,
            autofillHints: const [AutofillHints.newPassword],
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => _submit(),
            errorText: _check('confirmNewPassword'),
          ),
        ],
      );
}

// --- Delete account ---------------------------------------------------------------

/// The word typed to confirm (must match the backend's DELETE_CONFIRMATION).
const deleteConfirmationWord = 'DELETE';

/// Returns true once the account was deleted on the server.
Future<bool> showDeleteAccountSheet(BuildContext context, {required AuthService auth}) async =>
    await _showSheet<bool>(context, _DeleteAccountSheet(auth: auth)) ?? false;

class _DeleteAccountSheet extends StatefulWidget {
  const _DeleteAccountSheet({required this.auth});

  final AuthService auth;

  @override
  State<_DeleteAccountSheet> createState() => _DeleteAccountSheetState();
}

class _DeleteAccountSheetState extends State<_DeleteAccountSheet> {
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _confirm.addListener(() => setState(() {}));
    _password.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  bool get _ready => _confirm.text.trim() == deleteConfirmationWord && _password.text.isNotEmpty;

  Future<void> _submit() async {
    if (!_ready) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.auth.deleteAccount(password: _password.text);
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => _AccountSheet(
        title: 'Delete Account',
        danger: true,
        message: 'This signs you out on every device and closes your account. '
            'You will not be able to sign in again, your companion will stop sending you '
            'messages, and this username and email cannot be used for a new account. '
            'Type $deleteConfirmationWord and your password to confirm.',
        actionLabel: 'Delete My Account',
        busy: _busy,
        error: _error,
        onAction: _ready ? _submit : null,
        children: [
          ProfileTextField(
            label: 'Type $deleteConfirmationWord to confirm',
            fieldKey: const ValueKey('delete-confirmation'),
            controller: _confirm,
            textCapitalization: TextCapitalization.characters,
          ),
          const SizedBox(height: 14),
          ProfileTextField(
            label: 'Password',
            fieldKey: const ValueKey('delete-password'),
            controller: _password,
            obscureText: true,
            textCapitalization: TextCapitalization.none,
            autofillHints: const [AutofillHints.password],
            textInputAction: TextInputAction.done,
          ),
        ],
      );
}

// --- Sign out ---------------------------------------------------------------------

Future<bool> confirmSignOut(BuildContext context) async =>
    await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Sign out?'),
        content: const Text('You can sign back in any time with your username or email.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          TextButton(
            key: const ValueKey('confirm-sign-out'),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Sign Out'),
          ),
        ],
      ),
    ) ??
    false;
