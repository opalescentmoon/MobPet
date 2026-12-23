// In-memory AccountRepository for unit tests. It mirrors the database rules
// the services rely on (unique username/email/token, ownership filters, soft
// delete, the compare-and-set claim); the real queries are covered by
// test/accounts.integration.test.ts against PostgreSQL.
import { randomUUID } from 'node:crypto';

import type { OutfitSlot, WornItem } from '../../src/config/wardrobe-catalog.js';
import {
  UniqueViolationError,
  type AccountRepository,
  type CharacterPatch,
  type CharacterRecord,
  type ChatExchange,
  type InactiveCandidate,
  type NewCharacter,
  type ProfileSettingsPatch,
  type PushPlatform,
  type SessionRecord,
  type SettingsRecord,
  type StoredChatMessage,
  type UserRecord,
} from '../../src/repositories/account.repository.js';

interface StoredSession extends SessionRecord {
  tokenHash: string;
}

interface StoredDevice {
  userId: string;
  sessionId: string;
  token: string;
  platform: PushPlatform;
}

export class MemoryAccountRepository implements AccountRepository {
  users = new Map<string, UserRecord>();
  sessions = new Map<string, StoredSession>();
  settings = new Map<string, SettingsRecord>();
  characters = new Map<string, CharacterRecord & { slot: number; deletedAt: Date | null; isArchived?: boolean }>();
  promptVersions: { characterId: string; version: number; bio: string; personality: string }[] = [];
  devices = new Map<string, StoredDevice>();

  // --- Accounts ------------------------------------------------------------

  async createAccount(input: { username: string; email: string; passwordHash: string; character: NewCharacter }) {
    for (const u of this.users.values()) {
      if (u.username === input.username) throw new UniqueViolationError('username');
      if (u.email === input.email) throw new UniqueViolationError('email');
    }
    const user: UserRecord = {
      id: randomUUID(),
      username: input.username,
      email: input.email,
      passwordHash: input.passwordHash,
      displayName: null,
      birthday: null,
      deletedAt: null,
    };
    this.users.set(user.id, user);
    const character = {
      id: randomUUID(),
      ownerId: user.id,
      slot: 1,
      deletedAt: null,
      name: input.character.name,
      gender: input.character.gender,
      bio: input.character.bio,
      personality: input.character.personality,
      styleRules: [...input.character.styleRules],
      userNickname: null,
      additionalPrompt: null,
    };
    this.characters.set(character.id, character);
    this.promptVersions.push({ characterId: character.id, version: 1, bio: character.bio, personality: character.personality });
    this.settings.set(user.id, {
      userId: user.id,
      theme: 'SYSTEM',
      notificationEnabled: true,
      activeCharacterId: character.id,
      lastChatActivityAt: null,
      inactivityNotifiedAt: null,
    });
    return { ...user };
  }

  async findUserByLogin(identifier: string) {
    const key = identifier.includes('@') ? 'email' : 'username';
    const user = [...this.users.values()].find((u) => u[key] === identifier && !u.deletedAt);
    return user ? { ...user } : null;
  }

  async findUserById(userId: string) {
    const user = this.users.get(userId);
    return user && !user.deletedAt ? { ...user } : null;
  }

  async updateEmail(userId: string, email: string) {
    if ([...this.users.values()].some((u) => u.email === email && u.id !== userId)) {
      throw new UniqueViolationError('email');
    }
    const user = this.users.get(userId);
    if (user && !user.deletedAt) user.email = email;
  }

  async updatePasswordHash(userId: string, passwordHash: string) {
    const user = this.users.get(userId);
    if (user && !user.deletedAt) user.passwordHash = passwordHash;
  }

  async softDeleteUser(userId: string, now: Date) {
    const user = this.users.get(userId);
    if (user && !user.deletedAt) user.deletedAt = now;
    await this.revokeAllSessions(userId, now);
    const settings = this.settings.get(userId);
    if (settings) settings.notificationEnabled = false;
  }

  // --- Sessions ------------------------------------------------------------

  async createSession(input: { userId: string; tokenHash: string; expiresAt: Date }) {
    const session: StoredSession = { id: randomUUID(), revokedAt: null, lastUsedAt: new Date(0), ...input };
    this.sessions.set(session.id, session);
    return { ...session };
  }

  async findSessionByTokenHash(tokenHash: string) {
    const session = [...this.sessions.values()].find((s) => s.tokenHash === tokenHash);
    const user = session && this.users.get(session.userId);
    return session && user ? { session: { ...session }, user: { ...user } } : null;
  }

  async touchSession(sessionId: string, now: Date) {
    const s = this.sessions.get(sessionId);
    if (s) s.lastUsedAt = now;
  }

  async revokeSession(sessionId: string, now: Date) {
    const s = this.sessions.get(sessionId);
    if (s && !s.revokedAt) s.revokedAt = now;
    for (const [token, d] of this.devices) if (d.sessionId === sessionId) this.devices.delete(token);
  }

  async revokeAllSessions(userId: string, now: Date, carry?: { keepPushDevicesOf: string; moveDevicesTo: string }) {
    for (const [token, d] of this.devices) {
      if (d.userId !== userId) continue;
      if (carry && d.sessionId === carry.keepPushDevicesOf) d.sessionId = carry.moveDevicesTo;
      else this.devices.delete(token);
    }
    for (const s of this.sessions.values()) {
      if (s.userId === userId && !s.revokedAt && s.id !== carry?.moveDevicesTo) s.revokedAt = now;
    }
  }

  // --- Settings and bot profile -------------------------------------------

  async getSettings(userId: string) {
    const s = this.settings.get(userId);
    return s ? { ...s } : null;
  }

  async updateProfileSettings(userId: string, patch: ProfileSettingsPatch) {
    const user = this.users.get(userId);
    if (user && !user.deletedAt) {
      if (patch.displayName !== undefined) user.displayName = patch.displayName;
      if (patch.birthday !== undefined) user.birthday = patch.birthday;
    }
    const s = this.settings.get(userId);
    if (s) {
      if (patch.theme !== undefined) s.theme = patch.theme;
      if (patch.notificationEnabled !== undefined) s.notificationEnabled = patch.notificationEnabled;
    }
  }

  /** Test helper: another character for [ownerId] in [slot]. */
  addCharacter(ownerId: string, slot: number, name: string, extra: { isArchived?: boolean; deletedAt?: Date } = {}) {
    const character = {
      id: randomUUID(),
      ownerId,
      slot,
      deletedAt: extra.deletedAt ?? null,
      isArchived: extra.isArchived ?? false,
      name,
      gender: null,
      bio: '',
      personality: '',
      styleRules: [],
      userNickname: null,
      additionalPrompt: null,
    };
    this.characters.set(character.id, character);
    return character;
  }

  async getActiveCharacter(userId: string) {
    const live = [...this.characters.values()].filter((c) => c.ownerId === userId && !c.deletedAt && !c.isArchived);
    const activeId = this.settings.get(userId)?.activeCharacterId;
    const found = live.find((c) => c.id === activeId) ?? live.sort((a, b) => a.slot - b.slot)[0];
    return found ? toRecord(found) : null;
  }

  /** Equipped outfit per character: slug per slot. */
  equipped = new Map<string, Partial<Record<OutfitSlot, string>>>();
  /** Catalog rows created, by slug (to check they are created once). */
  catalog = new Map<string, WornItem['category']>();
  saveCount = 0;

  private ownsLive(userId: string, characterId: string) {
    const c = this.characters.get(characterId);
    return !!c && c.ownerId === userId && !c.deletedAt;
  }

  async getEquippedItems(userId: string, characterId: string) {
    if (!this.ownsLive(userId, characterId)) return null;
    const slots = this.equipped.get(characterId);
    return slots ? { ...slots } : null;
  }

  async saveEquippedItems(userId: string, characterId: string, items: WornItem[]) {
    if (!this.ownsLive(userId, characterId)) return false;
    this.saveCount++;
    for (const i of items) if (!this.catalog.has(i.slug)) this.catalog.set(i.slug, i.category);
    this.equipped.set(characterId, Object.fromEntries(items.map((i) => [i.slot, i.slug])));
    return true;
  }

  async updateCharacter(userId: string, characterId: string, patch: CharacterPatch) {
    const c = this.characters.get(characterId);
    if (!c || c.ownerId !== userId || c.deletedAt) return null;
    const before = { bio: c.bio, personality: c.personality };
    Object.assign(c, patch);
    if (c.bio !== before.bio || c.personality !== before.personality) {
      const version = Math.max(0, ...this.promptVersions.filter((v) => v.characterId === c.id).map((v) => v.version)) + 1;
      this.promptVersions.push({ characterId: c.id, version, bio: c.bio, personality: c.personality });
    }
    return toRecord(c);
  }

  // --- Activity and push --------------------------------------------------

  /** Stored chat messages per character (one conversation each), oldest first. */
  messages = new Map<string, (StoredChatMessage & { safetyCategories: string[] })[]>();

  async appendChatExchange(userId: string, characterId: string, exchange: ChatExchange, now: Date) {
    if (!this.ownsLive(userId, characterId)) return false;
    const list = this.messages.get(characterId) ?? [];
    list.push(
      { id: randomUUID(), role: 'user', content: exchange.userMessage, createdAt: now, safetyCategories: exchange.safetyCategories },
      { id: randomUUID(), role: 'assistant', content: exchange.reply, createdAt: now, safetyCategories: [] },
    );
    this.messages.set(characterId, list);
    return true;
  }

  async listChatMessages(userId: string, characterId: string, limit: number) {
    if (!this.ownsLive(userId, characterId)) return [];
    return (this.messages.get(characterId) ?? []).slice(-limit).map(({ id, role, content, createdAt }) => ({ id, role, content, createdAt }));
  }

  async recordChatActivity(userId: string, now: Date) {
    const s = this.settings.get(userId);
    if (s) {
      s.lastChatActivityAt = now;
      s.inactivityNotifiedAt = null;
    }
  }

  async upsertPushDevice(input: { userId: string; sessionId: string; token: string; platform: PushPlatform }) {
    this.devices.set(input.token, { ...input });
  }

  async removePushDevice(userId: string, token: string) {
    if (this.devices.get(token)?.userId === userId) this.devices.delete(token);
  }

  async deletePushToken(token: string) {
    this.devices.delete(token);
  }

  async listPushTokens(userId: string) {
    return [...this.devices.values()].filter((d) => d.userId === userId).map((d) => d.token);
  }

  // --- Inactivity notifications --------------------------------------------

  async findInactiveCandidates(cutoff: Date, limit: number): Promise<InactiveCandidate[]> {
    return [...this.settings.values()]
      .filter((s) => s.notificationEnabled && s.lastChatActivityAt && s.lastChatActivityAt < cutoff && !s.inactivityNotifiedAt)
      .sort((a, b) => a.lastChatActivityAt!.getTime() - b.lastChatActivityAt!.getTime())
      .slice(0, limit)
      .map((s) => ({ userId: s.userId, lastChatActivityAt: s.lastChatActivityAt! }));
  }

  async claimInactivityNotification(userId: string, lastChatActivityAt: Date, now: Date) {
    const s = this.settings.get(userId);
    if (
      !s ||
      !s.notificationEnabled ||
      s.inactivityNotifiedAt ||
      s.lastChatActivityAt?.getTime() !== lastChatActivityAt.getTime()
    ) {
      return false;
    }
    s.inactivityNotifiedAt = now;
    return true;
  }

  async releaseInactivityClaim(userId: string, claimedAt: Date) {
    const s = this.settings.get(userId);
    if (s && s.inactivityNotifiedAt?.getTime() === claimedAt.getTime()) s.inactivityNotifiedAt = null;
  }
}

function toRecord(c: CharacterRecord): CharacterRecord {
  return {
    id: c.id,
    ownerId: c.ownerId,
    name: c.name,
    gender: c.gender,
    bio: c.bio,
    personality: c.personality,
    styleRules: [...c.styleRules],
    userNickname: c.userNickname,
    additionalPrompt: c.additionalPrompt,
  };
}
