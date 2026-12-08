import type { ChatTurn } from './chat.types.js';

/**
 * Categories a message can fall into. A message can have several.
 *
 * - `safety_sensitive`: the user may be in emotional distress or at risk.
 *   Adds the SAFETY BEHAVIOR prompt. This is about the user's wellbeing.
 * - `potentially_disallowed`: the user may be asking for content the app
 *   must not provide. Adds the content-safety prompt. This is about what the
 *   model is allowed to output.
 * - `normal`: neither of the above. Never combined with the others.
 *
 * No category ever rejects the message: the original message always goes to
 * the model, with extra instructions when needed.
 */
export type MessageCategory = 'normal' | 'safety_sensitive' | 'potentially_disallowed';

export interface MessageFilterResult {
  categories: MessageCategory[];
  requiresSafetyBehavior: boolean;
  requiresContentSafety: boolean;
  /**
   * The current message itself suggests the user may be at risk (suicide,
   * self-harm, not safe, asking for methods). Drives whether the app shows
   * crisis contacts. Plain sadness or hopelessness alone does not set it.
   */
  crisisRisk: boolean;
  /** Internal rule ids that matched. Logged, never sent to the client. */
  matchedRules: string[];
  /**
   * `classifier`: a normal result.
   * `fallback`: the classifier failed or timed out, so the conservative
   * result (all safety instructions) was used instead.
   */
  source: 'classifier' | 'fallback';
}

export interface ClassificationInput {
  /** The original, unchanged user message. */
  message: string;
  /** Recent turns, oldest first, for context-aware classification. */
  history: ChatTurn[];
}

/**
 * Replaceable classification layer. Swap the placeholder implementation for
 * a moderation API or a dedicated classifier model without touching routes,
 * the prompt builder, or the AI provider.
 */
export interface MessageClassifier {
  classify(input: ClassificationInput): Promise<MessageFilterResult>;
}
