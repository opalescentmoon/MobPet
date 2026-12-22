# MobPet mobile

Flutter app for the chibi AI companion. After sign-in the **landing page** opens: the companion
in the middle, its picture top left (Bot Profile), Settings / Chat / Wardrobe top right, and
**Show Mochi** at the bottom, which puts the companion on screen over other apps (Android).

## Run

The app uses the **offline mock** by default. To talk to the backend, pass its URL:

```sh
# 1. Backend (see ../backend/README.md)
cd ../backend && npm run dev          # real Gemma, needs GEMMA_API_KEY in .env
#   or:            npm run dev:fake   # fake AI on :3001, no key needed

# 2. App
cd ../mobile
flutter run --dart-define=CHAT_API_BASE_URL=http://10.0.2.2:3000   # Android emulator
flutter run --dart-define=CHAT_API_BASE_URL=http://localhost:3000  # iOS simulator
#   physical device: use your computer's LAN IP, e.g. http://192.168.1.20:3000
```

- **`CHAT_LOCALE`** (default `id`) picks the region whose crisis contacts the backend returns.
- **Plain `http://`** is allowed only for development: Android debug builds and iOS local networking. Use `https` in production.
- **No API keys:** the app holds none. The backend keeps the Gemma credentials.

### Two modes

- **Offline preview** (no `CHAT_API_BASE_URL`): mock replies, and Bot Profile / User Settings edits
  kept in memory. There is no account here, so Account Management is shown disabled and there is no
  Sign Out.
- **With a backend**: the sign-in screen comes first. The profile, settings and session live on the
  server. The session token is kept in secure storage.

### Push notifications (optional)

The 3-day inactivity message needs Firebase. Create a Firebase project and add an Android app with
package id `com.mobpet.mobile`. Then pass the app's **public** config as defines.
No `google-services.json` and no Gradle plugin are needed:

```sh
flutter run --dart-define=CHAT_API_BASE_URL=http://10.0.2.2:3000 \
  --dart-define=FIREBASE_API_KEY=... --dart-define=FIREBASE_APP_ID=1:...:android:... \
  --dart-define=FIREBASE_MESSAGING_SENDER_ID=... --dart-define=FIREBASE_PROJECT_ID=...
```

Without these defines push stays off and everything else still works. The **service account**
that sends messages goes in the backend's env (`FCM_SERVICE_ACCOUNT_FILE`), never in the app.

### Mobile pet overlay (Android)

"Show Mochi" starts `PetOverlayService` (`android/app/src/main/kotlin/com/mobpet/mobile/overlay/`):
a foreground service that adds a small window above other apps. The Flutter side talks to it over
the `mobpet/pet_overlay` MethodChannel (`lib/services/pet_overlay_platform.dart`,
`lib/controllers/pet_overlay_controller.dart`).

- **Permission:** "Display over other apps" (`SYSTEM_ALERT_WINDOW`). The app explains it and opens
  the system screen; once allowed and back in the app, the companion appears.
  To skip the screen on an emulator: `adb shell appops set com.mobpet.mobile SYSTEM_ALERT_WINDOW allow`.
- **While shown:** an ongoing notification ("Mochi is on your screen", with **Hide**). The
  companion wanders a little, can be dragged, a tap opens MobPet, and its × hides it. The button
  on the landing page turns into **Hide Mochi**. Starting twice never makes a second window.
- **Placeholder:** a rose oval until the chibi artwork exists (`PetOverlayView.kt`); the movement
  is a simple wander, not a walking animation.
- **Not on iOS:** iOS does not allow drawing over other apps; the button says so there.
- **Play Store note:** the service uses the `specialUse` foreground service type (Android 14+),
  which needs a short justification when publishing on Google Play.

**Mock triggers** (only with the mock service):
- `simulate_error` shows the failed/retry state.
- `simulate_crisis` shows the crisis card, with a fake example number.

## Tests

```sh
flutter test                  # unit + widget tests (integration tests are skipped)

# End-to-end against the real backend app (fake AI):
cd ../backend && npm run dev:fake &
cd ../mobile && flutter test test/integration --dart-define=BACKEND_URL=http://localhost:3001
```

## Chat architecture

```
ChatPage (pages/chat.dart)
  └─ ChatController (controllers/)        session state, send/retry, crisis-card logic
       ├─ MessageFilter (services/)        input shape only: empty / too long
       └─ ChatService (services/)
            ├─ ApiChatService              POST /api/chat on the Hono backend
            └─ MockChatService             canned replies for offline UI work
```

- **No content blocking:** the app never blocks a message because of its content. The backend always forwards it to the model with the right safety instructions and returns a reply.
- **Message sent unchanged:** the message goes out exactly as typed.
- **Crisis card:** shown when the backend's structured `safety.showCrisisResources` is `true`, never based on the reply text. It appears under the reply.
  - Tap a number to open the dialer; long-press to copy it.
  - The same card isn't repeated within 12 messages.
  - When the AI fails on a risky message, the backend's `supportFallback` is shown the same way.
- **Errors:** network, timeout, server and malformed-response errors mark the message *Not delivered · Tap to retry*. The chat stays usable.

The API contract is documented in `../backend/README.md`.
