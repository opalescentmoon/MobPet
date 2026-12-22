import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../models/chibi.dart';
import '../../theme/app_theme.dart';
import '../chibi/chibi_face.dart';

/// Shared building blocks of the Bot Profile and User Settings pages: a
/// messaging-app style profile layout with a back arrow, a large round
/// picture, and white rounded fields under muted rose labels.
abstract final class ProfileMetrics {
  static const double avatarSize = 144;
  static const double horizontalPadding = 24;
  static const double fieldRadius = 16;
  static const double labelGap = 6;
  static const double fieldGap = 18;

  /// Keeps content readable on tablets and in landscape.
  static const double maxContentWidth = 520;
}

/// Page frame: profile background, back arrow at the top left, an optional
/// action at the top right, scrollable content that keeps the focused field
/// above the keyboard, and the safe areas respected.
class ProfileScaffold extends StatelessWidget {
  const ProfileScaffold({
    super.key,
    required this.title,
    required this.child,
    this.action,
    this.onBack,
  });

  /// For screen readers; the design shows no visible title.
  final String title;
  final Widget child;

  /// e.g. a Save button.
  final Widget? action;

  /// Defaults to `Navigator.maybePop` (which honours `PopScope`).
  final VoidCallback? onBack;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: p.overlayStyle,
      child: Scaffold(
        backgroundColor: p.profileBackground,
        resizeToAvoidBottomInset: true,
        body: SafeArea(
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(4, 4, 8, 0),
                child: Row(
                  children: [
                    IconButton(
                      onPressed: onBack ?? () => Navigator.of(context).maybePop(),
                      icon: const Icon(Icons.arrow_back_rounded, size: 26),
                      color: p.profileAccent,
                      tooltip: 'Back',
                    ),
                    Expanded(
                      child: Semantics(header: true, label: title, child: const SizedBox(height: 48)),
                    ),
                    ?action,
                  ],
                ),
              ),
              Expanded(
                child: SingleChildScrollView(
                  keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
                  padding: const EdgeInsets.fromLTRB(
                      ProfileMetrics.horizontalPadding, 4, ProfileMetrics.horizontalPadding, 32),
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: ProfileMetrics.maxContentWidth),
                      child: child,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The large round profile picture: [image] if there is one, otherwise
/// [face] (the companion's chibi face), otherwise a person icon.
class ProfileAvatar extends StatelessWidget {
  const ProfileAvatar({super.key, this.image, this.face, this.onTap, this.semanticLabel = 'Profile picture'});

  final ImageProvider? image;

  /// The companion's saved look, drawn when there is no [image] (or it
  /// can't be loaded).
  final ChibiLook? face;
  final VoidCallback? onTap;
  final String semanticLabel;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final look = face;
    final fallback = look != null
        ? ChibiFace(look: look, background: p.avatarPlaceholder)
        : Icon(Icons.person_rounded, size: 76, color: p.onAvatarPlaceholder.withValues(alpha: 0.9));
    final picture = image;
    return Center(
      child: Semantics(
        label: semanticLabel,
        button: onTap != null,
        image: true,
        child: GestureDetector(
          onTap: onTap,
          child: Container(
            key: const ValueKey('profile-avatar'),
            width: ProfileMetrics.avatarSize,
            height: ProfileMetrics.avatarSize,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: p.avatarPlaceholder,
              boxShadow: [BoxShadow(color: p.shadow, blurRadius: 10, offset: const Offset(0, 3))],
            ),
            child: picture == null
                ? fallback
                : ClipOval(
                    child: Image(
                      key: const ValueKey('profile-picture'),
                      image: picture,
                      fit: BoxFit.cover,
                      width: ProfileMetrics.avatarSize,
                      height: ProfileMetrics.avatarSize,
                      errorBuilder: (_, _, _) => fallback,
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}

class FieldLabel extends StatelessWidget {
  const FieldLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Padding(
      padding: const EdgeInsets.only(left: 4, bottom: ProfileMetrics.labelGap),
      child: Text(
        text,
        style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: p.profileAccent),
      ),
    );
  }
}

/// Limits text to [maxLength] UTF-16 code units, the unit the backend counts
/// (JavaScript `length`), so the counter and the server always agree. An
/// emoji counts as 2. Never cuts a character in half.
class Utf16LengthLimitingFormatter extends TextInputFormatter {
  Utf16LengthLimitingFormatter(this.maxLength);

  final int maxLength;

  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    if (newValue.text.length <= maxLength) return newValue;
    // Keep whole characters (grapheme clusters) that fit.
    final buffer = StringBuffer();
    for (final ch in newValue.text.characters) {
      if (buffer.length + ch.length > maxLength) break;
      buffer.write(ch);
    }
    final text = buffer.toString();
    // A paste that does not fit at all keeps the previous text.
    if (text.length < oldValue.text.length) return oldValue;
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }
}

/// A labelled, white, rounded text field. With [lines] > 1 the field has a
/// fixed height of that many lines and scrolls inside; [showCounter] shows
/// a live `used / max` counter below it.
class ProfileTextField extends StatelessWidget {
  const ProfileTextField({
    super.key,
    required this.label,
    required this.controller,
    this.fieldKey,
    this.focusNode,
    this.maxLength,
    this.lines = 1,
    this.showCounter = false,
    this.hintText,
    this.errorText,
    this.keyboardType,
    this.textInputAction,
    this.textCapitalization = TextCapitalization.sentences,
    this.obscureText = false,
    this.autofillHints,
    this.onSubmitted,
    this.enabled = true,
  });

  final String label;
  final TextEditingController controller;
  final Key? fieldKey;
  final FocusNode? focusNode;
  final int? maxLength;
  final int lines;
  final bool showCounter;
  final String? hintText;
  final String? errorText;
  final TextInputType? keyboardType;
  final TextInputAction? textInputAction;
  final TextCapitalization textCapitalization;
  final bool obscureText;
  final Iterable<String>? autofillHints;
  final ValueChanged<String>? onSubmitted;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final multiline = lines > 1;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FieldLabel(label),
        Container(
          decoration: BoxDecoration(
            color: p.fieldFill,
            borderRadius: BorderRadius.circular(ProfileMetrics.fieldRadius),
            border: errorText == null ? null : Border.all(color: p.danger, width: 1.5),
          ),
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: TextField(
            key: fieldKey,
            controller: controller,
            focusNode: focusNode,
            enabled: enabled,
            minLines: lines,
            maxLines: lines,
            obscureText: obscureText,
            autofillHints: autofillHints,
            keyboardType: keyboardType ?? (multiline ? TextInputType.multiline : TextInputType.text),
            textInputAction: textInputAction ?? (multiline ? TextInputAction.newline : TextInputAction.next),
            textCapitalization: textCapitalization,
            onSubmitted: onSubmitted,
            inputFormatters: [if (maxLength != null) Utf16LengthLimitingFormatter(maxLength!)],
            // Room above the keyboard for the counter too.
            scrollPadding: const EdgeInsets.only(bottom: 120),
            cursorColor: p.profileAccent,
            style: TextStyle(fontSize: 15.5, height: 1.4, color: p.fieldText),
            decoration: InputDecoration(
              hintText: hintText,
              hintStyle: TextStyle(color: p.hint),
              border: InputBorder.none,
              contentPadding: EdgeInsets.symmetric(vertical: multiline ? 14 : 15),
            ),
          ),
        ),
        if (showCounter && maxLength != null || errorText != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 6, 4, 0),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: errorText == null
                      ? const SizedBox.shrink()
                      : Text(errorText!, style: TextStyle(fontSize: 12.5, color: p.danger)),
                ),
                if (showCounter && maxLength != null)
                  ValueListenableBuilder<TextEditingValue>(
                    valueListenable: controller,
                    builder: (context, value, _) => Text(
                      '${value.text.length} / $maxLength',
                      key: fieldKey == null ? null : ValueKey('${(fieldKey as ValueKey).value}-counter'),
                      style: TextStyle(
                        fontSize: 12.5,
                        fontFeatures: const [FontFeature.tabularFigures()],
                        color: value.text.length >= maxLength! ? p.danger : p.profileAccent,
                      ),
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}

/// A labelled, white, rounded field that opens a picker (dropdown sheet or
/// date picker) instead of the keyboard.
class ProfileSelectField extends StatelessWidget {
  const ProfileSelectField({
    super.key,
    required this.label,
    required this.value,
    required this.onTap,
    this.placeholder = 'Select',
    this.icon = Icons.expand_more_rounded,
    this.onClear,
    this.errorText,
    this.fieldKey,
  });

  final String label;

  /// Shown text; [placeholder] when null.
  final String? value;
  final VoidCallback? onTap;
  final String placeholder;
  final IconData icon;

  /// Shows a clear button while a value is set.
  final VoidCallback? onClear;
  final String? errorText;
  final Key? fieldKey;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FieldLabel(label),
        Material(
          color: p.fieldFill,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(ProfileMetrics.fieldRadius),
            side: errorText == null ? BorderSide.none : BorderSide(color: p.danger, width: 1.5),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            key: fieldKey,
            onTap: onTap,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 52),
              child: Padding(
                padding: const EdgeInsets.only(left: 16, right: 6),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        value ?? placeholder,
                        style: TextStyle(fontSize: 15.5, color: value == null ? p.hint : p.fieldText),
                      ),
                    ),
                    if (value != null && onClear != null)
                      IconButton(
                        onPressed: onClear,
                        tooltip: 'Clear $label',
                        icon: Icon(Icons.close_rounded, size: 20, color: p.profileAccent),
                      )
                    else
                      Padding(
                        padding: const EdgeInsets.all(12),
                        child: Icon(icon, size: 22, color: p.profileAccent),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
        if (errorText != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 6, 4, 0),
            child: Text(errorText!, style: TextStyle(fontSize: 12.5, color: p.danger)),
          ),
      ],
    );
  }
}

/// "Preference", "Account Management".
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 30, 4, 10),
      child: Semantics(
        header: true,
        child: Text(
          text,
          style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: p.profileAccent),
        ),
      ),
    );
  }
}

/// A group of rows on one white rounded card.
class SettingsCard extends StatelessWidget {
  const SettingsCard({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final rows = <Widget>[];
    for (var i = 0; i < children.length; i++) {
      if (i > 0) rows.add(Divider(height: 1, indent: 16, endIndent: 16, color: p.profileBackground));
      rows.add(children[i]);
    }
    return Material(
      color: p.fieldFill,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(ProfileMetrics.fieldRadius)),
      clipBehavior: Clip.antiAlias,
      child: Column(children: rows),
    );
  }
}

/// One row of a [SettingsCard].
class SettingsTile extends StatelessWidget {
  const SettingsTile({
    super.key,
    required this.title,
    this.subtitle,
    this.icon,
    this.trailing,
    this.onTap,
    this.danger = false,
    this.enabled = true,
  });

  final String title;
  final String? subtitle;
  final IconData? icon;
  final Widget? trailing;
  final VoidCallback? onTap;
  final bool danger;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    final color = !enabled ? p.hint : (danger ? p.danger : p.fieldText);
    return InkWell(
      onTap: enabled ? onTap : null,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 56),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          child: Row(
            children: [
              if (icon != null) ...[
                Icon(icon, size: 22, color: danger && enabled ? p.danger : (enabled ? p.profileAccent : p.hint)),
                const SizedBox(width: 14),
              ],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(title, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w500, color: color)),
                    if (subtitle != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(subtitle!, style: TextStyle(fontSize: 12.5, color: p.textSecondary)),
                      ),
                  ],
                ),
              ),
              ?trailing ??
                  (onTap != null
                      ? Icon(Icons.chevron_right_rounded, color: enabled ? p.profileAccent : p.hint)
                      : null),
            ],
          ),
        ),
      ),
    );
  }
}

/// Save action for the top bar: disabled until something changed, a
/// spinner while saving (so it can't be pressed twice).
class SaveButton extends StatelessWidget {
  const SaveButton({super.key, required this.enabled, required this.saving, required this.onPressed});

  final bool enabled;
  final bool saving;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    if (saving) {
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: SizedBox(
          width: 22,
          height: 22,
          child: CircularProgressIndicator(strokeWidth: 2.5, color: p.profileAccent, semanticsLabel: 'Saving'),
        ),
      );
    }
    return TextButton(
      key: const ValueKey('profile-save'),
      onPressed: enabled ? onPressed : null,
      style: TextButton.styleFrom(
        foregroundColor: p.profileAccent,
        disabledForegroundColor: p.profileAccent.withValues(alpha: 0.4),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
      ),
      child: const Text('Save'),
    );
  }
}

/// Full-page loading and error-with-retry states for the profile pages.
class ProfileLoadState extends StatelessWidget {
  const ProfileLoadState({super.key, this.error, this.onRetry});

  /// Null while loading.
  final String? error;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    if (error == null) {
      return Padding(
        padding: const EdgeInsets.only(top: 120),
        child: Center(child: CircularProgressIndicator(color: p.profileAccent, semanticsLabel: 'Loading')),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(top: 100),
      child: Column(
        children: [
          Icon(Icons.cloud_off_rounded, size: 48, color: p.profileAccent),
          const SizedBox(height: 14),
          Text(error!, textAlign: TextAlign.center, style: TextStyle(fontSize: 15, color: p.fieldText)),
          const SizedBox(height: 18),
          FilledButton(onPressed: onRetry, child: const Text('Try again')),
        ],
      ),
    );
  }
}

/// "Discard unsaved changes?" Returns true to leave.
Future<bool> confirmDiscardChanges(BuildContext context) async =>
    await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Discard changes?'),
        content: const Text("Your changes haven't been saved yet."),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Keep editing')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Discard')),
        ],
      ),
    ) ??
    false;

void showProfileSnack(BuildContext context, String message) {
  final messenger = ScaffoldMessenger.of(context);
  messenger
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(message)));
}
