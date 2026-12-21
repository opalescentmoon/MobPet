import type { AuthContext } from '../services/auth/auth.service.js';

/** Hono context variables shared by middleware and routes. */
export interface AppEnv {
  Variables: {
    requestId: string;
    /** Set by the auth middleware for a valid session; never from the request body. */
    auth?: AuthContext;
  };
}
