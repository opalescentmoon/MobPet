import 'dart:async';

import 'package:flutter/material.dart';

import '../controllers/appearance_controller.dart';
import '../controllers/push_coordinator.dart';
import '../controllers/session_controller.dart';
import '../models/appearance.dart';
import '../models/user_settings.dart';
import '../services/api_client.dart';
import '../services/auth_service.dart';
import '../services/profile_service.dart';
import '../services/validators.dart';
import '../theme/app_theme.dart';
import '../widgets/profile/account_sheets.dart';
import '../widgets/profile/profile_widgets.dart';

/// The user's own profile (nickname, birthday), preferences (notifications,
/// appearance), account management and sign-out.
///
/// Without [auth] and [session] (the offline preview, no backend) the
/// account actions are shown disabled and there is no Sign Out: there is no
/// account to act on.
class UserSettingsPage extends StatefulWidget {
  const UserSettingsPage({
    super.key,
    required this.profile,
    required this.appearance,
    this.auth,
    this.session,
    this.push,
    this.companionName = 'your companion',
    this.onChanged,
    this.today,
  });

  final ProfileService profile;
  final AppearanceController appearance;
  final AuthService? auth;
  final SessionController? session;
  final PushCoordinator? push;

  /// For the Notifications description.
  final String companionName;
  final ValueChanged<UserSettings>? onChanged;

  /// Overrides "today" for the birthday picker (tests).
  final CalendarDate? today;

  @override
  State<UserSettingsPage> createState() => _UserSettingsPageState();
}

class _UserSettingsPageState extends State<UserSettingsPage> {
  final _nickname = TextEditingController();

  UserSettings? _saved;
  CalendarDate? _birthday;
  String? _loadError;
  bool _saving = false;
  bool _savingNotifications = false;
  Map<String, String> _fieldErrors = const {};

  bool get _online => widget.auth != null && widget.session != null;

  @override
  void initState() {
    super.initState();
    _nickname.addListener(() {
      if (mounted) setState(() {});
    });
    unawaited(_load());
  }

  @override
  void dispose() {
    _nickname.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loadError = null);
    try {
      final settings = await widget.profile.getSettings();
      if (!mounted) return;
      setState(() {
        _saved = settings;
        _nickname.text = settings.nickname ?? '';
        _birthday = settings.birthday;
      });
      // The theme is not applied from here: the chat screen applies the
      // account's theme once at sign-in, and after that the theme on screen
      // (widget.appearance) is the source of truth. Re-applying a value read
      // here could undo a change whose save is still on its way.
    } on ApiException catch (e) {
      if (mounted) setState(() => _loadError = e.message);
    }
  }

  String? get _nicknameValue => _nickname.text.trim().isEmpty ? null : _nickname.text.trim();

  bool get _dirty {
    final saved = _saved;
    return saved != null && (_nicknameValue != saved.nickname || _birthday != saved.birthday);
  }

  String? get _birthdayError =>
      _fieldErrors['birthday'] ?? Validators.birthday(_birthday, today: widget.today);

  void _apply(UserSettings settings) {
    setState(() => _saved = settings);
    widget.onChanged?.call(settings);
  }

  Future<void> _saveProfile() async {
    final saved = _saved;
    if (_saving || saved == null || !_dirty || _birthdayError != null) return;
    final changes = <String, Object?>{
      if (_nicknameValue != saved.nickname) 'nickname': _nicknameValue,
      if (_birthday != saved.birthday) 'birthday': _birthday?.toIso(),
    };
    setState(() {
      _saving = true;
      _fieldErrors = const {};
    });
    try {
      final result = await widget.profile.updateSettings(changes);
      if (!mounted) return;
      _apply(result);
      showProfileSnack(context, 'Saved.');
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _fieldErrors = e.fieldErrors);
      showProfileSnack(context, e.fieldErrors.isNotEmpty ? 'Please check the highlighted fields.' : e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _pickBirthday() async {
    FocusScope.of(context).unfocus();
    final today = (widget.today ?? CalendarDate.today()).toDateTime();
    final first = UserSettingsLimits.earliestBirthday.toDateTime();
    var initial = _birthday?.toDateTime() ?? DateTime(today.year - 20, today.month, 1);
    if (initial.isAfter(today)) initial = today;
    if (initial.isBefore(first)) initial = first;
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: first,
      lastDate: today, // No future dates.
      initialEntryMode: DatePickerEntryMode.calendar,
      helpText: 'Select your birthday',
    );
    if (picked != null && mounted) {
      setState(() => _birthday = CalendarDate.fromDateTime(picked));
    }
  }

  Future<void> _setNotifications(bool enabled) async {
    final saved = _saved;
    if (saved == null || _savingNotifications) return;
    setState(() {
      _savingNotifications = true;
      _saved = saved.copyWith(notificationsEnabled: enabled); // Optimistic.
    });
    try {
      final result = await widget.profile.updateSettings({'notificationsEnabled': enabled});
      if (!mounted) return;
      _apply(_saved!.copyWith(notificationsEnabled: result.notificationsEnabled));
      final osAllows = await widget.push?.preferenceChanged(enabled) ?? true;
      if (!mounted) return;
      if (!osAllows) {
        showProfileSnack(context,
            "Notifications are blocked for MobPet in your phone's settings. Allow them there to get messages.");
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _saved = saved); // Roll back.
      showProfileSnack(context, e.message);
    } finally {
      if (mounted) setState(() => _savingNotifications = false);
    }
  }

  Future<void> _pickAppearance() async {
    final p = MobPetPalette.of(context);
    final picked = await showModalBottomSheet<AppearancePreference>(
      context: context,
      builder: (context) => SafeArea(
        child: RadioGroup<AppearancePreference>(
          groupValue: widget.appearance.preference,
          onChanged: (a) => Navigator.pop(context, a),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text('Color Appearance',
                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: p.profileAccent)),
              ),
              for (final a in AppearancePreference.values)
                RadioListTile<AppearancePreference>(
                  key: ValueKey('appearance-${a.apiValue}'),
                  value: a,
                  activeColor: p.profileAccent,
                  title: Text(a.label, style: TextStyle(color: p.fieldText)),
                ),
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    );
    if (picked == null || !mounted) return;
    await widget.appearance.set(picked); // Applies at once, everywhere.
    try {
      final result = await widget.profile.updateSettings({'appearance': picked.apiValue});
      if (mounted) _apply(_saved!.copyWith(appearance: result.appearance));
    } on ApiException {
      if (mounted) showProfileSnack(context, 'Using ${picked.label} on this phone. It could not be saved to your account.');
    }
  }

  Future<void> _changeEmail() async {
    final saved = _saved;
    if (saved == null) return;
    final email = await showChangeEmailSheet(context, auth: widget.auth!, currentEmail: saved.email);
    if (email == null || !mounted) return;
    _apply(saved.copyWith(email: email));
    widget.session!.updateEmail(email);
    showProfileSnack(context, 'Your email is now $email.');
  }

  Future<void> _changePassword() async {
    final result = await showChangePasswordSheet(context, auth: widget.auth!);
    if (result == null || !mounted) return;
    await widget.session!.replaceSession(result);
    if (mounted) showProfileSnack(context, 'Password changed. Other devices were signed out.');
  }

  Future<void> _deleteAccount() async {
    final deleted = await showDeleteAccountSheet(context, auth: widget.auth!);
    // The app returns to the sign-in screen as the session ends.
    if (deleted) await widget.session!.accountDeleted();
  }

  Future<void> _signOut() async {
    if (await confirmSignOut(context)) await widget.session!.signOut();
  }

  @override
  Widget build(BuildContext context) {
    final saved = _saved;
    return PopScope(
      canPop: !_dirty || _saving,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        if (await confirmDiscardChanges(context) && context.mounted) Navigator.of(context).pop();
      },
      child: ProfileScaffold(
        title: 'User Settings',
        action: saved == null
            ? null
            : SaveButton(enabled: _dirty && _birthdayError == null, saving: _saving, onPressed: _saveProfile),
        child: saved == null ? ProfileLoadState(error: _loadError, onRetry: _load) : _content(saved),
      ),
    );
  }

  Widget _content(UserSettings saved) {
    final p = MobPetPalette.of(context);
    final pushAvailable = widget.push?.isAvailable ?? false;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 8),
        ProfileAvatar(
          semanticLabel: 'Your profile picture',
          onTap: () => showProfileSnack(context, 'Profile pictures are coming soon.'),
        ),
        const SizedBox(height: 28),
        ProfileTextField(
          label: 'Nickname',
          fieldKey: const ValueKey('user-nickname'),
          controller: _nickname,
          maxLength: UserSettingsLimits.nickname,
          hintText: 'What should ${widget.companionName} call you?',
          textCapitalization: TextCapitalization.words,
          textInputAction: TextInputAction.done,
          errorText: _fieldErrors['nickname'],
        ),
        const SizedBox(height: ProfileMetrics.fieldGap),
        ProfileSelectField(
          label: 'Birthday',
          fieldKey: const ValueKey('user-birthday'),
          value: _birthday?.format(),
          placeholder: 'Add your birthday',
          icon: Icons.calendar_month_rounded,
          onTap: _pickBirthday,
          onClear: () => setState(() => _birthday = null),
          errorText: _birthdayError,
        ),

        const SectionHeader('Preference'),
        SettingsCard(children: [
          SettingsTile(
            icon: Icons.notifications_rounded,
            title: 'Notifications',
            subtitle: pushAvailable || !_online
                ? 'A message from ${widget.companionName} if you have been away for 3 days'
                : 'Push notifications are not set up in this build',
            trailing: Switch(
              key: const ValueKey('notifications-switch'),
              value: saved.notificationsEnabled,
              onChanged: _savingNotifications ? null : _setNotifications,
            ),
          ),
          ListenableBuilder(
            listenable: widget.appearance,
            builder: (context, _) => SettingsTile(
              key: const ValueKey('appearance-tile'),
              icon: Icons.palette_rounded,
              title: 'Color Appearance',
              subtitle: widget.appearance.preference.label,
              onTap: _pickAppearance,
            ),
          ),
        ]),

        const SectionHeader('Account Management'),
        SettingsCard(children: [
          SettingsTile(
            key: const ValueKey('change-email'),
            icon: Icons.alternate_email_rounded,
            title: 'Change Email',
            subtitle: _online ? saved.email : 'Needs the MobPet server',
            enabled: _online,
            onTap: _changeEmail,
          ),
          SettingsTile(
            key: const ValueKey('change-password'),
            icon: Icons.lock_rounded,
            title: 'Change Password',
            enabled: _online,
            onTap: _changePassword,
          ),
          SettingsTile(
            key: const ValueKey('delete-account'),
            icon: Icons.delete_forever_rounded,
            title: 'Delete Account',
            danger: true,
            enabled: _online,
            onTap: _deleteAccount,
          ),
        ]),

        // Sign Out closes the page. In the offline preview there is no
        // account to sign out of, so it is shown disabled.
        const SizedBox(height: 36),
        Divider(color: p.profileAccent.withValues(alpha: 0.35), height: 1),
        const SizedBox(height: 16),
        Center(
          child: TextButton.icon(
            key: const ValueKey('sign-out'),
            onPressed: _online ? _signOut : null,
            icon: const Icon(Icons.logout_rounded),
            label: const Text('Sign Out'),
            style: TextButton.styleFrom(
              foregroundColor: p.profileAccent,
              disabledForegroundColor: p.profileAccent.withValues(alpha: 0.4),
              minimumSize: const Size(180, 52),
              textStyle: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
            ),
          ),
        ),
        if (!_online)
          Center(
            child: Text('Needs the MobPet server',
                style: TextStyle(fontSize: 12.5, color: p.textSecondary)),
          ),
      ],
    );
  }
}
