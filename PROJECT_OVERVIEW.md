# MobPet: what the project is

A plain-language description of the project. It is not a technical document. For the technical side, see `backend/docs/project-context.md` and `backend/docs/database.md`.

**How reliable this is:** it is built from your briefs, your product decisions, the database design and the chat code I worked on. I haven't studied the Flutter screens or art. Anything marked *(inferred)* is my reading, not something you told me.

Last updated: 2026-12-17.

---

## The idea

MobPet is a **small-scale mobile AI companion app**, made for personal use or as an assignment. A person chats with a virtual character, and the character answers using an AI model (Google's Gemini). It works like a pet or friend that lives on your phone and talks back, and it can appear **on top of other apps**, like a shimeji.

**Chat is the focus.** Customisation is deliberately small.

## Product decisions

- **Text only.** Messages are plain text. No images, audio or files in chat.
- **English only.** There is no language setting.
- **Simple accounts.** Sign in with a username or an email, plus a password. No Google or other external sign-in, and no email verification.
- **Simple password reset, without sending email.** The app shows the account's masked email (for example `a***@gmail.com`) and asks the user to type the full email. If it is correct, the user may set a new password. If it is wrong, the app says so and goes no further. From the 6th wrong email on, the user must wait before trying again, and the wait grows each time: 30 seconds, then 1 minute, then 2 minutes, and so on (at most an hour). A correct email clears it.
- **Up to 3 characters per user.** The limit is enforced by the database, not just the app.
- **On top of other apps.** A user can switch the overlay on and choose which character appears.
- **Light customisation.** Only the character's profile picture and the landing page after sign-in.
- **No game mechanics.** No relationship levels, no rarity, prices, inventory or unlocking. Any outfit in the catalogue is available to every character.
- **Small scale.** No payments and no subscriptions.

## What a user can do

- **Create an account and sign in** by username or email, and reset the password as described above.
- **Make up to three characters.** For each one they choose a name, nickname, gender, a short bio, a personality, extra instructions, and a list of style rules that shape how the character talks. There are limits on how long each field can be. A profile picture can be set.
- **Choose an active character** and turn the on-top-of-other-apps overlay on or off.
- **Chat with a character.** Messages go to the AI and the reply comes back. The app can retry a failed message, cancel one in progress, and it won't send the same message twice by accident.
- **Be remembered.** The design lets a character keep memories about the user and the conversations, so it can refer back to them later.
- **Be kept safe.** The app classifies messages for safety. If a user seems to be in distress, it can show crisis contacts suited to their locale.

## What exists today, and what doesn't

**Built and working**

- The Flutter mobile app and a backend server that talks to the AI.
- Chat with retry, cancel and duplicate-protection.
- Safety classification and the crisis-support behaviour.
- A complete database design (22 tables) for accounts, characters, chat, memory, outfits, images and safety. It exists in a development database and is empty. It already enforces the rules above: the 3-character limit, the username and email rules, the password-reset attempt counter and wait, and a character belonging to only one user.

**Designed in the database but not built yet**

- Registration, sign-in and password reset screens and endpoints.
- Saving chats. Chat currently stores nothing permanently, so conversations are lost when the server restarts. The database storage for it is ready and tested, but chat isn't connected to it.
- The character overlay, the 3-character screens, the landing page and the profile-picture upload.
- Memory. It exists as tables only.
- Outfits. The tables exist (every outfit available to every character), but outfits are not a focus and have no screens.

**Deliberately left out**

- Payments and subscriptions.
- Relationship levels and progression.
- Rarity, prices, inventory and unlocking of outfits.
- Images, audio and files in chat.
- Storing image files or API keys in the database.

## Who it is for

Personal use and an assignment, so a very small audience *(inferred from "small scale")*. Because users may confide in the companion, the project still takes safety seriously. That shows in the crisis contacts, the safety classifier, and the rules that keep one user's data from ever being linked to another's.

## Principles behind the choices

- **Privacy first.** Each user's data is tied to them in a way the database itself enforces.
- **Nothing is lost by accident.** Deleting is "soft" (marked as deleted), so data can be recovered. A deleted character frees its slot.
- **No double replies.** Sending the same message twice, or two servers handling one message, still produces one reply.
- **The secret key stays on the server.** The phone never holds the AI key.
- **Keep it simple.** Features that don't serve chat were removed rather than hidden.

## Where the code lives

- `mobile/`: the Flutter app people install.
- `backend/`: the server that talks to the AI and the database.
- `backend/docs/`: technical documents.

## What I don't know

- The product's name, branding and visual style, and whether the character is a literal pet, a person or an avatar.
- What the landing page after sign-in should show.
- Whether the wait after wrong emails (30 seconds, doubling, at most an hour) is what you want exactly; it is easy to change.
- Which screens must be ready first.
- How memory should feel to the user, as opposed to how it is stored.

If you tell me any of these, I'll update this file.
