import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'controllers/appearance_controller.dart';
import 'controllers/push_coordinator.dart';
import 'controllers/session_controller.dart';
import 'models/bot_profile.dart';
import 'models/character.dart';
import 'models/user_settings.dart';
import 'pages/bot_profile.dart';
import 'pages/chat.dart';
import 'pages/sign_in.dart';
import 'pages/user_settings.dart';
import 'services/api_chat_service.dart';
import 'services/api_client.dart';
import 'services/auth_service.dart';
import 'services/chat_log.dart';
import 'services/chat_service.dart';
import 'services/local_store.dart';
import 'services/mock_chat_service.dart';
import 'services/profile_service.dart';
import 'services/push_notification_service.dart';
import 'services/retrying_chat_service.dart';
import 'theme/app_theme.dart';

/// Backend base URL, e.g.
///   flutter run --dart-define=CHAT_API_BASE_URL=http://10.0.2.2:3000
/// (10.0.2.2 = the host machine from the Android emulator.)
/// When unset, the app runs as an offline preview: mock chat replies and a
/// profile kept in memory, no account.
const chatApiBaseUrl = String.fromEnvironment('CHAT_API_BASE_URL');

/// Region for crisis contacts sent by the backend.
const chatLocale = String.fromEnvironment('CHAT_LOCALE', defaultValue: 'id');

/// The companion shown before the saved Bot Profile loads, and in the
/// offline preview. Drop your avatar at this path (and keep it listed in
/// pubspec.yaml).
const demoCharacter = Character(
  id: 'demo',
  name: 'Mochi',
  avatarAsset: 'assets/characters/avatar_placeholder.png',
  personality: 'Playful, affectionate and a little dramatic.',
  styleRules: ['Short, cute chat messages', 'Calls {{user}} by their nickname'],
  userNickname: 'Bun',
);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final store = SecureLocalStore();
  final appearance = AppearanceController(store: store);
  await appearance.load();

  if (chatApiBaseUrl.isEmpty) {
    chatLog('config', {'service': 'mock', 'note': 'CHAT_API_BASE_URL not set'});
    runApp(MobPetApp(appearance: appearance));
    return;
  }

  chatLog('config', {'service': 'api', 'baseUrl': chatApiBaseUrl});
  final session = SessionController(store: store);
  final api = ApiClient(
    baseUrl: chatApiBaseUrl,
    tokenProvider: () => session.token,
    onUnauthorized: session.handleUnauthorized,
  );
  session.auth = HttpAuthService(api);
  final push = await FirebasePushNotificationService.create(FirebaseConfig.fromEnvironment);
  await session.restore();

  runApp(MobPetApp(
    appearance: appearance,
    online: OnlineServices(session: session, profile: HttpProfileService(api), push: push),
  ));
}

/// What the app needs when a backend is configured.
class OnlineServices {
  const OnlineServices({required this.session, required this.profile, required this.push});

  final SessionController session;
  final ProfileService profile;
  final PushNotificationService push;
}

class MobPetApp extends StatefulWidget {
  const MobPetApp({super.key, required this.appearance, this.online, this.chatServiceFactory});

  final AppearanceController appearance;

  /// Null: offline preview.
  final OnlineServices? online;

  /// Overrides the chat service (tests).
  final ChatService Function()? chatServiceFactory;

  @override
  State<MobPetApp> createState() => _MobPetAppState();
}

class _MobPetAppState extends State<MobPetApp> {
  final _navigatorKey = GlobalKey<NavigatorState>();
  SessionStatus? _lastStatus;

  // Created once, not in build(): the app rebuilds on every theme change,
  // and a fresh service there would hand the chat screen a reset copy of the
  // settings (which then put the old theme back).
  late final OfflineProfileService _offlineProfile = OfflineProfileService(
    bot: _demoProfile,
    // The preview has no account: start from the theme saved on this phone.
    settings: UserSettings(
      username: 'preview',
      email: 'preview@example.com',
      appearance: widget.appearance.preference,
    ),
  );
  late final ChatService _offlineChat = widget.chatServiceFactory?.call() ?? MockChatService();

  /// One chat service and push coordinator per signed-in account.
  ({int generation, ChatService chat, PushCoordinator push})? _signedIn;

  SessionController? get _session => widget.online?.session;

  @override
  void initState() {
    super.initState();
    _lastStatus = _session?.status;
    _session?.addListener(_onSession);
  }

  @override
  void dispose() {
    _session?.removeListener(_onSession);
    super.dispose();
  }

  void _onSession() {
    final status = _session!.status;
    if (_lastStatus == SessionStatus.signedIn && status == SessionStatus.signedOut) {
      // Leave Settings / Bot Profile and forget the account's local state.
      _navigatorKey.currentState?.popUntil((route) => route.isFirst);
      unawaited(widget.appearance.reset());
    }
    _lastStatus = status;
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: widget.appearance,
        builder: (context, _) => MaterialApp(
          title: 'MobPet',
          navigatorKey: _navigatorKey,
          debugShowCheckedModeBanner: false,
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: widget.appearance.themeMode,
          home: _home(),
        ),
      );

  Widget _home() {
    final online = widget.online;
    if (online == null) {
      return HomeShell(
        profile: _offlineProfile,
        appearance: widget.appearance,
        chatService: _offlineChat,
      );
    }
    return ListenableBuilder(
      listenable: online.session,
      builder: (context, _) => switch (online.session.status) {
        SessionStatus.restoring => const _Splash(),
        SessionStatus.signedOut => SignInPage(session: online.session),
        SessionStatus.signedIn => _homeFor(online),
      },
    );
  }

  Widget _homeFor(OnlineServices online) {
    final generation = online.session.generation;
    var current = _signedIn;
    if (current == null || current.generation != generation) {
      current = _signedIn = (
        generation: generation,
        chat: widget.chatServiceFactory?.call() ?? _apiChat(online.session),
        push: PushCoordinator(
          push: online.push,
          auth: online.session.auth,
          openChat: () => _navigatorKey.currentState?.popUntil((route) => route.isFirst),
        ),
      );
    }
    return HomeShell(
      // A different account gets a fresh chat.
      key: ValueKey(generation),
      profile: online.profile,
      appearance: widget.appearance,
      session: online.session,
      push: current.push,
      chatService: current.chat,
    );
  }

  static ChatService _apiChat(SessionController session) {
    final api = ApiChatService(
      baseUrl: chatApiBaseUrl,
      locale: chatLocale,
      authToken: () => session.token,
      onUnauthorized: session.handleUnauthorized,
    );
    // Debug builds check reachability at startup, so a wrong base URL or a
    // stopped backend shows up in the log before the first message.
    if (kDebugMode) unawaited(api.checkHealth());
    return RetryingChatService(api);
  }
}

final _demoProfile = BotProfile(
  id: demoCharacter.id,
  name: demoCharacter.name,
  personality: demoCharacter.personality ?? '',
);

class _Splash extends StatelessWidget {
  const _Splash();

  @override
  Widget build(BuildContext context) {
    final p = MobPetPalette.of(context);
    return Scaffold(
      backgroundColor: p.profileBackground,
      body: Center(child: Icon(Icons.pets_rounded, size: 64, color: p.profileAccent)),
    );
  }
}

/// The signed-in app (or the offline preview): the chat, with the Bot
/// Profile behind the avatar and User Settings behind the settings icon.
class HomeShell extends StatefulWidget {
  const HomeShell({
    super.key,
    required this.profile,
    required this.appearance,
    required this.chatService,
    this.session,
    this.push,
  });

  final ProfileService profile;
  final AppearanceController appearance;
  final ChatService chatService;
  final SessionController? session;
  final PushCoordinator? push;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  BotProfile? _bot;
  UserSettings? _settings;

  @override
  void initState() {
    super.initState();
    final push = widget.push;
    if (push != null) widget.session?.addBeforeSignOut(push.deactivate);
    unawaited(_loadProfile());
    unawaited(_loadSettings());
  }

  @override
  void dispose() {
    final push = widget.push;
    if (push != null) widget.session?.removeBeforeSignOut(push.deactivate);
    super.dispose();
  }

  Future<void> _loadProfile() async {
    try {
      final bot = await widget.profile.getBotProfile();
      if (mounted) setState(() => _bot = bot);
    } on ApiException catch (e) {
      // The chat still works; the header shows the default until it loads.
      chatLog('profile_load_failed', {'code': e.code});
    }
  }

  Future<void> _loadSettings() async {
    try {
      final settings = await widget.profile.getSettings();
      if (!mounted) return;
      setState(() => _settings = settings);
      await widget.appearance.set(settings.appearance);
      await widget.push?.activate(notificationsEnabled: settings.notificationsEnabled);
    } on ApiException catch (e) {
      chatLog('settings_load_failed', {'code': e.code});
    }
  }

  Character get _character {
    final base = _bot?.toCharacter(base: demoCharacter) ?? demoCharacter;
    final nickname = _settings?.nickname;
    if (nickname == null) return base;
    return Character(
      id: base.id,
      name: base.name,
      avatarAsset: base.avatarAsset,
      gender: base.gender,
      bio: base.bio,
      personality: base.personality,
      styleRules: base.styleRules,
      userNickname: nickname,
      additionalInstructions: base.additionalInstructions,
    );
  }

  Future<void> _openBotProfile() => Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => BotProfilePage(
          service: widget.profile,
          onSaved: (bot) => setState(() => _bot = bot),
        ),
      ));

  Future<void> _openSettings() => Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => UserSettingsPage(
          profile: widget.profile,
          appearance: widget.appearance,
          auth: widget.session?.auth,
          session: widget.session,
          push: widget.push,
          companionName: _character.name,
          onChanged: (s) => setState(() => _settings = s),
        ),
      ));

  @override
  Widget build(BuildContext context) => ChatPage(
        character: _character,
        chatService: widget.chatService,
        onOpenBotProfile: _openBotProfile,
        onOpenSettings: _openSettings,
      );
}
