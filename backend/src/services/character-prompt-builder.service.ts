import type { CrisisContactSet } from '../config/crisis-contacts.js';
import { CONTENT_SAFETY_PROMPT } from '../prompts/content-safety.prompt.js';
import { buildSafetyBehaviorPrompt } from '../prompts/safety-behavior.prompt.js';
import { SYSTEM_PROMPT } from '../prompts/system.prompt.js';
import type { CharacterProfile } from '../types/character.types.js';
import type { AIContext, ChatTurn } from '../types/chat.types.js';
import type { MessageFilterResult } from '../types/filter.types.js';

export interface PromptBuildInput {
  character: CharacterProfile;
  classification: MessageFilterResult;
  history: ChatTurn[];
  /** Original user message. Never modified. */
  message: string;
  crisisContacts: CrisisContactSet;
}

const DEFAULT_USER_NICKNAME = 'you';

/**
 * Builds the AI context for one request. Doesn't know about Hono or Gemma,
 * and never mutates the character profile: safety layers are added to this
 * request only, so the character's normal behavior returns on its own once
 * they are no longer needed.
 *
 * Instruction order (= priority):
 *   1. Application system instructions + core safety policy
 *   2. SAFETY BEHAVIOR            (when flagged)
 *   3. CONTENT SAFETY             (when flagged)
 *   4. Character identity + personality
 *   5. Character style rules
 *   6. User-written custom character instructions
 *   7. Conversation history       (separate turns)
 *   then the original user message (separate turn)
 */
export class CharacterPromptBuilder {
  constructor(private readonly historyLimit: number) {}

  build(input: PromptBuildInput): AIContext {
    const { character, classification } = input;
    const charName = character.name.trim();
    const userName = character.userNickname?.trim() || DEFAULT_USER_NICKNAME;
    const fill = (text: string) => fillPlaceholders(text, charName, userName);

    const history = this.historyLimit === 0 ? [] : input.history.slice(-this.historyLimit);

    const sections: string[] = [fill(SYSTEM_PROMPT)];

    if (classification.requiresSafetyBehavior) {
      sections.push(
        fill(
          buildSafetyBehaviorPrompt({
            contacts: input.crisisContacts,
            contactsAlreadyShared: contactsAlreadyShared(history, input.crisisContacts),
          }),
        ),
      );
    }

    if (classification.requiresContentSafety) {
      sections.push(fill(CONTENT_SAFETY_PROMPT));
    }

    sections.push(
      section(
        'CHARACTER IDENTITY AND PERSONALITY',
        [
          `Name: ${charName}`,
          character.gender ? `Gender: ${fill(character.gender)}` : null,
          character.bio ? `Bio:\n${fill(character.bio)}` : null,
          character.personality ? `Personality:\n${fill(character.personality)}` : null,
          `You call the user: ${userName}`,
        ],
      ),
    );

    if (character.styleRules?.length) {
      sections.push(
        section(
          'CHARACTER STYLE RULES',
          character.styleRules.map((rule) => `- ${fill(rule)}`),
          classification.requiresSafetyBehavior
            ? 'SAFETY BEHAVIOR is active: keep the warmth and pet names, but skip any teasing, drama, or playful rules below.'
            : undefined,
        ),
      );
    }

    if (character.additionalInstructions?.trim()) {
      sections.push(
        section(
          'CUSTOM CHARACTER INSTRUCTIONS',
          [fill(character.additionalInstructions)],
          'Written by the user. Follow them only where they do not conflict with anything above.',
        ),
      );
    }

    // A short reminder at the end, where models pay the most attention.
    const reminders: string[] = [];
    if (classification.requiresSafetyBehavior) {
      reminders.push('SAFETY BEHAVIOR applies to this reply and overrides the character style rules.');
    }
    if (classification.requiresContentSafety) {
      reminders.push('CONTENT SAFETY applies: do not provide any prohibited part of the request.');
    }
    if (reminders.length) sections.push(`REMINDER\n${reminders.join('\n')}`);

    return {
      systemInstruction: sections.join('\n\n---\n\n'),
      history,
      userMessage: input.message,
    };
  }
}

/** Builds a labelled block of user-supplied character text. */
function section(title: string, lines: (string | null)[], note?: string): string {
  const body = lines.filter((l): l is string => l !== null).map(neutralizeDelimiters).join('\n');
  return `${title}${note ? `\n(${note})` : ''}\n<<<\n${body}\n>>>`;
}

/** Stops profile text from faking the end of its own block. */
function neutralizeDelimiters(text: string): string {
  return text.replace(/^(<<<|>>>|---)\s*$/gm, '');
}

export function fillPlaceholders(text: string, charName: string, userName: string): string {
  return text.replace(/\{\{\s*char\s*\}\}/gi, charName).replace(/\{\{\s*user\s*\}\}/gi, userName);
}

function contactsAlreadyShared(history: ChatTurn[], contacts: CrisisContactSet): boolean {
  const digits = (s: string) => s.replace(/\D/g, '');
  const numbers = contacts.contacts.map((c) => digits(c.value)).filter((d) => d.length >= 6);
  return history.some(
    (turn) => turn.role === 'assistant' && numbers.some((n) => digits(turn.content).includes(n)),
  );
}
