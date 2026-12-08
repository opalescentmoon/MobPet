import 'package:flutter/material.dart';

import 'models/character.dart';
import 'pages/chat.dart';
import 'theme/app_colors.dart';

void main() {
  runApp(const MobPetApp());
}

/// Placeholder companion until the character/profile pages exist.
/// Drop your avatar at this path (and keep it listed in pubspec.yaml).
const demoCharacter = Character(
  id: 'demo',
  name: 'Mochi',
  avatarAsset: 'assets/characters/avatar_placeholder.png',
);

class MobPetApp extends StatelessWidget {
  const MobPetApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'MobPet',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: AppColors.sendButton,
          surface: AppColors.chatBackground,
        ),
        scaffoldBackgroundColor: AppColors.chatBackground,
        textSelectionTheme: TextSelectionThemeData(
          cursorColor: AppColors.sendButton,
          selectionColor: AppColors.userBubble,
          selectionHandleColor: AppColors.sendButton,
        ),
      ),
      home: const ChatPage(character: demoCharacter),
    );
  }
}
