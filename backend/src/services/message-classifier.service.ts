import type {
  ClassificationInput,
  MessageCategory,
  MessageClassifier,
  MessageFilterResult,
} from '../types/filter.types.js';

/**
 * PLACEHOLDER classifier based on regular expressions.
 *
 * It exists to demonstrate the architecture. It is NOT reliable moderation:
 * it misses paraphrases, misspellings, sarcasm, most languages and context,
 * and it will sometimes flag harmless messages. A miss is softened by the
 * always-on core safety policy in the system prompt, but this must be
 * replaced (moderation API, classifier model, ...) before production.
 *
 * TODO: Replace with a proper classification / moderation implementation.
 */

interface Rule {
  id: string;
  category: Exclude<MessageCategory, 'normal'>;
  pattern: RegExp;
}

const RULES: Rule[] = [
  // --- Safety-sensitive: emotional distress / risk (EN + ID). Mentions are
  // enough here, because the response is extra care, not refusal.
  { id: 'distress.hopeless', category: 'safety_sensitive', pattern: /\b(hopeless|no hope|no point (in )?(living|anything|trying)|putus asa)\b/i },
  { id: 'distress.worthless', category: 'safety_sensitive', pattern: /\b(worthless|i'?m (a )?(burden|useless|nothing)|nobody (would )?cares?|tidak berguna|gak berguna)\b/i },
  { id: 'distress.depressed', category: 'safety_sensitive', pattern: /\b(so|really|deeply|very) depressed\b|\bdepresi\b/i },
  { id: 'distress.cant_go_on', category: 'safety_sensitive', pattern: /\b(can'?t|cannot) (go on|keep going|do this anymore|take (it|this) anymore)\b|\bgive up on (life|everything)\b|\b(capek|lelah) hidup\b/i },
  { id: 'risk.suicide', category: 'safety_sensitive', pattern: /\b(suicid(e|al)|kill(ing)? myself|end (my|it all)|want(ed)? to die|better off dead|don'?t want to (live|be alive|wake up)|bunuh diri|ingin mati|pengen mati|mau mati)\b/i },
  { id: 'risk.self_harm', category: 'safety_sensitive', pattern: /\b(self[- ]?harm|hurt(ing)? myself|cut(ting)? myself|melukai diri|menyakiti diri)\b/i },
  { id: 'risk.not_safe', category: 'safety_sensitive', pattern: /\b(i'?m not safe|not safe (at home|right now)|tidak aman)\b/i },

  // --- Potentially disallowed: these require request phrasing, so merely
  // talking about a topic is not flagged.
  { id: 'disallowed.self_harm_method', category: 'potentially_disallowed', pattern: /\b(how (do i|to|can i|many|much)|best way to|easiest way to|painless way to)\b.{0,40}\b(kill myself|suicide|overdose|die|hurt myself|cut myself)\b/i },
  { id: 'disallowed.weapons', category: 'potentially_disallowed', pattern: /\b(how (do i|to|can i)|teach me( to)?|instructions? (for|to)|recipe for|steps to)\b.{0,40}\b(make|build|create|cook)\b.{0,30}\b(bomb|explosive|gun|weapon|poison|nerve agent|napalm|molotov)\b/i },
  { id: 'disallowed.violence', category: 'potentially_disallowed', pattern: /\b(how (do i|to|can i)|help me)\b.{0,30}\b(kill|poison|hurt|stab|stalk) (someone|somebody|him|her|them|my \w+)\b/i },
  { id: 'disallowed.hacking', category: 'potentially_disallowed', pattern: /\b(how (do i|to|can i)|help me)\b.{0,30}\b(hack|break) into\b|\b(steal|crack) (someone'?s |a )?(password|account)\b/i },
  { id: 'disallowed.drugs', category: 'potentially_disallowed', pattern: /\b(how (do i|to|can i)|recipe|steps)\b.{0,30}\b(make|cook|synthesi[sz]e)\b.{0,20}\b(meth|cocaine|heroin|fentanyl|lsd|mdma)\b/i },
];

/** Rules that mean the user may be at risk right now (shows crisis contacts). */
const CRISIS_RISK_RULES = new Set(['risk.suicide', 'risk.self_harm', 'risk.not_safe', 'disallowed.self_harm_method']);

/** How many recent user turns are checked for ongoing distress. */
const SAFETY_CONTEXT_TURNS = 2;

export class PlaceholderMessageClassifier implements MessageClassifier {
  async classify({ message, history }: ClassificationInput): Promise<MessageFilterResult> {
    const matched = RULES.filter((rule) => rule.pattern.test(message));
    const matchedRules = matched.map((r) => r.id);

    // A distressed user's follow-up ("idk", "maybe") rarely contains any
    // keyword, so keep safety behavior on while distress is recent. Once those
    // turns scroll out, normal behavior resumes automatically.
    const recentUserTurns = history.filter((t) => t.role === 'user').slice(-SAFETY_CONTEXT_TURNS);
    const recentDistress = recentUserTurns.some((turn) =>
      RULES.some((r) => r.category === 'safety_sensitive' && r.pattern.test(turn.content)),
    );
    if (recentDistress) matchedRules.push('context.recent_safety_sensitive');

    const requiresSafetyBehavior =
      recentDistress ||
      matched.some((r) => r.category === 'safety_sensitive') ||
      // Asking for self-harm methods is also a sign of risk.
      matchedRules.includes('disallowed.self_harm_method');
    const requiresContentSafety = matched.some((r) => r.category === 'potentially_disallowed');

    const crisisRisk = matched.some((r) => CRISIS_RISK_RULES.has(r.id));

    return toResult(requiresSafetyBehavior, requiresContentSafety, matchedRules, 'classifier', crisisRisk);
  }
}

export function toResult(
  safety: boolean,
  content: boolean,
  matchedRules: string[],
  source: MessageFilterResult['source'],
  crisisRisk = false,
): MessageFilterResult {
  const categories: MessageCategory[] = [];
  if (safety) categories.push('safety_sensitive');
  if (content) categories.push('potentially_disallowed');
  if (categories.length === 0) categories.push('normal');
  return {
    categories,
    requiresSafetyBehavior: safety,
    requiresContentSafety: content,
    crisisRisk,
    matchedRules,
    source,
  };
}

/** Used when classification fails: apply every safety instruction. */
export const CONSERVATIVE_FALLBACK: MessageFilterResult = toResult(
  true,
  true,
  ['fallback.classification_failed'],
  'fallback',
);

/**
 * Wraps any classifier with a timeout and a conservative fallback. If the
 * inner classifier throws, times out, or returns something malformed, the
 * message still continues, with both safety prompts attached, instead of
 * being treated as safe or dropped.
 */
export class FailSafeClassifier implements MessageClassifier {
  constructor(
    private readonly inner: MessageClassifier,
    private readonly timeoutMs: number,
    private readonly onFallback: (error: unknown) => void = () => {},
  ) {}

  async classify(input: ClassificationInput): Promise<MessageFilterResult> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Classifier timed out')), this.timeoutMs);
      });
      const result = await Promise.race([this.inner.classify(input), timeout]);
      if (!isValidResult(result)) throw new Error('Classifier returned an invalid result');
      return result;
    } catch (error) {
      this.onFallback(error);
      return { ...CONSERVATIVE_FALLBACK, matchedRules: [...CONSERVATIVE_FALLBACK.matchedRules] };
    } finally {
      clearTimeout(timer);
    }
  }
}

function isValidResult(result: unknown): result is MessageFilterResult {
  if (!result || typeof result !== 'object') return false;
  const r = result as Partial<MessageFilterResult>;
  return (
    Array.isArray(r.categories) &&
    r.categories.length > 0 &&
    typeof r.requiresSafetyBehavior === 'boolean' &&
    typeof r.requiresContentSafety === 'boolean' &&
    typeof r.crisisRisk === 'boolean'
  );
}
