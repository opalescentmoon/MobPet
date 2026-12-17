// Database client for the Hono backend.
//
// - Lazy: importing this module opens nothing. The pool is created on the
//   first getDb() call, and the first query connects.
// - Optional: the backend still runs without DATABASE_URL (the chat endpoint
//   does not use the database yet). getDb() throws a clear error if a feature
//   that needs it is used without configuration; use hasDatabaseUrl() to ask.
// - One shared client per process. Close it on shutdown with closeDb().
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';

import type { Contract } from './contract.d.js';
import contractJson from './contract.json' with { type: 'json' };

export const contract = contractFromJson<Contract>(contractJson);

export function createDb(url: string) {
  return postgres({ contract, url });
}

export type Db = ReturnType<typeof createDb>;

let shared: { url: string; db: Db } | undefined;

export function hasDatabaseUrl(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env['DATABASE_URL']);
}

/** The process-wide client. Throws if DATABASE_URL is not set. */
export function getDb(url: string | undefined = process.env['DATABASE_URL']): Db {
  if (!url) {
    throw new Error('DATABASE_URL is not set. Configure it (see .env.example) to use database-backed features.');
  }
  if (shared && shared.url !== url) {
    throw new Error('getDb() was already initialised with a different DATABASE_URL.');
  }
  shared ??= { url, db: createDb(url) };
  return shared.db;
}

/** Closes the shared client, if any. Safe to call more than once. */
export async function closeDb(): Promise<void> {
  const current = shared;
  shared = undefined;
  await current?.db.close();
}

/**
 * Readiness probe: true when the database answers. Never throws, so it can sit
 * behind a health endpoint. (Does not report the connection string or error text.)
 */
export async function checkDb(db: Db): Promise<boolean> {
  try {
    await db.orm.public.AppConfiguration.first();
    return true;
  } catch {
    return false;
  }
}
