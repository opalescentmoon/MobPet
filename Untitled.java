Fix and adjust the Prisma 8 data contract for MobPet (PostgreSQL).

Read first: the schema file, backend/docs/database.md and
backend/docs/project-context.md.

PRODUCT DECISIONS (these override the current schema and docs)
- Small project for personal use / an assignment. Keep it simple.
- Chat is the focus. Messages are text only. English only.
- Sign in with username or email, plus password. No OAuth, no email verification.
- No relationship levels. No rarity, prices, inventory or unlocking:
  all outfits are available to every character.
- A user can have at most 3 characters.
- The character can appear on top of other apps, like a shimeji.

CHANGES
1. Broken leftovers
   - Remove the check "user_settings_language_not_empty" (field "language" is gone).
   - Remove the check "clothing_price_non_negative" (field "price" is gone).
2. Accounts
   - Add User.username: required, unique, stored lower-case, 3-30 characters,
     no "@" (so login can tell it apart from an email). Add CHECK constraints.
   - Make passwordHash required and remove the OAuth comment.
3. Text-only messages
   - Remove MessageAttachment, AttachmentType, MessageContentType,
     Message.contentType, MESSAGE_ATTACHMENT in MediaCategory, and all
     related relation fields.
4. Wardrobe
   - Remove CharacterWardrobeItem and its relations.
   - OutfitItem references ClothingItem directly through the existing
     (clothingItemId, category) foreign key. Make sure clothingItemId is indexed.
   - Keep ClothingItem, Outfit, OutfitItem and EquippedOutfit.
5. Max 3 characters, enforced by the database
   - Add Character.slot (Int, required) with CHECK slot BETWEEN 1 AND 3.
   - Add a partial unique index on (ownerId, slot) WHERE deletedAt IS NULL.
   - Archived characters still count. Deleted ones free their slot.
6. Active character and overlay
   - Add UserSettings.overlayEnabled (Boolean, default false).
   - Add UserSettings.activeCharacterId (optional). It must belong to the same
     user: composite foreign key (activeCharacterId, userId) to
     Character (id, ownerId), onDelete Restrict. Note in the docs that the app
     must clear it when that character is deleted.
7. Cleanup
   - Delete all commented-out models, fields and enum values, including
     the relationship models and the "gausah" note.
   - Update comments that still mention OAuth, inventory, unlocking or
     progression.

DO NOT
- Add new features or tables beyond the list above.
- Change the chat code, GenerationRequest logic or safety tables, except where
  a removed field forces it (tell me first).
- Edit migrations that were already applied. Create a new one.
- Reset or drop any database without asking me. Check that the development
  database is really empty before applying anything.

FINISH BY
- Validating the contract and generating the migration with the commands
  already used in this repo.
- Searching the code for anything that uses the removed names.
- Updating backend/docs/database.md.
- Explaining each change to me in simple words (I'm new to backend).
  If something here conflicts with how the repo or Prisma 8 works, stop and ask.