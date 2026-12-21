// Accounts and sessions: register, sign in, sign out, change email or
// password, delete the account.
//
// Sessions are opaque bearer tokens (32 random bytes). Only their SHA-256 is
// stored (Session.tokenHash), so a database leak does not leak sessions. A
// session is valid while it is not revoked, not expired and its user is not
// deleted; every check happens on the server for every request.
//
// No email verification exists in this project (no mail infrastructure). A
// changed email is stored as typed, after the current password is checked; it
// is never marked as verified because nothing verifies it.
import { createHash, randomBytes } from 'node:crypto';

import { DEFAULT_CHARACTER } from '../../config/default-character.js';
import { ApiError, unauthorized } from '../../errors.js';
import { UniqueViolationError, type AccountRepository, type UserRecord } from '../../repositories/account.repository.js';
import { DEFAULT_COST, hashPassword, verifyPassword, type PasswordHashCost } from './password.js';
import { LoginThrottle } from './login-throttle.js';

export interface AuthContext {
  userId: string;
  sessionId: string;
}

export interface PublicUser {
  id: string;
  username: string;
  email: string;
}

export interface SignedIn {
  token: string;
  expiresAt: Date;
  user: PublicUser;
}

export interface AuthServiceOptions {
  sessionTtlMs: number;
  hashCost?: PasswordHashCost;
  now?: () => Date;
  throttle?: LoginThrottle;
}

/** lastUsedAt is refreshed at most this often, not on every request. */
const TOUCH_EVERY_MS = 5 * 60_000;

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class AuthService {
  private readonly now: () => Date;
  private readonly hashCost: PasswordHashCost;
  private readonly throttle: LoginThrottle;
  /** Verified against for unknown users, so a wrong username takes as long as a wrong password. */
  private dummyHash: Promise<string> | undefined;

  constructor(
    private readonly repo: AccountRepository,
    private readonly options: AuthServiceOptions,
  ) {
    this.now = options.now ?? (() => new Date());
    this.hashCost = options.hashCost ?? DEFAULT_COST;
    this.throttle = options.throttle ?? new LoginThrottle({ now: () => this.now().getTime() });
  }

  async register(input: { username: string; email: string; password: string }): Promise<SignedIn> {
    const passwordHash = await hashPassword(input.password, this.hashCost);
    let user: UserRecord;
    try {
      user = await this.repo.createAccount({
        username: input.username,
        email: input.email,
        passwordHash,
        character: DEFAULT_CHARACTER,
      });
    } catch (error) {
      if (error instanceof UniqueViolationError) {
        throw error.field === 'username'
          ? new ApiError(409, 'USERNAME_TAKEN', 'That username is already taken.')
          : new ApiError(409, 'EMAIL_TAKEN', 'An account with that email already exists.');
      }
      throw error;
    }
    return this.startSession(user);
  }

  /** `identifier` is a username or an email (told apart by "@"), already lower-case. */
  async login(identifier: string, password: string): Promise<SignedIn> {
    const waitS = this.throttle.retryAfterS(identifier);
    if (waitS > 0) {
      throw new ApiError(429, 'TOO_MANY_ATTEMPTS', `Too many attempts. Try again in ${waitS} seconds.`, waitS);
    }

    const user = await this.repo.findUserByLogin(identifier);
    const ok = user
      ? await verifyPassword(password, user.passwordHash)
      : (await verifyPassword(password, await this.getDummyHash()), false);
    if (!user || !ok) {
      this.throttle.recordFailure(identifier);
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Wrong username, email or password.');
    }
    this.throttle.reset(identifier);
    return this.startSession(user);
  }

  /** The session for a bearer token, or null. Never throws for a bad token. */
  async authenticate(token: string): Promise<AuthContext | null> {
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) return null;
    const found = await this.repo.findSessionByTokenHash(hashSessionToken(token));
    if (!found) return null;
    const { session, user } = found;
    const now = this.now();
    if (session.revokedAt || session.expiresAt <= now || user.deletedAt) return null;
    if (now.getTime() - session.lastUsedAt.getTime() > TOUCH_EVERY_MS) {
      await this.repo.touchSession(session.id, now);
    }
    return { userId: user.id, sessionId: session.id };
  }

  async logout(auth: AuthContext): Promise<void> {
    await this.repo.revokeSession(auth.sessionId, this.now());
  }

  async getUser(auth: AuthContext): Promise<PublicUser> {
    return toPublic(await this.requireUser(auth.userId));
  }

  async changeEmail(auth: AuthContext, currentPassword: string, newEmail: string): Promise<PublicUser> {
    const user = await this.requireUser(auth.userId);
    await this.requirePassword(user, currentPassword);
    if (newEmail === user.email) {
      throw new ApiError(400, 'INVALID_REQUEST', 'That is already your email.');
    }
    try {
      await this.repo.updateEmail(user.id, newEmail);
    } catch (error) {
      if (error instanceof UniqueViolationError) {
        throw new ApiError(409, 'EMAIL_TAKEN', 'An account with that email already exists.');
      }
      throw error;
    }
    return toPublic({ ...user, email: newEmail });
  }

  /**
   * Changes the password and ends every session, this one included. A new
   * session is returned for this device, which keeps its push registration;
   * every other device is signed out and loses its push token.
   */
  async changePassword(auth: AuthContext, currentPassword: string, newPassword: string): Promise<SignedIn> {
    const user = await this.requireUser(auth.userId);
    await this.requirePassword(user, currentPassword);
    if (await verifyPassword(newPassword, user.passwordHash)) {
      throw new ApiError(400, 'INVALID_REQUEST', 'The new password must be different from the current one.');
    }
    await this.repo.updatePasswordHash(user.id, await hashPassword(newPassword, this.hashCost));
    const { signedIn, sessionId } = await this.createSession(user);
    await this.repo.revokeAllSessions(user.id, this.now(), {
      keepPushDevicesOf: auth.sessionId,
      moveDevicesTo: sessionId,
    });
    return signedIn;
  }

  /** Soft-deletes the account and ends every session. Needs the password. */
  async deleteAccount(auth: AuthContext, password: string): Promise<void> {
    const user = await this.requireUser(auth.userId);
    await this.requirePassword(user, password);
    await this.repo.softDeleteUser(user.id, this.now());
  }

  private async startSession(user: UserRecord): Promise<SignedIn> {
    return (await this.createSession(user)).signedIn;
  }

  private async createSession(user: UserRecord): Promise<{ signedIn: SignedIn; sessionId: string }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(this.now().getTime() + this.options.sessionTtlMs);
    const session = await this.repo.createSession({ userId: user.id, tokenHash: hashSessionToken(token), expiresAt });
    return { signedIn: { token, expiresAt, user: toPublic(user) }, sessionId: session.id };
  }

  private async requireUser(userId: string): Promise<UserRecord> {
    const user = await this.repo.findUserById(userId);
    if (!user) throw unauthorized();
    return user;
  }

  /** Re-authentication for sensitive changes; throttled like sign-in. */
  private async requirePassword(user: UserRecord, password: string): Promise<void> {
    const key = `reauth:${user.id}`;
    const waitS = this.throttle.retryAfterS(key);
    if (waitS > 0) {
      throw new ApiError(429, 'TOO_MANY_ATTEMPTS', `Too many attempts. Try again in ${waitS} seconds.`, waitS);
    }
    if (!(await verifyPassword(password, user.passwordHash))) {
      this.throttle.recordFailure(key);
      throw new ApiError(403, 'WRONG_PASSWORD', 'Your current password is not correct.');
    }
    this.throttle.reset(key);
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hashPassword(randomBytes(16).toString('hex'), this.hashCost);
    return this.dummyHash;
  }
}

function toPublic(user: Pick<UserRecord, 'id' | 'username' | 'email'>): PublicUser {
  return { id: user.id, username: user.username, email: user.email };
}
