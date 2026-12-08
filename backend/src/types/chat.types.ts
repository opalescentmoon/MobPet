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

export interface ChatSuccessResponse {
  ok: true;
  data: {
    reply: string;
    /** Coarse classification info the client may use (e.g. analytics). */
    safety: {
      categories: MessageCategory[];
    };
  };
}

export type ErrorCode =
  | 'INVALID_REQUEST'
  | 'NOT_FOUND'
  | 'AI_TIMEOUT'
  | 'AI_PROVIDER_ERROR'
  | 'INTERNAL_ERROR';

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
    contacts: { label: string; value: string }[];
  };
}

export type ChatResponse = ChatSuccessResponse | ChatErrorResponse;
