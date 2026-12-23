// AccountRepository on PostgreSQL through Prisma ORM 8. See
// account.repository.ts for what each method promises.
//
// Every multi-row change is one transaction. Ownership is part of every
// query's filter (ownerId / userId), and the composite foreign keys in the
// contract back that up: a character can only be made active by its owner.
import type { OutfitSlot, WornItem } from '../config/wardrobe-catalog.js';
import type { Db } from '../prisma/db.js';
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
} from './account.repository.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const USER_FIELDS = ['id', 'username', 'email', 'passwordHash', 'displayName', 'birthday', 'deletedAt'] as const;
const CHARACTER_FIELDS = [
  'id',
  'ownerId',
  'name',
  'gender',
  'bio',
  'personality',
  'styleRules',
  'userNickname',
  'additionalPrompt',
] as const;

function uniqueField(error: unknown): 'username' | 'email' | 'token' | null {
  const e = error as { sqlState?: string; code?: string; constraint?: string; message?: string } | undefined;
  if (e?.sqlState !== '23505' && e?.code !== '23505') return null;
  const text = `${e.constraint ?? ''} ${e.message ?? ''}`;
  if (/User_username_key/.test(text)) return 'username';
  if (/User_email_key/.test(text)) return 'email';
  if (/PushDevice_token_key/.test(text)) return 'token';
  return null;
}

export class PrismaAccountRepository implements AccountRepository {
  constructor(private readonly db: Db) {}

  // --- Accounts ------------------------------------------------------------

  async createAccount(input: {
    username: string;
    email: string;
    passwordHash: string;
    character: NewCharacter;
  }): Promise<UserRecord> {
    try {
      return await this.db.transaction(async (tx) => {
        const user = await tx.orm.public.User.create({
          username: input.username,
          email: input.email,
          passwordHash: input.passwordHash,
        });
        const character = await tx.orm.public.Character.create({
          ownerId: user.id,
          slot: 1,
          name: input.character.name,
          gender: input.character.gender,
          bio: input.character.bio,
          personality: input.character.personality,
          styleRules: input.character.styleRules,
        });
        await tx.orm.public.CharacterPromptVersion.create({
          characterId: character.id,
          version: 1,
          bioSnapshot: input.character.bio,
          personalitySnapshot: input.character.personality,
          styleRulesSnapshot: input.character.styleRules,
        });
        await tx.orm.public.UserSettings.create({ userId: user.id, activeCharacterId: character.id });
        return toUser(user);
      });
    } catch (error) {
      const field = uniqueField(error);
      if (field === 'username' || field === 'email') throw new UniqueViolationError(field);
      throw error;
    }
  }

  async findUserByLogin(identifier: string): Promise<UserRecord | null> {
    const column = identifier.includes('@') ? 'email' : 'username';
    const row = await this.db.orm.public.User.where({ [column]: identifier })
      .where((u) => u.deletedAt.isNull())
      .select(...USER_FIELDS)
      .first();
    return row ? toUser(row) : null;
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    const row = await this.db.orm.public.User.where({ id: userId })
      .where((u) => u.deletedAt.isNull())
      .select(...USER_FIELDS)
      .first();
    return row ? toUser(row) : null;
  }

  async updateEmail(userId: string, email: string): Promise<void> {
    try {
      await this.db.orm.public.User.where({ id: userId })
        .where((u) => u.deletedAt.isNull())
        .updateAndCount({ email });
    } catch (error) {
      if (uniqueField(error) === 'email') throw new UniqueViolationError('email');
      throw error;
    }
  }

  async updatePasswordHash(userId: string, passwordHash: string): Promise<void> {
    await this.db.orm.public.User.where({ id: userId })
      .where((u) => u.deletedAt.isNull())
      .updateAndCount({ passwordHash });
  }

  async softDeleteUser(userId: string, now: Date): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.orm.public.User.where({ id: userId })
        .where((u) => u.deletedAt.isNull())
        .updateAndCount({ deletedAt: now });
      await revokeLiveSessions(tx, userId, now);
      await tx.orm.public.PushDevice.where({ userId }).deleteAll();
      await tx.orm.public.UserSettings.where({ userId }).updateAndCount({ notificationEnabled: false });
    });
  }

  // --- Sessions ------------------------------------------------------------

  async createSession(input: { userId: string; tokenHash: string; expiresAt: Date }): Promise<SessionRecord> {
    const row = await this.db.orm.public.Session.create(input);
    return toSession(row);
  }

  async findSessionByTokenHash(tokenHash: string): Promise<{ session: SessionRecord; user: UserRecord } | null> {
    const session = await this.db.orm.public.Session.where({ tokenHash }).first();
    if (!session) return null;
    const user = await this.db.orm.public.User.where({ id: session.userId }).select(...USER_FIELDS).first();
    if (!user) return null;
    return { session: toSession(session), user: toUser(user) };
  }

  async touchSession(sessionId: string, now: Date): Promise<void> {
    await this.db.orm.public.Session.where({ id: sessionId }).updateAndCount({ lastUsedAt: now });
  }

  async revokeSession(sessionId: string, now: Date): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.orm.public.Session.where({ id: sessionId })
        .where((s) => s.revokedAt.isNull())
        .updateAndCount({ revokedAt: now });
      await tx.orm.public.PushDevice.where({ sessionId }).deleteAll();
    });
  }

  async revokeAllSessions(
    userId: string,
    now: Date,
    carry?: { keepPushDevicesOf: string; moveDevicesTo: string },
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      if (carry) {
        await tx.orm.public.PushDevice.where({ userId })
          .where((d) => d.sessionId.neq(carry.keepPushDevicesOf))
          .deleteAll();
        await tx.orm.public.PushDevice.where({ userId, sessionId: carry.keepPushDevicesOf }).updateAll({
          sessionId: carry.moveDevicesTo,
        });
        await tx.orm.public.Session.where({ userId })
          .where((s) => s.revokedAt.isNull())
          .where((s) => s.id.neq(carry.moveDevicesTo))
          .updateAndCount({ revokedAt: now });
      } else {
        await tx.orm.public.PushDevice.where({ userId }).deleteAll();
        await revokeLiveSessions(tx, userId, now);
      }
    });
  }

  // --- Settings and bot profile -------------------------------------------

  async getSettings(userId: string): Promise<SettingsRecord | null> {
    const row = await this.db.orm.public.UserSettings.where({ userId })
      .select('userId', 'theme', 'notificationEnabled', 'activeCharacterId', 'lastChatActivityAt', 'inactivityNotifiedAt')
      .first();
    return (row as SettingsRecord | null) ?? null;
  }

  async updateProfileSettings(userId: string, patch: ProfileSettingsPatch): Promise<void> {
    await this.db.transaction(async (tx) => {
      const userPatch: { displayName?: string | null; birthday?: string | null } = {};
      if (patch.displayName !== undefined) userPatch.displayName = patch.displayName;
      if (patch.birthday !== undefined) userPatch.birthday = patch.birthday;
      if (Object.keys(userPatch).length) {
        await tx.orm.public.User.where({ id: userId })
          .where((u) => u.deletedAt.isNull())
          .updateAndCount(userPatch);
      }

      const settingsPatch: { theme?: SettingsRecord['theme']; notificationEnabled?: boolean } = {};
      if (patch.theme !== undefined) settingsPatch.theme = patch.theme;
      if (patch.notificationEnabled !== undefined) settingsPatch.notificationEnabled = patch.notificationEnabled;
      if (Object.keys(settingsPatch).length) {
        const changed = await tx.orm.public.UserSettings.where({ userId }).updateAndCount(settingsPatch);
        // Every account gets a settings row at registration; this only covers
        // a row that was removed by hand.
        if (changed === 0) await tx.orm.public.UserSettings.create({ userId, ...settingsPatch });
      }
    });
  }

  /**
   * The selected character: UserSettings.activeCharacterId when it names one
   * of the user's own live, unarchived characters; otherwise the first such
   * character by slot (a stale selection never breaks the app); otherwise null.
   */
  async getActiveCharacter(userId: string): Promise<CharacterRecord | null> {
    const settings = await this.db.orm.public.UserSettings.where({ userId }).select('activeCharacterId').first();
    if (settings?.activeCharacterId) {
      const active = await this.selectableCharacters(userId).where({ id: settings.activeCharacterId }).first();
      if (active) return active as CharacterRecord;
    }
    const fallback = await this.selectableCharacters(userId)
      .orderBy((c) => c.slot.asc())
      .first();
    return (fallback as CharacterRecord | null) ?? null;
  }

  async updateCharacter(userId: string, characterId: string, patch: CharacterPatch): Promise<CharacterRecord | null> {
    const attempt = () =>
      this.db.transaction(async (tx) => {
        const before = await tx.orm.public.Character.where({ id: characterId, ownerId: userId })
          .where((c) => c.deletedAt.isNull())
          .select(...CHARACTER_FIELDS)
          .first();
        if (!before) return null;

        const changed = await tx.orm.public.Character.where({ id: characterId, ownerId: userId })
          .where((c) => c.deletedAt.isNull())
          .updateAndCount(patch);
        if (changed !== 1) return null;

        const after = { ...(before as CharacterRecord), ...patch } as CharacterRecord;
        if (after.bio !== before.bio || after.personality !== before.personality) {
          const last = await tx.orm.public.CharacterPromptVersion.where({ characterId })
            .orderBy((v) => v.version.desc())
            .select('version')
            .first();
          await tx.orm.public.CharacterPromptVersion.create({
            characterId,
            version: (last?.version ?? 0) + 1,
            bioSnapshot: after.bio,
            personalitySnapshot: after.personality,
            styleRulesSnapshot: after.styleRules,
            additionalPromptSnapshot: after.additionalPrompt,
          });
        }
        return after;
      });

    try {
      return await attempt();
    } catch (error) {
      // Two saves at once can pick the same next version number; the loser's
      // transaction rolled back, so run it once more on the new state.
      const e = error as { sqlState?: string; code?: string };
      if (e?.sqlState === '23505' || e?.code === '23505') return attempt();
      throw error;
    }
  }

  /** The user's own characters that can be selected: not deleted, not archived. */
  private selectableCharacters(userId: string) {
    return this.db.orm.public.Character.where({ ownerId: userId, isArchived: false })
      .where((c) => c.deletedAt.isNull())
      .select(...CHARACTER_FIELDS);
  }

  // --- Wardrobe ------------------------------------------------------------

  async getEquippedItems(userId: string, characterId: string): Promise<Partial<Record<OutfitSlot, string>> | null> {
    const owned = await this.db.orm.public.Character.where({ id: characterId, ownerId: userId })
      .where((c) => c.deletedAt.isNull())
      .select('id')
      .first();
    if (!owned) return null;
    const equipped = await this.db.orm.public.EquippedOutfit.where({ characterId }).select('outfitId').first();
    if (!equipped) return null;
    const worn = await this.db.orm.public.OutfitItem.where({ outfitId: equipped.outfitId, characterId })
      .select('slot', 'clothingItemId')
      .all();
    if (worn.length === 0) return {};
    const catalog = await this.db.orm.public.ClothingItem.where((c) => c.id.in(worn.map((w) => w.clothingItemId)))
      .select('id', 'slug')
      .all();
    const slugOf = new Map(catalog.map((c) => [c.id, c.slug]));
    const slots: Partial<Record<OutfitSlot, string>> = {};
    for (const w of worn) {
      const slug = slugOf.get(w.clothingItemId);
      if (slug) slots[w.slot as OutfitSlot] = slug;
    }
    return slots;
  }

  async saveEquippedItems(userId: string, characterId: string, items: WornItem[]): Promise<boolean> {
    const attempt = () =>
      this.db.transaction(async (tx) => {
        const owned = await tx.orm.public.Character.where({ id: characterId, ownerId: userId })
          .where((c) => c.deletedAt.isNull())
          .select('id')
          .first();
        if (!owned) return false;

        // Catalog rows, created on first use.
        const existing = await tx.orm.public.ClothingItem.where((c) => c.slug.in(items.map((i) => i.slug)))
          .select('id', 'slug')
          .all();
        const idOf = new Map(existing.map((c) => [c.slug, c.id]));
        for (const item of items) {
          if (idOf.has(item.slug)) continue;
          const created = await tx.orm.public.ClothingItem.select('id').create({
            slug: item.slug,
            name: item.name,
            category: item.category,
          });
          idOf.set(item.slug, created.id);
        }

        // The character's equipped outfit, made on the first save.
        let outfitId = (await tx.orm.public.EquippedOutfit.where({ characterId }).select('outfitId').first())?.outfitId;
        if (!outfitId) {
          const outfit = await tx.orm.public.Outfit.select('id').create({ characterId, name: 'Wardrobe' });
          await tx.orm.public.EquippedOutfit.create({ characterId, outfitId: outfit.id });
          outfitId = outfit.id;
        }

        await tx.orm.public.OutfitItem.where({ outfitId, characterId }).deleteAll();
        for (const item of items) {
          await tx.orm.public.OutfitItem.create({
            outfitId,
            characterId,
            clothingItemId: idOf.get(item.slug)!,
            category: item.category,
            slot: item.slot,
          });
        }
        return true;
      });

    try {
      return await attempt();
    } catch (error) {
      // Two first saves at once (same new catalog row, or both equipping):
      // the loser rolled back; run it once more on the new state.
      const e = error as { sqlState?: string; code?: string };
      if (e?.sqlState === '23505' || e?.code === '23505') return attempt();
      throw error;
    }
  }

  // --- Activity and push --------------------------------------------------

  async appendChatExchange(userId: string, characterId: string, exchange: ChatExchange, now: Date): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const owned = await tx.orm.public.Character.where({ id: characterId, ownerId: userId })
        .where((c) => c.deletedAt.isNull())
        .select('id')
        .first();
      if (!owned) return false;
      const existing = await tx.orm.public.Conversation.where({ userId, characterId })
        .where((c) => c.deletedAt.isNull())
        .orderBy((c) => c.createdAt.desc())
        .select('id')
        .first();
      const conversationId = (existing ?? (await tx.orm.public.Conversation.create({ userId, characterId }))).id as string;
      // Both rows get the transaction's timestamp; their UUIDv7 ids keep
      // the user message before the reply (see the Message index).
      const asked = await tx.orm.public.Message.create({
        conversationId,
        role: 'USER',
        content: exchange.userMessage,
        safetyCategories: exchange.safetyCategories,
      });
      await tx.orm.public.Message.create({
        conversationId,
        role: 'ASSISTANT',
        content: exchange.reply,
        replyToMessageId: asked.id,
      });
      await tx.orm.public.Conversation.where({ id: conversationId }).update({ lastMessageAt: now });
      return true;
    });
  }

  async listChatMessages(userId: string, characterId: string, limit: number): Promise<StoredChatMessage[]> {
    const conversation = await this.db.orm.public.Conversation.where({ userId, characterId })
      .where((c) => c.deletedAt.isNull())
      .orderBy((c) => c.createdAt.desc())
      .select('id')
      .first();
    if (!conversation) return [];
    const rows = await this.db.orm.public.Message.where({ conversationId: conversation.id })
      .where((m) => m.deletedAt.isNull())
      .where((m) => m.role.in(['USER', 'ASSISTANT']))
      .orderBy((m) => m.createdAt.desc())
      .orderBy((m) => m.id.desc())
      .select('id', 'role', 'content', 'createdAt')
      .limit(limit)
      .all();
    return rows.reverse().map((m) => ({
      id: m.id as string,
      role: m.role === 'USER' ? 'user' : 'assistant',
      content: m.content as string,
      createdAt: m.createdAt as Date,
    }));
  }

  async recordChatActivity(userId: string, now: Date): Promise<void> {
    await this.db.orm.public.UserSettings.where({ userId }).updateAndCount({
      lastChatActivityAt: now,
      inactivityNotifiedAt: null,
    });
  }

  async upsertPushDevice(input: { userId: string; sessionId: string; token: string; platform: PushPlatform }): Promise<void> {
    const move = () =>
      this.db.orm.public.PushDevice.where({ token: input.token }).updateAndCount({
        userId: input.userId,
        sessionId: input.sessionId,
        platform: input.platform,
      });
    if ((await move()) > 0) return;
    try {
      await this.db.orm.public.PushDevice.create(input);
    } catch (error) {
      // Registered concurrently by another request: take it over.
      if (uniqueField(error) !== 'token') throw error;
      await move();
    }
  }

  async removePushDevice(userId: string, token: string): Promise<void> {
    await this.db.orm.public.PushDevice.where({ userId, token }).deleteAll();
  }

  async deletePushToken(token: string): Promise<void> {
    await this.db.orm.public.PushDevice.where({ token }).deleteAll();
  }

  async listPushTokens(userId: string): Promise<string[]> {
    const rows = await this.db.orm.public.PushDevice.where({ userId }).select('token').all();
    return rows.map((r) => r.token);
  }

  // --- Inactivity notifications --------------------------------------------

  async findInactiveCandidates(cutoff: Date, limit: number): Promise<InactiveCandidate[]> {
    const rows = await this.db.orm.public.UserSettings.where({ notificationEnabled: true })
      .where((s) => s.lastChatActivityAt.lt(cutoff))
      .where((s) => s.inactivityNotifiedAt.isNull())
      .orderBy((s) => s.lastChatActivityAt.asc())
      .select('userId', 'lastChatActivityAt')
      .limit(limit)
      .all();
    return rows.map((r) => ({ userId: r.userId, lastChatActivityAt: r.lastChatActivityAt! }));
  }

  async claimInactivityNotification(userId: string, lastChatActivityAt: Date, now: Date): Promise<boolean> {
    const changed = await this.db.orm.public.UserSettings.where({ userId, notificationEnabled: true })
      .where((s) => s.lastChatActivityAt.eq(lastChatActivityAt))
      .where((s) => s.inactivityNotifiedAt.isNull())
      .updateAndCount({ inactivityNotifiedAt: now });
    return changed === 1;
  }

  async releaseInactivityClaim(userId: string, claimedAt: Date): Promise<void> {
    await this.db.orm.public.UserSettings.where({ userId })
      .where((s) => s.inactivityNotifiedAt.eq(claimedAt))
      .updateAndCount({ inactivityNotifiedAt: null });
  }
}

async function revokeLiveSessions(tx: Tx, userId: string, now: Date): Promise<void> {
  await tx.orm.public.Session.where({ userId })
    .where((s) => s.revokedAt.isNull())
    .updateAndCount({ revokedAt: now });
}

function toUser(row: Record<string, unknown>): UserRecord {
  return {
    id: row['id'] as string,
    username: row['username'] as string,
    email: row['email'] as string,
    passwordHash: row['passwordHash'] as string,
    displayName: (row['displayName'] as string | null) ?? null,
    birthday: (row['birthday'] as string | null) ?? null,
    deletedAt: (row['deletedAt'] as Date | null) ?? null,
  };
}

function toSession(row: Record<string, unknown>): SessionRecord {
  return {
    id: row['id'] as string,
    userId: row['userId'] as string,
    expiresAt: row['expiresAt'] as Date,
    revokedAt: (row['revokedAt'] as Date | null) ?? null,
    lastUsedAt: row['lastUsedAt'] as Date,
  };
}
