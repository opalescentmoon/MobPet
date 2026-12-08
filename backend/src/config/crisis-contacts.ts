/**
 * Crisis / emergency contacts, by locale.
 *
 * This is application data, not code: add locales here (or load from a
 * config store later) without touching the prompts or the app.
 *
 * VERIFICATION POLICY
 * `verified: true` means someone on the team confirmed the number with the
 * organization that runs it (call it, or check their official site), and
 * wrote down when in `lastVerified`. Web listings alone are not enough:
 * numbers change and directories copy each other's mistakes.
 * Unverified contacts are only sent to the model and the app when
 * CRISIS_INCLUDE_UNVERIFIED_CONTACTS=true (meant for development).
 */
export type CrisisContactKind = 'crisis_line' | 'emergency';

export interface CrisisContact {
  id: string;
  label: string;
  /** Number as displayed to the user. */
  value: string;
  /** Number for a tel: link (digits, optional leading +). */
  dial: string;
  kind: CrisisContactKind;
  verified: boolean;
  /** ISO date of the last successful verification. */
  lastVerified?: string;
  /** Where the number came from / research notes. Not sent to clients. */
  notes?: string;
}

export interface CrisisContactSet {
  locale: string;
  /** Human-readable region, e.g. "Indonesia". */
  region: string;
  contacts: CrisisContact[];
  /** What to do in immediate danger, for this region. */
  emergencyGuidance: string;
}

const CRISIS_CONTACTS: Record<string, CrisisContactSet> = {
  id: {
    locale: 'id',
    region: 'Indonesia',
    contacts: [
      {
        id: 'id-lisa',
        label: 'LISA Suicide Prevention Helpline (Bahasa Indonesia)',
        value: '+62 811 3855 472',
        dial: '+628113855472',
        kind: 'crisis_line',
        verified: false,
        notes:
          'Supplied by the product team. As of 2026-12-08, third-party listings ' +
          '(therapyroute.com, channelkindness.org, intothelightid.org, detik.com) ' +
          'attribute it to LISA (Love Inside Suicide Awareness), Bali, Bahasa ' +
          'Indonesia line, also reachable on WhatsApp; the English line is reportedly ' +
          '+62 811 3815 472. Hours differ between sources. Not confirmed with LISA.',
      },
      {
        id: 'id-119',
        label: 'Medical emergency / ambulance',
        value: '119',
        dial: '119',
        kind: 'emergency',
        verified: false,
        notes:
          'Widely reported as the national medical emergency number (Ministry of ' +
          'Health); 119 ext. 8 is reported as its mental-health/suicide-prevention ' +
          'line. 112 coverage reportedly varies by region, so it is not listed. ' +
          'Not confirmed with the Ministry.',
      },
    ],
    emergencyGuidance:
      'If you are in immediate danger, call 119 or your local emergency number now, ' +
      'or go to the nearest hospital or someone near you.',
  },
};

export const DEFAULT_CRISIS_LOCALE = 'id';

/** Contacts for `locale`, falling back to `fallbackLocale`, then the default. */
export function getCrisisContacts(
  locale?: string,
  fallbackLocale: string = DEFAULT_CRISIS_LOCALE,
): CrisisContactSet {
  const pick = (l?: string) => (l ? CRISIS_CONTACTS[l.toLowerCase().split(/[-_]/)[0]!] : undefined);
  return pick(locale) ?? pick(fallbackLocale) ?? CRISIS_CONTACTS[DEFAULT_CRISIS_LOCALE]!;
}

/**
 * The contact set that may actually be used: unverified contacts are
 * dropped unless `includeUnverified` is set.
 */
export function resolveCrisisContacts(
  locale: string | undefined,
  fallbackLocale: string,
  includeUnverified: boolean,
): CrisisContactSet {
  const set = getCrisisContacts(locale, fallbackLocale);
  return {
    ...set,
    contacts: set.contacts.filter((c) => c.verified || includeUnverified),
  };
}

export function listUnverifiedContacts(): string[] {
  return Object.values(CRISIS_CONTACTS).flatMap((set) =>
    set.contacts.filter((c) => !c.verified).map((c) => `${set.locale}: ${c.id}`),
  );
}
