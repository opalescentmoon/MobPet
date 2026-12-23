// The Bot Profile and User Settings pages, push device registration, and the
// bridge from the saved profile to the chat prompt.
//
// The chat prompt always reads the profile from the database at the moment a
// message is sent (resolveChatProfile), so an edit applies to the very next
// message. There is no cache: one indexed lookup per message is cheap, and a
// cache would need invalidation across processes to stay correct.
import { appearanceToItems, DEFAULT_APPEARANCE, itemsToAppearance, type Appearance } from '../config/wardrobe-catalog.js';
import { ApiError } from '../errors.js';
import type {
  AccountRepository,
  AppearanceTheme,
  CharacterPatch,
  CharacterRecord,
  ProfileSettingsPatch,
  PushPlatform,
  ChatExchange,
} from '../repositories/account.repository.js';
import type { CharacterProfile } from '../types/character.types.js';

/** API values of the Gender field. `unspecified` is stored as NULL. */
export const GENDER_VALUES = ['male', 'female', 'non_binary', 'unspecified'] as const;
export type GenderValue = (typeof GENDER_VALUES)[number];

/** How each gender is stored in Character.gender (free text, existing representation) and shown to the model. */
const GENDER_LABEL: Record<Exclude<GenderValue, 'unspecified'>, string> = {
  male: 'Male',
  female: 'Female',
  non_binary: 'Non-binary',
};

export const APPEARANCE_VALUES = ['light', 'dark', 'system'] as const;
export type AppearanceValue = (typeof APPEARANCE_VALUES)[number];

export interface CharacterProfileDto {
  id: string;
  name: string;
  gender: GenderValue;
  bio: string;
  personality: string;
  /** Profile picture URL. Always null: image upload has no storage yet. */
  avatarUrl: string | null;
}

export interface CharacterProfileUpdate {
  name?: string;
  gender?: GenderValue;
  bio?: string;
  personality?: string;
}

export interface UserSettingsDto {
  username: string;
  email: string;
  nickname: string | null;
  /** "YYYY-MM-DD" or null. */
  birthday: string | null;
  notificationsEnabled: boolean;
  appearance: AppearanceValue;
  avatarUrl: string | null;
}

export interface UserSettingsUpdate {
  nickname?: string | null;
  birthday?: string | null;
  notificationsEnabled?: boolean;
  appearance?: AppearanceValue;
}

export function genderToStored(value: GenderValue): string | null {
  return value === 'unspecified' ? null : GENDER_LABEL[value];
}

/** Reads any stored text; unknown values (set by other tools) count as unspecified. */
export function genderFromStored(stored: string | null): GenderValue {
  const normalized = stored?.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return (GENDER_VALUES as readonly string[]).includes(normalized ?? '') ? (normalized as GenderValue) : 'unspecified';
}

const toTheme = (value: AppearanceValue): AppearanceTheme => value.toUpperCase() as AppearanceTheme;
const fromTheme = (theme: AppearanceTheme): AppearanceValue => theme.toLowerCase() as AppearanceValue;

const notFound = () => new ApiError(404, 'NOT_FOUND', 'No companion was found for this account.');

/** One message of the chat history, as the API returns it. */
export interface ChatHistoryMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** ISO 8601. */
  createdAt: string;
}

export class ProfileService {
  constructor(
    private readonly repo: AccountRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async getCharacter(userId: string): Promise<CharacterProfileDto> {
    const character = await this.repo.getActiveCharacter(userId);
    if (!character) throw notFound();
    return toCharacterDto(character);
  }

  async updateCharacter(userId: string, update: CharacterProfileUpdate): Promise<CharacterProfileDto> {
    const character = await this.repo.getActiveCharacter(userId);
    if (!character) throw notFound();
    const patch: CharacterPatch = {};
    if (update.name !== undefined) patch.name = update.name;
    if (update.gender !== undefined) patch.gender = genderToStored(update.gender);
    if (update.bio !== undefined) patch.bio = update.bio;
    if (update.personality !== undefined) patch.personality = update.personality;
    if (Object.keys(patch).length === 0) return toCharacterDto(character);
    const updated = await this.repo.updateCharacter(userId, character.id, patch);
    if (!updated) throw notFound();
    return toCharacterDto(updated);
  }

  /** The active companion's look (Wardrobe); the default until one is saved. */
  async getAppearance(userId: string): Promise<Appearance> {
    const character = await this.repo.getActiveCharacter(userId);
    if (!character) throw notFound();
    const worn = await this.repo.getEquippedItems(userId, character.id);
    return worn ? itemsToAppearance(worn) : DEFAULT_APPEARANCE;
  }

  /**
   * Replaces the active companion's look. `appearance` is already validated
   * against the catalog (ids only). Nothing is written when it is what the
   * character already wears.
   */
  async updateAppearance(userId: string, appearance: Appearance): Promise<Appearance> {
    const character = await this.repo.getActiveCharacter(userId);
    if (!character) throw notFound();
    const items = appearanceToItems(appearance);
    const worn = await this.repo.getEquippedItems(userId, character.id);
    const same =
      worn !== null &&
      Object.keys(worn).length === items.length &&
      items.every((i) => worn[i.slot] === i.slug);
    if (!same && !(await this.repo.saveEquippedItems(userId, character.id, items))) throw notFound();
    return itemsToAppearance(Object.fromEntries(items.map((i) => [i.slot, i.slug])));
  }

  async getSettings(userId: string): Promise<UserSettingsDto> {
    const [user, settings] = await Promise.all([this.repo.findUserById(userId), this.repo.getSettings(userId)]);
    if (!user) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
    return {
      username: user.username,
      email: user.email,
      nickname: user.displayName,
      birthday: user.birthday,
      notificationsEnabled: settings?.notificationEnabled ?? true,
      appearance: fromTheme(settings?.theme ?? 'SYSTEM'),
      avatarUrl: null,
    };
  }

  async updateSettings(userId: string, update: UserSettingsUpdate): Promise<UserSettingsDto> {
    const patch: ProfileSettingsPatch = {};
    if (update.nickname !== undefined) patch.displayName = update.nickname;
    if (update.birthday !== undefined) patch.birthday = update.birthday;
    if (update.notificationsEnabled !== undefined) patch.notificationEnabled = update.notificationsEnabled;
    if (update.appearance !== undefined) patch.theme = toTheme(update.appearance);
    if (Object.keys(patch).length) await this.repo.updateProfileSettings(userId, patch);
    return this.getSettings(userId);
  }

  /**
   * The saved profile as the chat prompt builder consumes it. Nickname: the
   * user's own (User Settings) first, then the character's per-character one.
   */
  async resolveChatProfile(userId: string): Promise<CharacterProfile> {
    const [character, user] = await Promise.all([this.repo.getActiveCharacter(userId), this.repo.findUserById(userId)]);
    if (!character || !user) throw notFound();
    const nickname = user.displayName?.trim() || character.userNickname?.trim() || undefined;
    return {
      name: character.name,
      ...(character.gender ? { gender: character.gender } : {}),
      ...(character.bio ? { bio: character.bio } : {}),
      ...(character.personality ? { personality: character.personality } : {}),
      ...(character.styleRules.length ? { styleRules: character.styleRules } : {}),
      ...(nickname ? { userNickname: nickname } : {}),
      ...(character.additionalPrompt ? { additionalInstructions: character.additionalPrompt } : {}),
    };
  }

  /** Messages the chat history endpoint returns at most. */
  static readonly HISTORY_LIMIT = 100;

  /**
   * Saves a message and its reply with the active companion, so the chat
   * is still there after signing out or on another phone.
   */
  async recordChatExchange(userId: string, exchange: ChatExchange): Promise<void> {
    const character = await this.repo.getActiveCharacter(userId);
    if (!character) throw notFound();
    if (!(await this.repo.appendChatExchange(userId, character.id, exchange, this.now()))) throw notFound();
  }

  /** The latest messages with the active companion, oldest first. */
  async getChatHistory(userId: string, limit = ProfileService.HISTORY_LIMIT): Promise<ChatHistoryMessage[]> {
    const character = await this.repo.getActiveCharacter(userId);
    if (!character) throw notFound();
    const rows = await this.repo.listChatMessages(userId, character.id, Math.min(limit, ProfileService.HISTORY_LIMIT));
    return rows.map((m) => ({ id: m.id, role: m.role, content: m.content, createdAt: m.createdAt.toISOString() }));
  }

  /** Server time; called for each accepted user chat message. */
  async recordChatActivity(userId: string): Promise<void> {
    await this.repo.recordChatActivity(userId, this.now());
  }

  async registerPushDevice(userId: string, sessionId: string, token: string, platform: PushPlatform): Promise<void> {
    await this.repo.upsertPushDevice({ userId, sessionId, token, platform });
  }

  async unregisterPushDevice(userId: string, token: string): Promise<void> {
    await this.repo.removePushDevice(userId, token);
  }
}

function toCharacterDto(c: CharacterRecord): CharacterProfileDto {
  return {
    id: c.id,
    name: c.name,
    gender: genderFromStored(c.gender),
    bio: c.bio,
    personality: c.personality,
    avatarUrl: null,
  };
}
