import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'controllers/appearance_controller.dart';
import 'controllers/chat_controller.dart';
import 'controllers/pet_overlay_controller.dart';
import 'controllers/push_coordinator.dart';
import 'controllers/session_controller.dart';
import 'models/bot_profile.dart';
import 'models/character.dart';
import 'models/chibi.dart';
import 'models/user_settings.dart';
import 'pages/bot_profile.dart';
import 'pages/chat.dart';
import 'pages/home.dart';
import 'pages/sign_in.dart';
import 'pages/user_settings.dart';
import 'services/api_chat_service.dart';
import 'services/api_client.dart';
import 'services/auth_service.dart';
import 'services/chat_log.dart';
import 'services/chat_service.dart';
import 'services/local_store.dart';
import 'services/message_filter.dart';
import 'services/mock_chat_service.dart';
import 'services/pet_overlay_platform.dart';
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
  const MobPetApp({
    super.key,
    required this.appearance,
    this.online,
    this.chatServiceFactory,
    this.petOverlay,
  });

  final AppearanceController appearance;

  /// Null: offline preview.
  final OnlineServices? online;

  /// Overrides the chat service (tests).
  final ChatService Function()? chatServiceFactory;

  /// Overrides the device overlay (tests). Defaults to Android's, or
  /// "unsupported" elsewhere.
  final PetOverlayPlatform? petOverlay;

  @override
  State<MobPetApp> createState() => _MobPetAppState();
}

class _MobPetAppState extends State<MobPetApp> {
  final _navigatorKey = GlobalKey<NavigatorState>();
  SessionStatus? _lastStatus;
  late final PetOverlayPlatform _petOverlay = widget.petOverlay ?? AndroidPetOverlay.forCurrentPlatform();

  /// Bumped when a push notification is tapped: the home screen opens chat.
  final _chatRequests = ValueNotifier<int>(0);

  void _openChatFromNotification() {
    _navigatorKey.currentState?.popUntil((route) => route.isFirst);
    _chatRequests.value++;
  }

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
        petOverlay: _petOverlay,
        chatRequests: _chatRequests,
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
          openChat: _openChatFromNotification,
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
      petOverlay: _petOverlay,
      chatRequests: _chatRequests,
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

/// The signed-in app (or the offline preview). Its first screen is the
/// landing page ([HomePage]); chat, Bot Profile, User Settings and the
/// wardrobe open from there.
///
/// Holds what must outlive those pages: the selected companion, the
/// conversation (so leaving chat and coming back keeps it) and the overlay.
class HomeShell extends StatefulWidget {
  const HomeShell({
    super.key,
    required this.profile,
    required this.appearance,
    required this.chatService,
    required this.petOverlay,
    this.session,
    this.push,
    this.chatRequests,
  });

  final ProfileService profile;
  final AppearanceController appearance;
  final ChatService chatService;
  final PetOverlayPlatform petOverlay;
  final SessionController? session;
  final PushCoordinator? push;

  /// Changes when chat should be opened (a tapped notification).
  final ValueListenable<int>? chatRequests;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  BotProfile? _bot;
  bool _botLoading = true;
  String? _botError;
  UserSettings? _settings;

  /// The companion's saved look; null until it loads.
  ChibiLook? _look;

  late final ChatController _chat = ChatController(
    character: _character,
    chatService: widget.chatService,
    messageFilter: const InputValidationFilter(),
  );
  late final PetOverlayController _overlay = PetOverlayController(widget.petOverlay);

  @override
  void initState() {
    super.initState();
    final push = widget.push;
    if (push != null) widget.session?.addBeforeSignOut(push.deactivate);
    // The pet belongs to this account's companion: put it away on sign-out.
    widget.session?.addBeforeSignOut(_overlay.hide);
    widget.chatRequests?.addListener(_openChatRequested);
    unawaited(_overlay.attach());
    unawaited(_loadProfile());
    unawaited(_loadSettings());
    unawaited(_loadLook());
    unawaited(_loadChatHistory());
  }

  @override
  void dispose() {
    final push = widget.push;
    if (push != null) widget.session?.removeBeforeSignOut(push.deactivate);
    widget.session?.removeBeforeSignOut(_overlay.hide);
    widget.chatRequests?.removeListener(_openChatRequested);
    _overlay.dispose();
    _chat.dispose();
    super.dispose();
  }

  Future<void> _loadProfile() async {
    setState(() {
      _botLoading = true;
      _botError = null;
    });
    try {
      final bot = await widget.profile.getBotProfile();
      if (mounted) _setBot(bot);
    } on ApiException catch (e) {
      chatLog('profile_load_failed', {'code': e.code});
      if (mounted) setState(() => _botError = "Couldn't load your companion. ${e.message}");
    } finally {
      if (mounted) setState(() => _botLoading = false);
    }
  }

  void _setBot(BotProfile bot) {
    setState(() => _bot = bot);
    _chat.character = _character;
  }

  Future<void> _loadSettings() async {
    try {
      final settings = await widget.profile.getSettings();
      if (!mounted) return;
      setState(() => _settings = settings);
      _chat.character = _character;
      await widget.appearance.set(settings.appearance);
      await widget.push?.activate(notificationsEnabled: settings.notificationsEnabled);
    } on ApiException catch (e) {
      chatLog('settings_load_failed', {'code': e.code});
    }
  }

  /// The saved chat, so it survives signing out and back in.
  Future<void> _loadChatHistory() async {
    try {
      final saved = await widget.profile.getChatHistory();
      if (mounted) _chat.restore(saved);
    } on ApiException catch (e) {
      // The chat still works; only the earlier messages are missing.
      chatLog('chat_history_load_failed', {'code': e.code});
    }
  }

  Future<void> _loadLook() async {
    ChibiLook look;
    try {
      look = await widget.profile.getAppearance();
    } on ApiException catch (e) {
      // Shown in the default look; the Wardrobe still works.
      chatLog('appearance_load_failed', {'code': e.code});
      look = ChibiLook.standard;
    }
    if (!mounted) return;
    setState(() => _look = look);
    await _overlay.updateLook(look, name: _name);
  }

  /// The Wardrobe's Save. Throws if the server refuses; the Wardrobe shows it.
  Future<ChibiLook> _saveLook(ChibiLook look) async {
    final stored = await widget.profile.saveAppearance(look);
    if (mounted) setState(() => _look = stored);
    unawaited(_overlay.updateLook(stored, name: _name));
    return stored;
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

  /// The name to show. Signed in, nothing is shown until the saved profile
  /// arrives (it may not be Mochi); the offline preview has its default.
  String? get _name => _bot?.name ?? (widget.session == null || _botError != null ? demoCharacter.name : null);

  Future<void> _openBotProfile() => Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => BotProfilePage(service: widget.profile, onSaved: _setBot, face: _look),
      ));

  Future<void> _openSettings() => Navigator.of(context).push(MaterialPageRoute<void>(
        builder: (_) => UserSettingsPage(
          profile: widget.profile,
          appearance: widget.appearance,
          auth: widget.session?.auth,
          session: widget.session,
          push: widget.push,
          companionName: _character.name,
          onChanged: (s) {
            setState(() => _settings = s);
            _chat.character = _character;
          },
        ),
      ));

  Future<void> _openChat() => Navigator.of(context).push(MaterialPageRoute<void>(
        settings: const RouteSettings(name: 'chat'),
        builder: (_) => ChatPage(
          character: _character,
          controller: _chat,
          chatService: widget.chatService,
          onOpenBotProfile: _openBotProfile,
          onOpenSettings: _openSettings,
          face: _look,
        ),
      ));

  void _openChatRequested() {
    if (mounted) unawaited(_openChat());
  }

  @override
  Widget build(BuildContext context) => HomePage(
    name: _name,
    avatarUrl: _bot?.avatarUrl,
    loading: _botLoading && _bot == null,
    loadError: _bot == null ? _botError : null,
    onRetry: _loadProfile,
    overlay: _overlay,
    onOpenBotProfile: _openBotProfile,
    onOpenSettings: _openSettings,
    onOpenChat: _openChat,
    look: _look,
    onSaveLook: _saveLook,
  );
}
