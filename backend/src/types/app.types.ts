/** Hono context variables shared by middleware and routes. */
export interface AppEnv {
  Variables: {
    requestId: string;
    /** Set by the chat route so the error handler can localize contacts. */
    chatLocale?: string;
  };
}
