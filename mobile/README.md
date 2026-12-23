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
- **While shown:** an ongoing notification ("Mochi is on your screen", with **Hide**). Only the
  chibi is on screen. It walks to a nearby spot, rests (idle), walks again. The button on the
  landing page turns into **Hide Mochi**. Starting twice never makes a second window.
  - **Tap once:** it stops, stands idle and shows a small ×; tap the × to hide it. After 3 s the ×
    goes away and it roams again.
  - **Double-tap:** opens MobPet.
  - **Drag:** it stands still while carried, facing the way it's dragged.

### The chibi

The companion is drawn from the layered artwork in `assets/characters/`: every PNG is a 512×512
layer on one shared canvas, so stacking them in order makes the character.

- `lib/models/chibi.dart`: `ChibiLook` (hair style and colour, eyes, iris, mouth, top, bottom,
  accessory; the default colours and first options for now) turns into the list of layers;
  `ChibiPose` is the idle (breathing, swaying, blinking, floating halo) and walking (front leg
  steps first, crossing in front, then the back leg) movement. Back limbs (`R_`) are behind the
  body, front limbs (`L_`) in front. Skin that clothes cover is cut off (the body below the shirt
  hem, the legs above the trouser hem) so it never shows when the legs split; new tops and
  bottoms need their hem rows added in `ChibiLook`.
- `lib/widgets/chibi/chibi_figure.dart`: draws and animates it in the app (landing page).
- `android/.../overlay/ChibiSprite.kt`: draws it in the overlay, from the same files and the
  layer list Flutter sends. Its rig and poses repeat the Dart ones: change both together.
- New artwork: keep the 512×512 canvas and the file naming, and add any new folder to
  `pubspec.yaml` (Flutter does not include subfolders).
- **Not on iOS:** iOS does not allow drawing over other apps; the button says so there.
- **Play Store note:** the service uses the `specialUse` foreground service type (Android 14+),
  which needs a short justification when publishing on Google Play.

**Mock triggers** (only with the mock service):
- `simulate_error` shows the failed/retry state.
- `simulate_crisis` shows the crisis card, with a fake example number.

### The Wardrobe

The Wardrobe button opens a sheet over the lower half of the landing page. The three buttons fade
away and the companion moves up above it: that companion (the same `ChibiFigure`) is the live
preview.

- **Tabs** (scroll sideways): Front hair, Back hair, Eyes, Mouth, Tops, Bottoms, Accessories. No
  Brows tab: the artwork has one brow.
- **Colour row:** hair colours on both hair tabs (one colour for both layers), iris colours on
  Eyes. Hidden for the other tabs.
- **Grid:** each option is a picture of the companion wearing it (`ChibiFigure` with a `view`
  crop). Accessories starts with **Remove**.
- **Profile picture:** the companion's face, cropped from the saved look (`ChibiFace`), is the
  default picture on the landing page, Bot Profile and chat header. It's drawn on the device, so
  nothing is uploaded or stored when a look is saved. An uploaded picture (`avatarUrl`, once
  uploads exist) always shows instead and is never replaced; the face only shows behind it if
  the picture can't be loaded.
- Any front hair goes with any back hair. A top is its body piece and both sleeves, and a bottom is
  both legs, so clothes can't mismatch.
- **Draft and saved:** choosing only changes the draft (`WardrobeController`). The round ✓ saves
  it (`PUT /api/me/character/appearance`) and closes. An unchanged look closes without a request.
  A failed save stays open with the reason. Swiping down, tapping above the sheet or Back with
  unsaved changes asks first: **Keep editing** or **Discard**.
- The saved look loads with the landing page (`GET /api/me/character/appearance`). A companion
  already on screen (overlay) changes to it after Save. The offline preview keeps it in memory.
- Adding an option: the artwork (on the shared 512 canvas), its value in `ChibiLook`, the tab in
  `models/wardrobe.dart`, and its id in `backend/src/config/wardrobe-catalog.ts`.

### Chat history

The server saves every message and reply (signed in only). When the app starts it loads the latest
100 (`GET /api/me/character/messages`) and puts them before anything already on screen, so the chat
is still there after Sign Out and signing back in, or on another phone. They are sent as history
with the next message like any other. Notices, failed messages and crisis cards are not saved. If
the history can't load, the chat still works, just without the earlier messages. The offline
preview keeps no chat between launches.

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
