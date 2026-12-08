/**
 * Crisis / emergency contacts, by locale.
 *
 * This is application data, not code: add locales here (or load from a
 * config store later) without touching the prompts.
 *
 * TODO(before production): verify every number below with the provider it
 * belongs to, and set `verified: true`. Numbers change; a wrong crisis
 * number is worse than none.
 */
export interface CrisisContact {
  label: string;
  value: string;
  verified: boolean;
}

export interface CrisisContactSet {
  locale: string;
  contacts: CrisisContact[];
  /** Generic emergency instruction for immediate danger. */
  emergencyNote: string;
}

const CRISIS_CONTACTS: Record<string, CrisisContactSet> = {
  id: {
    locale: 'id',
    contacts: [
      {
        label: 'Crisis line',
        value: '+62 811 3855 472',
        verified: false, // Supplied by the product team; verify before launch.
      },
    ],
    emergencyNote: 'In immediate danger, call local emergency services (112 in Indonesia).',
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

export function listUnverifiedContacts(): string[] {
  return Object.values(CRISIS_CONTACTS).flatMap((set) =>
    set.contacts.filter((c) => !c.verified).map((c) => `${set.locale}: ${c.label}`),
  );
}
