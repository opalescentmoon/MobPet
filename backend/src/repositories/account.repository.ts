// Data access for accounts, sessions, the bot profile, user settings, push
// devices and inactivity tracking.
//
// The services (auth, profile, inactivity) hold the rules; a repository only
// reads and writes rows. PrismaAccountRepository (prisma-account.repository.ts)
// is the real one. Tests use the in-memory one in test/support, so the rules
// are tested without a database and the Prisma queries by the integration
// tests (TEST_DATABASE_URL).
//
// Every method that takes a userId scopes its query to that user: callers pass
// the id from the authenticated session, never one from the request body.

import type { OutfitSlot, WornItem } from '../config/wardrobe-catalog.js';

export type AppearanceTheme = 'SYSTEM' | 'LIGHT' | 'DARK';
export type PushPlatform = 'android' | 'ios';

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  /** The nickname the companion calls the user. */
  displayName: string | null;
  /** "YYYY-MM-DD" or null. */
  birthday: string | null;
  deletedAt: Date | null;
}

export interface SessionRecord {
  id: string;
  userId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date;
}

export interface SettingsRecord {
  userId: string;
  theme: AppearanceTheme;
  notificationEnabled: boolean;
  activeCharacterId: string | null;
  lastChatActivityAt: Date | null;
  inactivityNotifiedAt: Date | null;
}

export interface CharacterRecord {
  id: string;
  ownerId: string;
  name: string;
  gender: string | null;
  bio: string;
  personality: string;
  styleRules: string[];
  userNickname: string | null;
  additionalPrompt: string | null;
}

export interface NewCharacter {
  name: string;
  gender: string | null;
  bio: string;
  personality: string;
  styleRules: string[];
}

export interface CharacterPatch {
  name?: string;
  gender?: string | null;
  bio?: string;
  personality?: string;
}

export interface ProfileSettingsPatch {
  displayName?: string | null;
  birthday?: string | null;
  theme?: AppearanceTheme;
  notificationEnabled?: boolean;
}

export interface InactiveCandidate {
  userId: string;
  lastChatActivityAt: Date;
}

/** A unique constraint refused the write. `field` says which one. */
export class UniqueViolationError extends Error {
  constructor(readonly field: 'username' | 'email') {
    super(`${field} is already taken`);
    this.name = 'UniqueViolationError';
  }
}

/** One stored chat message, as the app shows it again. */
export interface StoredChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: Date;
}

/** A user message and the companion's reply to it, stored together. */
export interface ChatExchange {
  userMessage: string;
  reply: string;
  /** Classification categories of the user message (never the prompt). */
  safetyCategories: string[];
}

export interface AccountRepository {
  // --- Accounts ------------------------------------------------------------
  /**
   * One transaction: the user, their settings and their first character
   * (slot 1, set as the active character). Throws UniqueViolationError.
   */
  createAccount(input: {
    username: string;
    email: string;
    passwordHash: string;
    character: NewCharacter;
  }): Promise<UserRecord>;
  /** A live (not deleted) user by lower-case username or email. */
  findUserByLogin(identifier: string): Promise<UserRecord | null>;
  /** A live (not deleted) user. */
  findUserById(userId: string): Promise<UserRecord | null>;
  /** Throws UniqueViolationError('email'). */
  updateEmail(userId: string, email: string): Promise<void>;
  updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
  /**
   * Soft-deletes the account in one transaction: sets deletedAt, revokes every
   * session, removes every push device and turns notifications off. Content
   * (characters, conversations) is kept, as the soft-delete policy requires.
   */
  softDeleteUser(userId: string, now: Date): Promise<void>;

  // --- Sessions ------------------------------------------------------------
  createSession(input: { userId: string; tokenHash: string; expiresAt: Date }): Promise<SessionRecord>;
  /** The session for this token hash, with its user, whatever its state. */
  findSessionByTokenHash(tokenHash: string): Promise<{ session: SessionRecord; user: UserRecord } | null>;
  touchSession(sessionId: string, now: Date): Promise<void>;
  /** Revokes one session and removes the push devices it registered. */
  revokeSession(sessionId: string, now: Date): Promise<void>;
  /**
   * Revokes every live session of the user and removes their push devices,
   * except `keepPushDevicesOf`'s devices, which move to `moveDevicesTo`.
   */
  revokeAllSessions(userId: string, now: Date, carry?: { keepPushDevicesOf: string; moveDevicesTo: string }): Promise<void>;

  // --- Settings and bot profile -------------------------------------------
  getSettings(userId: string): Promise<SettingsRecord | null>;
  updateProfileSettings(userId: string, patch: ProfileSettingsPatch): Promise<void>;
  /** The user's active, live character, or their lowest-slot live one. */
  getActiveCharacter(userId: string): Promise<CharacterRecord | null>;
  /**
   * Updates a character owned by `userId` (0 rows if it is not theirs) and,
   * in the same transaction, records a CharacterPromptVersion snapshot when an
   * instruction field changed. Returns the updated character or null.
   */
  updateCharacter(userId: string, characterId: string, patch: CharacterPatch): Promise<CharacterRecord | null>;

  // --- Wardrobe ------------------------------------------------------------
  /**
   * The catalog slug worn in each slot of the character's equipped outfit.
   * Null when nothing is equipped yet, or the character is not a live
   * character of `userId`.
   */
  getEquippedItems(userId: string, characterId: string): Promise<Partial<Record<OutfitSlot, string>> | null>;
  /**
   * One transaction: creates the catalog rows that don't exist yet (by slug),
   * creates and equips the character's outfit on first save, and replaces
   * its items with `items`. False (nothing written) when the character is not
   * a live character of `userId`.
   */
  saveEquippedItems(userId: string, characterId: string, items: WornItem[]): Promise<boolean>;

  // --- Chat history -------------------------------------------------------
  /**
   * Stores a user message and its reply in the character's conversation
   * (created on first use), in one transaction. False when the character is
   * not the user's own live one.
   */
  appendChatExchange(userId: string, characterId: string, exchange: ChatExchange, now: Date): Promise<boolean>;
  /** The latest [limit] messages with the character, oldest first. */
  listChatMessages(userId: string, characterId: string, limit: number): Promise<StoredChatMessage[]>;

  // --- Activity and push --------------------------------------------------
  /** A user chat message arrived: the quiet period restarts. */
  recordChatActivity(userId: string, now: Date): Promise<void>;
  /** Registers (or moves) a device token to this user and session. */
  upsertPushDevice(input: { userId: string; sessionId: string; token: string; platform: PushPlatform }): Promise<void>;
  /** Removes a token, only if it belongs to the user. */
  removePushDevice(userId: string, token: string): Promise<void>;
  /** The provider said the token is dead: remove it whoever owns it. */
  deletePushToken(token: string): Promise<void>;
  listPushTokens(userId: string): Promise<string[]>;

  // --- Inactivity notifications --------------------------------------------
  /** Notifications on, quiet since before `cutoff`, not yet notified. */
  findInactiveCandidates(cutoff: Date, limit: number): Promise<InactiveCandidate[]>;
  /**
   * Compare-and-set: marks the quiet period as notified only if the user is
   * still quiet since exactly `lastChatActivityAt`, still has notifications
   * on and was not notified yet. True when this caller won the claim.
   */
  claimInactivityNotification(userId: string, lastChatActivityAt: Date, now: Date): Promise<boolean>;
  /** Undo a claim whose delivery failed, so a later run can try again. */
  releaseInactivityClaim(userId: string, claimedAt: Date): Promise<void>;
}
