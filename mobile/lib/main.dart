import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'models/character.dart';
import 'pages/chat.dart';
import 'services/api_chat_service.dart';
import 'services/chat_log.dart';
import 'services/chat_service.dart';
import 'services/mock_chat_service.dart';
import 'services/retrying_chat_service.dart';
import 'theme/app_colors.dart';

/// Backend base URL, e.g.
///   flutter run --dart-define=CHAT_API_BASE_URL=http://10.0.2.2:3000
/// (10.0.2.2 = the host machine from the Android emulator.)
/// When unset, the app uses the offline mock service.
const chatApiBaseUrl = String.fromEnvironment('CHAT_API_BASE_URL');

/// Region for crisis contacts sent by the backend.
const chatLocale = String.fromEnvironment('CHAT_LOCALE', defaultValue: 'id');

void main() {
  runApp(const MobPetApp());
}

/// Placeholder companion until the character/profile pages exist.
/// Drop your avatar at this path (and keep it listed in pubspec.yaml).
const demoCharacter = Character(
  id: 'demo',
  name: 'Mochi',
  avatarAsset: 'assets/characters/avatar_placeholder.png',
  personality: 'Playful, affectionate and a little dramatic.',
  styleRules: ['Short, cute chat messages', 'Calls {{user}} by their nickname'],
  userNickname: 'Bun',
);

ChatService createChatService() {
  if (chatApiBaseUrl.isEmpty) {
    chatLog('config', {'service': 'mock', 'note': 'CHAT_API_BASE_URL not set'});
    return MockChatService();
  }
  final api = ApiChatService(baseUrl: chatApiBaseUrl, locale: chatLocale);
  chatLog('config', {'service': 'api', 'baseUrl': chatApiBaseUrl});
  // Debug builds check reachability at startup, so a wrong base URL or a
  // stopped backend shows up in the log before the first message.
  if (kDebugMode) unawaited(api.checkHealth());
  return RetryingChatService(api);
}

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
      home: ChatPage(character: demoCharacter, chatService: createChatService()),
    );
  }
}
