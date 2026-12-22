import 'dart:async';

import 'package:flutter/material.dart';

import '../models/bot_profile.dart';
import '../models/chibi.dart';
import '../services/api_client.dart';
import '../services/profile_service.dart';
import '../theme/app_theme.dart';
import '../widgets/profile/profile_widgets.dart';

/// Edits the companion's identity: name, gender, bio and personality.
///
/// What is saved here is what the companion becomes: the backend reads the
/// saved profile for every message, so the next reply already uses it.
class BotProfilePage extends StatefulWidget {
  const BotProfilePage({super.key, required this.service, this.onSaved, this.face});

  /// The companion's saved look: its face is the profile picture until a
  /// picture is uploaded (an uploaded one always wins).
  final ChibiLook? face;

  final ProfileService service;

  /// Called with the profile after each successful save.
  final ValueChanged<BotProfile>? onSaved;

  @override
  State<BotProfilePage> createState() => _BotProfilePageState();
}

class _BotProfilePageState extends State<BotProfilePage> {
  final _name = TextEditingController();
  final _bio = TextEditingController();
  final _personality = TextEditingController();

  /// The last saved (or loaded) profile; null until loaded.
  BotProfile? _saved;
  Gender _gender = Gender.unspecified;
  String? _loadError;
  bool _saving = false;
  Map<String, String> _fieldErrors = const {};

  @override
  void initState() {
    super.initState();
    for (final c in [_name, _bio, _personality]) {
      c.addListener(_onEdited);
    }
    unawaited(_load());
  }

  @override
  void dispose() {
    _name.dispose();
    _bio.dispose();
    _personality.dispose();
    super.dispose();
  }

  void _onEdited() {
    if (mounted) setState(() {});
  }

  Future<void> _load() async {
    setState(() => _loadError = null);
    try {
      final profile = await widget.service.getBotProfile();
      if (!mounted) return;
      setState(() {
        _saved = profile;
        _name.text = profile.name;
        _bio.text = profile.bio;
        _personality.text = profile.personality;
        _gender = profile.gender;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _loadError = e.message);
    }
  }

  BotProfile? get _edited => _saved?.copyWith(
        name: _name.text.trim(),
        gender: _gender,
        bio: _bio.text,
        personality: _personality.text,
      );

  bool get _dirty {
    final saved = _saved;
    final edited = _edited;
    return saved != null && edited != null && edited.changesFrom(saved).isNotEmpty;
  }

  String? get _nameError {
    if (_fieldErrors['name'] != null) return _fieldErrors['name'];
    return _saved != null && _name.text.trim().isEmpty ? 'Give your companion a name' : null;
  }

  Future<void> _save() async {
    final saved = _saved;
    final edited = _edited;
    if (_saving || saved == null || edited == null || _nameError != null) return;
    final changes = edited.changesFrom(saved);
    if (changes.isEmpty) return;

    setState(() {
      _saving = true;
      _fieldErrors = const {};
    });
    try {
      final result = await widget.service.updateBotProfile(changes);
      if (!mounted) return;
      setState(() => _saved = result);
      widget.onSaved?.call(result);
      showProfileSnack(context, 'Saved. ${result.name} will use this from the next message.');
    } on ApiException catch (e) {
      if (!mounted) return;
      // The typed text stays in the fields so nothing is lost.
      setState(() => _fieldErrors = e.fieldErrors);
      showProfileSnack(context, e.fieldErrors.isNotEmpty ? 'Please check the highlighted fields.' : e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _pickGender() async {
    FocusScope.of(context).unfocus();
    final p = MobPetPalette.of(context);
    final picked = await showModalBottomSheet<Gender>(
      context: context,
      builder: (context) => SafeArea(
        child: RadioGroup<Gender>(
          groupValue: _gender,
          onChanged: (g) => Navigator.pop(context, g),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text('Gender',
                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: p.profileAccent)),
              ),
              for (final g in Gender.values)
                RadioListTile<Gender>(
                  key: ValueKey('gender-${g.apiValue}'),
                  value: g,
                  activeColor: p.profileAccent,
                  title: Text(g.label, style: TextStyle(color: p.fieldText)),
                ),
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    );
    if (picked != null && mounted) setState(() => _gender = picked);
  }

  @override
  Widget build(BuildContext context) {
    final loaded = _saved != null;
    return PopScope(
      canPop: !_dirty || _saving,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        if (await confirmDiscardChanges(context) && context.mounted) {
          Navigator.of(context).pop();
        }
      },
      child: ProfileScaffold(
        title: 'Bot Profile',
        action: loaded
            ? SaveButton(enabled: _dirty && _nameError == null, saving: _saving, onPressed: _save)
            : null,
        child: !loaded
            ? ProfileLoadState(error: _loadError, onRetry: _load)
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SizedBox(height: 8),
                  ProfileAvatar(
                    semanticLabel: '${_name.text} profile picture',
                    image: _saved?.avatarUrl == null ? null : NetworkImage(_saved!.avatarUrl!),
                    face: widget.face,
                    onTap: () => showProfileSnack(
                      context,
                      widget.face == null
                          ? 'Profile pictures are coming soon.'
                          : "This is ${_name.text}'s face from the Wardrobe. Uploading your own picture is coming soon.",
                    ),
                  ),
                  const SizedBox(height: 28),
                  ProfileTextField(
                    label: 'Character Name',
                    fieldKey: const ValueKey('bot-name'),
                    controller: _name,
                    maxLength: BotProfileLimits.name,
                    textCapitalization: TextCapitalization.words,
                    errorText: _nameError,
                  ),
                  const SizedBox(height: ProfileMetrics.fieldGap),
                  ProfileSelectField(
                    label: 'Gender',
                    fieldKey: const ValueKey('bot-gender'),
                    value: _gender.label,
                    onTap: _pickGender,
                    errorText: _fieldErrors['gender'],
                  ),
                  const SizedBox(height: ProfileMetrics.fieldGap),
                  ProfileTextField(
                    label: 'Bio',
                    fieldKey: const ValueKey('bot-bio'),
                    controller: _bio,
                    maxLength: BotProfileLimits.bio,
                    lines: 6,
                    showCounter: true,
                    hintText: 'Who is your companion? Where do they come from?',
                    errorText: _fieldErrors['bio'],
                  ),
                  const SizedBox(height: ProfileMetrics.fieldGap),
                  ProfileTextField(
                    label: 'Personality',
                    fieldKey: const ValueKey('bot-personality'),
                    controller: _personality,
                    maxLength: BotProfileLimits.personality,
                    lines: 5,
                    showCounter: true,
                    hintText: 'How do they talk and behave? e.g. shy, soft-spoken, loves puns',
                    errorText: _fieldErrors['personality'],
                  ),
                ],
              ),
      ),
    );
  }
}
