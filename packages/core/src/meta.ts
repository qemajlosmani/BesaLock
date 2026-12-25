import * as z from 'zod';

/** Keep every visible use of the name behind this constant. */
export const PRODUCT_NAME = 'BesaLock';

/** Of the whole product. A test keeps package.json and the extension's manifest in line. */
export const VERSION = '1.6.1';

/** The only host besides its own server a client talks to, and only after the person agreed. */
export const LEAK_SERVICE = 'https://api.pwnedpasswords.com';

/** What the web app may load and contact. Sent by the server, and kept by the service worker. */
export const WEB_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self'",
  "font-src 'self'",
  // The web app asks the leak service itself, so that the server never sees what it checks.
  `connect-src 'self' ${LEAK_SERVICE}`,
  "worker-src 'self'",
  // The file that lets a browser install the web app. Only from our own server.
  "manifest-src 'self'",
  "base-uri 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * Raised whenever a client that only knows the previous number could no longer work safely.
 * 2: the company log can hold a name.
 * 3: earlier values can be deleted. Older clients would bring them back when they join two changes.
 */
export const API_VERSION = 3;

/** Answer of `GET /v1/meta`: tells a client whether it may talk to this server. */
export const metaResponse = z.strictObject({
  name: z.string(),
  apiVersion: z.int().positive(),
  oldestClientApiVersion: z.int().positive(),
});
export type MetaResponse = z.infer<typeof metaResponse>;
