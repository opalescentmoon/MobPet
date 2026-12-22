import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'app_colors.dart';

/// Every colour the app paints with, for one brightness. Widgets read it with
/// `MobPetPalette.of(context)`, so Light, Dark and System Default apply to
/// the whole app (chat, profile pages, dialogs) from one place.
///
/// Light keeps the original MobPet colours (see [AppColors]). Dark is a
/// softer, darker version of the same rose identity: warm plum backgrounds
/// instead of pure black, and pink accents bright enough to read.
@immutable
class MobPetPalette extends ThemeExtension<MobPetPalette> {
  const MobPetPalette({
    required this.brightness,
    required this.chatBackground,
    required this.headerBackground,
    required this.botBubble,
    required this.userBubble,
    required this.bubbleBorder,
    required this.inputField,
    required this.inputSection,
    required this.accent,
    required this.onAccent,
    required this.textPrimary,
    required this.textSecondary,
    required this.hint,
    required this.shadow,
    required this.profileBackground,
    required this.profileAccent,
    required this.fieldFill,
    required this.fieldText,
    required this.avatarPlaceholder,
    required this.onAvatarPlaceholder,
    required this.danger,
    required this.homeBackground,
    required this.homeButton,
    required this.homeIcon,
    required this.homeAction,
    required this.onHomeAction,
    required this.wardrobeBackground,
    required this.wardrobeBand,
    required this.wardrobeSelected,
    required this.wardrobeAccent,
    required this.wardrobeSave,
    required this.wardrobeTile,
  });

  final Brightness brightness;

  // Chat.
  final Color chatBackground;
  final Color headerBackground;
  final Color botBubble;
  final Color userBubble;
  final Color bubbleBorder;
  final Color inputField;
  final Color inputSection;

  /// Send button, links, active controls.
  final Color accent;

  /// Icons and text drawn on [accent].
  final Color onAccent;
  final Color textPrimary;
  final Color textSecondary;
  final Color hint;
  final Color shadow;

  // Profile and settings pages.
  final Color profileBackground;

  /// Labels, icons and section titles on the profile pages.
  final Color profileAccent;

  /// Rounded input boxes.
  final Color fieldFill;
  final Color fieldText;

  /// Empty profile picture circle and the icon on it.
  final Color avatarPlaceholder;
  final Color onAvatarPlaceholder;

  /// Destructive actions (Delete Account).
  final Color danger;

  // Landing page (home).
  final Color homeBackground;

  /// Round navigation buttons (settings, chat, wardrobe) and their icons.
  final Color homeButton;
  final Color homeIcon;

  /// The "Show Mochi" button and its label.
  final Color homeAction;
  final Color onHomeAction;

  // Wardrobe sheet.
  final Color wardrobeBackground;

  /// The band of category buttons...
  final Color wardrobeBand;

  /// ...and the selected one's lighter background.
  final Color wardrobeSelected;

  /// Text, icons, the selection outline and the Save checkmark.
  final Color wardrobeAccent;

  /// The round Save button.
  final Color wardrobeSave;

  /// Behind each option's picture.
  final Color wardrobeTile;

  static const light = MobPetPalette(
    brightness: Brightness.light,
    chatBackground: AppColors.chatBackground,
    headerBackground: AppColors.headerBackground,
    botBubble: AppColors.botBubble,
    userBubble: AppColors.userBubble,
    bubbleBorder: Color(0x0A000000),
    inputField: AppColors.inputField,
    inputSection: AppColors.inputSection,
    accent: AppColors.sendButton,
    onAccent: AppColors.inputField,
    textPrimary: AppColors.textPrimary,
    textSecondary: AppColors.textSecondary,
    hint: AppColors.hint,
    shadow: AppColors.shadow,
    profileBackground: AppColors.profileBackground,
    profileAccent: AppColors.profileAccent,
    fieldFill: AppColors.profileField,
    fieldText: AppColors.textPrimary,
    avatarPlaceholder: AppColors.profileAccent,
    onAvatarPlaceholder: Color(0xFFFFFFFF),
    danger: Color(0xFFB4474C),
    homeBackground: Color(0xFFF7F7F4),
    homeButton: AppColors.profileBackground,
    homeIcon: AppColors.profileAccent,
    homeAction: AppColors.profileAccent,
    onHomeAction: Color(0xFFFFFFFF),
    wardrobeBackground: Color(0xFFFFD8E4),
    wardrobeBand: Color(0xFFD17E7E),
    wardrobeSelected: Color(0xFFFFCBCB),
    wardrobeAccent: Color(0xFFD17E7E),
    wardrobeSave: Color(0xFFFFCBCB),
    wardrobeTile: Color(0xFFFFFFFF),
  );

  static const dark = MobPetPalette(
    brightness: Brightness.dark,
    chatBackground: Color(0xFF221B21),
    headerBackground: Color(0xFF493842),
    botBubble: Color(0xFF3B3038),
    userBubble: Color(0xFF6B4352),
    bubbleBorder: Color(0x14FFFFFF),
    inputField: Color(0xFF3B3038),
    inputSection: Color(0xFF2E252C),
    accent: Color(0xFFE9A0AD),
    onAccent: Color(0xFF2A1F27),
    textPrimary: Color(0xFFF4E7EB),
    textSecondary: Color(0xFFC4AEB6),
    hint: Color(0xFF927D86),
    shadow: Color(0x33000000),
    profileBackground: Color(0xFF292128),
    profileAccent: Color(0xFFE9A0AD),
    fieldFill: Color(0xFF3B3038),
    fieldText: Color(0xFFF4E7EB),
    avatarPlaceholder: Color(0xFFE9A0AD),
    onAvatarPlaceholder: Color(0xFF292128),
    danger: Color(0xFFF2959A),
    homeBackground: Color(0xFF292128),
    homeButton: Color(0xFF493842),
    homeIcon: Color(0xFFE9A0AD),
    homeAction: AppColors.profileAccent,
    onHomeAction: Color(0xFFFFFFFF),
    wardrobeBackground: Color(0xFF292128),
    wardrobeBand: Color(0xFF493842),
    wardrobeSelected: Color(0xFF65434F),
    wardrobeAccent: Color(0xFFE9A0AD),
    wardrobeSave: Color(0xFF493842),
    // Lighter than the background, so the artwork's dark outlines still read.
    wardrobeTile: Color(0xFF3F333C),
  );

  /// The palette of the current theme; the light one when none is set (e.g.
  /// a bare `MaterialApp` in a widget test).
  static MobPetPalette of(BuildContext context) =>
      Theme.of(context).extension<MobPetPalette>() ?? light;

  bool get isDark => brightness == Brightness.dark;

  /// Status bar icons that stay readable on this palette's backgrounds.
  SystemUiOverlayStyle get overlayStyle =>
      (isDark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark)
          .copyWith(statusBarColor: const Color(0x00000000));

  @override
  MobPetPalette copyWith() => this;

  @override
  MobPetPalette lerp(ThemeExtension<MobPetPalette>? other, double t) {
    if (other is! MobPetPalette) return this;
    Color c(Color a, Color b) => Color.lerp(a, b, t)!;
    return MobPetPalette(
      brightness: t < 0.5 ? brightness : other.brightness,
      chatBackground: c(chatBackground, other.chatBackground),
      headerBackground: c(headerBackground, other.headerBackground),
      botBubble: c(botBubble, other.botBubble),
      userBubble: c(userBubble, other.userBubble),
      bubbleBorder: c(bubbleBorder, other.bubbleBorder),
      inputField: c(inputField, other.inputField),
      inputSection: c(inputSection, other.inputSection),
      accent: c(accent, other.accent),
      onAccent: c(onAccent, other.onAccent),
      textPrimary: c(textPrimary, other.textPrimary),
      textSecondary: c(textSecondary, other.textSecondary),
      hint: c(hint, other.hint),
      shadow: c(shadow, other.shadow),
      profileBackground: c(profileBackground, other.profileBackground),
      profileAccent: c(profileAccent, other.profileAccent),
      fieldFill: c(fieldFill, other.fieldFill),
      fieldText: c(fieldText, other.fieldText),
      avatarPlaceholder: c(avatarPlaceholder, other.avatarPlaceholder),
      onAvatarPlaceholder: c(onAvatarPlaceholder, other.onAvatarPlaceholder),
      danger: c(danger, other.danger),
      homeBackground: c(homeBackground, other.homeBackground),
      homeButton: c(homeButton, other.homeButton),
      homeIcon: c(homeIcon, other.homeIcon),
      homeAction: c(homeAction, other.homeAction),
      onHomeAction: c(onHomeAction, other.onHomeAction),
      wardrobeBackground: c(wardrobeBackground, other.wardrobeBackground),
      wardrobeBand: c(wardrobeBand, other.wardrobeBand),
      wardrobeSelected: c(wardrobeSelected, other.wardrobeSelected),
      wardrobeAccent: c(wardrobeAccent, other.wardrobeAccent),
      wardrobeSave: c(wardrobeSave, other.wardrobeSave),
      wardrobeTile: c(wardrobeTile, other.wardrobeTile),
    );
  }
}

/// Material themes built from a palette, so stock widgets (dialogs, bottom
/// sheets, switches, the date picker, snack bars) match the custom ones.
abstract final class AppTheme {
  static ThemeData get light => _build(MobPetPalette.light);
  static ThemeData get dark => _build(MobPetPalette.dark);

  static ThemeData _build(MobPetPalette p) {
    final scheme = ColorScheme.fromSeed(
      seedColor: p.accent,
      brightness: p.brightness,
    ).copyWith(
      primary: p.accent,
      onPrimary: p.onAccent,
      surface: p.chatBackground,
      onSurface: p.textPrimary,
      onSurfaceVariant: p.textSecondary,
      error: p.danger,
    );
    final dialogShape =
        RoundedRectangleBorder(borderRadius: BorderRadius.circular(20));

    return ThemeData(
      colorScheme: scheme,
      brightness: p.brightness,
      scaffoldBackgroundColor: p.chatBackground,
      extensions: [p],
      textSelectionTheme: TextSelectionThemeData(
        cursorColor: p.accent,
        selectionColor: p.userBubble,
        selectionHandleColor: p.accent,
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: p.profileBackground,
        surfaceTintColor: const Color(0x00000000),
        shape: dialogShape,
        titleTextStyle: TextStyle(
            fontSize: 19, fontWeight: FontWeight.w700, color: p.profileAccent),
        contentTextStyle:
            TextStyle(fontSize: 15, height: 1.4, color: p.fieldText),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: p.profileBackground,
        surfaceTintColor: const Color(0x00000000),
        showDragHandle: true,
        dragHandleColor: p.profileAccent.withValues(alpha: 0.5),
        shape: const RoundedRectangleBorder(
            borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: p.isDark ? p.headerBackground : p.textPrimary,
        contentTextStyle: TextStyle(
            color: p.isDark ? p.textPrimary : p.inputField, fontSize: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
      switchTheme: SwitchThemeData(
        thumbColor: WidgetStateProperty.resolveWith((s) =>
            s.contains(WidgetState.selected) ? p.onAccent : p.profileAccent),
        trackColor: WidgetStateProperty.resolveWith((s) =>
            s.contains(WidgetState.selected) ? p.profileAccent : p.fieldFill),
        trackOutlineColor: WidgetStateProperty.all(p.profileAccent),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: p.profileAccent,
          textStyle: const TextStyle(fontWeight: FontWeight.w600),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: p.profileAccent,
          foregroundColor: p.onAvatarPlaceholder,
          minimumSize: const Size(64, 48),
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),
      datePickerTheme: DatePickerThemeData(
        backgroundColor: p.profileBackground,
        surfaceTintColor: const Color(0x00000000),
        headerBackgroundColor: p.profileAccent,
        headerForegroundColor: p.onAvatarPlaceholder,
        shape: dialogShape,
      ),
      progressIndicatorTheme: ProgressIndicatorThemeData(color: p.profileAccent),
    );
  }
}
