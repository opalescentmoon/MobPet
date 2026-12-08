import { resolveCrisisContacts, type CrisisContactSet } from '../config/crisis-contacts.js';
import type { ChatRequest, CrisisResourcesDto, SafetyInfo } from '../types/chat.types.js';
import type { MessageClassifier, MessageFilterResult } from '../types/filter.types.js';
import type { AIService } from './ai/ai.service.js';
import type { CharacterPromptBuilder } from './character-prompt-builder.service.js';

export interface ChatResult {
  reply: string;
  classification: MessageFilterResult;
  safety: SafetyInfo;
}

export interface CrisisContactPolicy {
  defaultLocale: string;
  /** Send unverified contacts to the model and the app (development only). */
  includeUnverified: boolean;
}

export interface ChatLogger {
  info(event: string, data: Record<string, unknown>): void;
}

/**
 * The chat pipeline: classify -> build context -> generate.
 *
 * There is deliberately no branch that rejects a message based on its
 * classification. Classification only decides which safety instructions are
 * attached; the original message always reaches the model.
 */
export class ChatService {
  constructor(
    private readonly classifier: MessageClassifier,
    private readonly promptBuilder: CharacterPromptBuilder,
    private readonly ai: AIService,
    private readonly crisisPolicy: CrisisContactPolicy,
    private readonly logger: ChatLogger = { info: () => {} },
  ) {}

  async reply(request: ChatRequest, requestId = 'n/a'): Promise<ChatResult> {
    const started = Date.now();

    const classification = await this.classifier.classify({
      message: request.message,
      history: request.history,
    });
    this.logger.info('chat.classification_done', { requestId, ms: Date.now() - started });

    const crisisContacts = this.crisisContactsFor(request.locale);
    const context = this.promptBuilder.build({
      character: request.character,
      classification,
      history: request.history,
      message: request.message,
      crisisContacts,
    });

    this.logger.info('chat.prompt_built', {
      requestId,
      ms: Date.now() - started,
      systemChars: context.systemInstruction.length,
      historyTurns: context.history.length,
    });

    // Never log message content or the prompt; ids and categories only.
    this.logger.info('chat.classified', {
      requestId,
      categories: classification.categories,
      matchedRules: classification.matchedRules,
      source: classification.source,
    });

    let reply: string;
    try {
      reply = await this.ai.generateReply(context, requestId);
    } catch (error) {
      throw new ChatGenerationError(error, classification, toCrisisResourcesDto(crisisContacts));
    }

    this.logger.info('chat.replied', { requestId, ms: Date.now() - started });
    return { reply, classification, safety: toSafetyInfo(classification, crisisContacts) };
  }

  crisisContactsFor(locale?: string): CrisisContactSet {
    return resolveCrisisContacts(locale, this.crisisPolicy.defaultLocale, this.crisisPolicy.includeUnverified);
  }
}

/**
 * Crisis resources are shown only when the current message itself signals
 * risk, not for every sad message, nor for the classifier-failure fallback
 * (where we don't actually know anything about the user).
 */
export function toSafetyInfo(classification: MessageFilterResult, contacts: CrisisContactSet): SafetyInfo {
  const show = classification.source === 'classifier' && classification.crisisRisk;
  return {
    categories: classification.categories,
    safetyBehaviorApplied: classification.requiresSafetyBehavior,
    contentSafetyApplied: classification.requiresContentSafety,
    showCrisisResources: show,
    crisisResources: show ? toCrisisResourcesDto(contacts) : null,
  };
}

export function toCrisisResourcesDto(set: CrisisContactSet): CrisisResourcesDto {
  return {
    locale: set.locale,
    region: set.region,
    contacts: set.contacts.map(({ id, label, value, dial, kind }) => ({ id, label, value, dial, kind })),
    emergencyGuidance: set.emergencyGuidance,
  };
}

/**
 * The AI step failed. Carries the classification so the error handler can
 * attach support contacts when the message was safety-sensitive.
 */
export class ChatGenerationError extends Error {
  constructor(
    override readonly cause: unknown,
    readonly classification: MessageFilterResult,
    readonly crisisResources: CrisisResourcesDto,
  ) {
    super('Reply generation failed', { cause });
    this.name = 'ChatGenerationError';
  }
}
