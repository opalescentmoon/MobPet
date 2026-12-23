import type { MiddlewareHandler } from 'hono';

import { errorBody } from './error-handler.js';
import type { AppEnv } from '../types/app.types.js';

/** Default maximum HTTP request body size: 1 MiB (1,048,576 bytes). */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

function payloadTooLargeMessage(maxBytes: number): string {
  const mb = maxBytes / (1024 * 1024);
  const label = Number.isInteger(mb) ? `${mb} MB` : `${maxBytes} bytes`;
  return `Request body must not exceed ${label}.`;
}

/**
 * Refuses any request whose body exceeds `maxBytes` with 413 PAYLOAD_TOO_LARGE
 * before JSON parsing or route handlers run.
 *
 * Checks `Content-Length` immediately when present, and also meters the raw
 * body stream so chunked requests or spoofed/invalid `Content-Length` headers
 * can never bypass the limit.
 */
export function bodySizeLimit(maxBytes: number = DEFAULT_MAX_BODY_BYTES): MiddlewareHandler<AppEnv> {
  const message = payloadTooLargeMessage(maxBytes);
  const reject = (c: Parameters<MiddlewareHandler<AppEnv>>[0]) =>
    c.json(errorBody('PAYLOAD_TOO_LARGE', message), 413);

  return async (c, next) => {
    const contentLength = c.req.raw.headers.get('content-length');
    if (contentLength !== null && /^\d+$/.test(contentLength.trim())) {
      if (Number(contentLength.trim()) > maxBytes) {
        return reject(c);
      }
    }

    if (!c.req.raw.body) {
      return next();
    }

    const reader = c.req.raw.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return reject(c);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }

    // Reconstruct the Request with the buffered bytes so downstream parsers
    // (c.req.json(), zod validator) read the exact same body.
    c.req.raw = new Request(c.req.raw, { body });
    return next();
  };
}
