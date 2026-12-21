import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../controllers/session_controller.dart';
import '../services/api_client.dart';
import '../services/validators.dart';
import '../theme/app_theme.dart';
import '../widgets/profile/profile_widgets.dart';

/// Sign in with a username or email, or create an account. The entry screen
/// whenever nobody is signed in.
class SignInPage extends StatefulWidget {
  const SignInPage({super.key, required this.session});

  final SessionController session;

  @override
  State<SignInPage> createState() => _SignInPageState();
}

class _SignInPageState extends State<SignInPage> {
  final _identifier = TextEditingController();
  final _username = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();

  bool _register = false;
  bool _busy = false;
  bool _submitted = false;
  String? _error;
  Map<String, String> _fieldErrors = const {};

  @override
  void dispose() {
    for (final c in [_identifier, _username, _email, _password]) {
      c.dispose();
    }
    super.dispose();
  }

  String? _check(String field) {
    if (_fieldErrors[field] != null) return _fieldErrors[field];
    if (!_submitted) return null;
    return switch (field) {
      'identifier' => Validators.required(_identifier.text.trim(), 'Enter your username or email'),
      'username' => Validators.username(_username.text),
      'email' => Validators.email(_email.text),
      _ => _register ? Validators.newPassword(_password.text) : Validators.required(_password.text, 'Enter your password'),
    };
  }

  Future<void> _submit() async {
    setState(() {
      _submitted = true;
      _error = null;
      _fieldErrors = const {};
    });
    final fields = _register ? ['username', 'email', 'password'] : ['identifier', 'password'];
    if (fields.any((f) => _check(f) != null)) return;

    setState(() => _busy = true);
    try {
      if (_register) {
        await widget.session.register(
          username: _username.text.trim().toLowerCase(),
          email: _email.text.trim(),
          password: _password.text,
        );
      } else {
        await widget.session.signIn(identifier: _identifier.text.trim(), password: _password.text);
      }
      TextInput.finishAutofillContext();
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _fieldErrors = e.fieldErrors;
          _error = e.fieldErrors.isEmpty ? e.message : null;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _toggle() => setState(() {
        _register = !_register;
        _submitted = false;
        _error = null;
        _fieldErrors = const {};
      });

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final notice = widget.session.notice;
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: p.overlayStyle,
      child: Scaffold(
        backgroundColor: p.profileBackground,
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
              padding: const EdgeInsets.symmetric(horizontal: ProfileMetrics.horizontalPadding, vertical: 24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: ProfileMetrics.maxContentWidth),
                child: AutofillGroup(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Icon(Icons.pets_rounded, size: 64, color: p.profileAccent),
                      const SizedBox(height: 8),
                      Text('MobPet',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: p.profileAccent)),
                      const SizedBox(height: 4),
                      Text(_register ? 'Create your account' : 'Welcome back',
                          textAlign: TextAlign.center, style: TextStyle(fontSize: 15, color: p.fieldText)),
                      if (notice != null && !_register) ...[
                        const SizedBox(height: 16),
                        Text(notice, textAlign: TextAlign.center, style: TextStyle(color: p.danger, fontSize: 14)),
                      ],
                      const SizedBox(height: 28),
                      if (_register) ...[
                        ProfileTextField(
                          label: 'Username',
                          fieldKey: const ValueKey('signup-username'),
                          controller: _username,
                          textCapitalization: TextCapitalization.none,
                          autofillHints: const [AutofillHints.newUsername],
                          errorText: _check('username'),
                        ),
                        const SizedBox(height: 14),
                        ProfileTextField(
                          label: 'Email',
                          fieldKey: const ValueKey('signup-email'),
                          controller: _email,
                          keyboardType: TextInputType.emailAddress,
                          textCapitalization: TextCapitalization.none,
                          autofillHints: const [AutofillHints.email],
                          errorText: _check('email'),
                        ),
                      ] else
                        ProfileTextField(
                          label: 'Username or Email',
                          fieldKey: const ValueKey('signin-identifier'),
                          controller: _identifier,
                          keyboardType: TextInputType.emailAddress,
                          textCapitalization: TextCapitalization.none,
                          autofillHints: const [AutofillHints.username, AutofillHints.email],
                          errorText: _check('identifier'),
                        ),
                      const SizedBox(height: 14),
                      ProfileTextField(
                        label: 'Password',
                        fieldKey: const ValueKey('auth-password'),
                        controller: _password,
                        obscureText: true,
                        textCapitalization: TextCapitalization.none,
                        autofillHints: [_register ? AutofillHints.newPassword : AutofillHints.password],
                        textInputAction: TextInputAction.done,
                        hintText: _register ? 'At least 8 characters, a letter and a number' : null,
                        onSubmitted: (_) => _submit(),
                        errorText: _check('password'),
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: 14),
                        Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: p.danger, fontSize: 14)),
                      ],
                      const SizedBox(height: 24),
                      FilledButton(
                        key: const ValueKey('auth-submit'),
                        onPressed: _busy ? null : _submit,
                        child: _busy
                            ? SizedBox(
                                width: 22,
                                height: 22,
                                child: CircularProgressIndicator(strokeWidth: 2.5, color: p.onAvatarPlaceholder))
                            : Text(_register ? 'Create Account' : 'Sign In'),
                      ),
                      const SizedBox(height: 8),
                      TextButton(
                        onPressed: _busy ? null : _toggle,
                        child: Text(_register ? 'I already have an account' : 'Create an account'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
