import 'package:flutter/material.dart';

/// Colour palette for the chat experience.
///
/// The first block are the exact colours from the design spec. The text
/// colours below them are neutral, warm tones chosen so they never compete
/// with the pastel pink theme.
abstract final class AppColors {
  // Spec colours.
  static const Color chatBackground = Color(0xFFF7F7F4);
  static const Color headerBackground = Color(0xFFFFD8E4);
  static const Color botBubble = Color(0xFFEFEFEF);
  static const Color userBubble = Color(0xFFFFCBCB);
  static const Color inputField = Color(0xFFFFFFFF);
  static const Color inputSection = Color(0xFFFFD5D5);
  static const Color sendButton = Color(0xFFBF6565);

  // Supporting neutrals.
  static const Color textPrimary = Color(0xFF3F3436);
  static const Color textSecondary = Color(0xFF8E8083);
  static const Color hint = Color(0xFFB8AAAD);
  static const Color shadow = Color(0x14000000);
}
