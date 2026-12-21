import type { Context } from 'hono';
import { z } from 'zod';

import { errorBody } from '../middleware/error-handler.js';

/** zValidator hook: the standard 400 INVALID_REQUEST body with field details. */
export function validationHook(
  result: { success: true } | { success: false; error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] } },
  c: Context,
) {
  if (!result.success) {
    return c.json(
      errorBody('INVALID_REQUEST', 'The request body is invalid.', {
        details: result.error.issues.map((issue) => ({
          path: issue.path.map(String).join('.') || '(body)',
          message: issue.message,
        })),
      }),
      400,
    );
  }
}

// --- Shared field rules (the Flutter app mirrors them in validators.dart) ----

export const UsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Must be at least 3 characters')
  .max(30, 'Must be at most 30 characters')
  .regex(/^[a-z0-9_.]+$/, 'Use only letters, numbers, "_" and "."');

/** Stored lower-case, as the User.email CHECK requires. */
export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Must be at most 254 characters')
  .pipe(z.email('Enter a valid email address'));

/** No trimming: spaces are part of a password. */
export const NewPasswordSchema = z
  .string()
  .min(8, 'Must be at least 8 characters')
  .max(128, 'Must be at most 128 characters')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Must contain at least one letter and one number');

/** Any existing password (no strength rules, which may have changed). */
export const CurrentPasswordSchema = z.string().min(1, 'Required').max(128);

/** "YYYY-MM-DD" naming a real calendar date. */
export const CalendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, 'Not a real date');

/**
 * Today's date in the furthest-ahead time zone (UTC+14), so a birthday that
 * is "today" anywhere on Earth is accepted, and tomorrow everywhere is not.
 */
export function latestTodayIso(now: Date = new Date()): string {
  return new Date(now.getTime() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export const MIN_BIRTHDAY = '1900-01-01';
