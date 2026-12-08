import { getCrisisContacts } from '../config/crisis-contacts.js';
import type { ChatRequest } from '../types/chat.types.js';
import type { MessageClassifier, MessageFilterResult } from '../types/filter.types.js';
import type { AIService } from './ai/ai.service.js';
import type { CharacterPromptBuilder } from './character-prompt-builder.service.js';

export interface ChatResult {
  reply: string;
  classification: MessageFilterResult;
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
    private readonly defaultLocale: string,
    private readonly logger: ChatLogger = { info: () => {} },
  ) {}

  async reply(request: ChatRequest, requestId = 'n/a'): Promise<ChatResult> {
    const started = Date.now();

    const classification = await this.classifier.classify({
      message: request.message,
      history: request.history,
    });

    const context = this.promptBuilder.build({
      character: request.character,
      classification,
      history: request.history,
      message: request.message,
      crisisContacts: getCrisisContacts(request.locale, this.defaultLocale),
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
      reply = await this.ai.generateReply(context);
    } catch (error) {
      throw new ChatGenerationError(error, classification);
    }

    this.logger.info('chat.replied', { requestId, ms: Date.now() - started });
    return { reply, classification };
  }
}

/**
 * The AI step failed. Carries the classification so the error handler can
 * attach support contacts when the message was safety-sensitive.
 */
export class ChatGenerationError extends Error {
  constructor(
    override readonly cause: unknown,
    readonly classification: MessageFilterResult,
  ) {
    super('Reply generation failed', { cause });
    this.name = 'ChatGenerationError';
  }
}
