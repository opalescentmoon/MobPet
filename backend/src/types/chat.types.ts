import type { CharacterProfile } from './character.types.js';
import type { MessageCategory } from './filter.types.js';

export type ChatRole = 'user' | 'assistant';

/** One previous message in the conversation. */
export interface ChatTurn {
  role: ChatRole;
  content: string;
}

/**
 * Provider-neutral input for the AI service. Keeps instructions, history and
 * the user's message separate so providers can map them to their own API
 * fields (system instruction, chat turns, final user turn).
 */
export interface AIContext {
  /** All instruction layers, in priority order. */
  systemInstruction: string;
  /** Recent turns, oldest first. */
  history: ChatTurn[];
  /** The original user message, byte-for-byte as received. */
  userMessage: string;
}

/** Body of `POST /api/chat`. See README for the documented schema. */
export interface ChatRequest {
  /** The user's message. Passed to the model exactly as received. */
  message: string;
  character: CharacterProfile;
  /** Previous turns, oldest first. Excludes `message`. */
  history: ChatTurn[];
  /** Locale used to pick crisis contacts, e.g. "id". */
  locale?: string;
}

/** A phone contact the app can show and dial. */
export interface CrisisContactDto {
  id: string;
  label: string;
  /** Formatted for display. */
  value: string;
  /** For a `tel:` link: digits with optional leading `+`. */
  dial: string;
  kind: 'crisis_line' | 'emergency';
}

/** Crisis resources for the user's region. */
export interface CrisisResourcesDto {
  locale: string;
  region: string;
  /** Only contacts the server is allowed to use (see crisis-contacts.ts). */
  contacts: CrisisContactDto[];
  /** What to do in immediate danger. */
  emergencyGuidance: string;
}

/**
 * Structured safety metadata. The app must use these fields, never the
 * reply text, to decide what to show. Internal rule ids are not included.
 */
export interface SafetyInfo {
  categories: MessageCategory[];
  /** SAFETY BEHAVIOR instructions were added to this request. */
  safetyBehaviorApplied: boolean;
  /** CONTENT SAFETY instructions were added to this request. */
  contentSafetyApplied: boolean;
  /** The app should show `crisisResources` alongside the reply. */
  showCrisisResources: boolean;
  /** Present exactly when `showCrisisResources` is true. */
  crisisResources: CrisisResourcesDto | null;
}

export interface ChatSuccessResponse {
  ok: true;
  data: {
    /** The companion's reply. Always shown, whatever `safety` says. */
    reply: string;
    safety: SafetyInfo;
  };
}

export type ErrorCode =
  | 'INVALID_REQUEST'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'NOT_FOUND'
  | 'PAYLOAD_TOO_LARGE'
  | 'TOO_MANY_REQUESTS'
  | 'AI_TIMEOUT'
  | 'AI_PROVIDER_ERROR'
  | 'INTERNAL_ERROR'
  // Accounts (routes/auth.routes.ts, me.routes.ts, account.routes.ts)
  | 'UNAUTHORIZED'
  | 'INVALID_CREDENTIALS'
  | 'WRONG_PASSWORD'
  | 'TOO_MANY_ATTEMPTS'
  | 'USERNAME_TAKEN'
  | 'EMAIL_TAKEN'
  /** The feature needs the database, which is not configured. */
  | 'SERVICE_UNAVAILABLE';

export interface ChatErrorResponse {
  ok: false;
  error: {
    code: ErrorCode;
    message: string;
    /** Field-level validation problems, for INVALID_REQUEST only. */
    details?: { path: string; message: string }[];
  };
  /**
   * Present only when the AI failed on a safety-sensitive message, so the
   * user is never left with just an error while they may be at risk.
   */
  supportFallback?: {
    message: string;
    crisisResources: CrisisResourcesDto;
  };
}

export type ChatResponse = ChatSuccessResponse | ChatErrorResponse;
