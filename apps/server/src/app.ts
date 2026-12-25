import { API_VERSION, CLIENT_VERSION_HEADER, WEB_POLICY } from '@besalock/core';
import { OpenAPIHono } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import type { Context } from './context.ts';
import { metaRoutes } from './meta/routes.ts';
import { Refusal } from './refusal.ts';
import { apiRoutes } from './routes.ts';

const MEGABYTE = 1024 * 1024;

export function createApp(context: Context) {
  const app = new OpenAPIHono();
  app.use(
    secureHeaders({
      // Two years, for this address only: other addresses of the domain are not ours to decide.
      strictTransportSecurity: 'max-age=63072000',
      xFrameOptions: 'DENY',
      referrerPolicy: 'no-referrer',
    }),
  );
  app.use('*', async (c, next) => {
    c.header('Content-Security-Policy', WEB_POLICY);
    await next();
  });
  app.use('/v1/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    const version = Number(c.req.header(CLIENT_VERSION_HEADER) ?? 0);
    if (c.req.path !== '/v1/meta' && version < API_VERSION) throw new Refusal('client_too_old');
    // Changing a vault key sends a new key for every entry, everything else is small.
    const limit = c.req.path.endsWith('/members') ? 32 * MEGABYTE : 3 * MEGABYTE;
    const onError = () => {
      throw new Refusal('too_large');
    };
    return bodyLimit({ maxSize: limit, onError })(c, next);
  });
  app.route('/v1', metaRoutes());
  app.route('/v1', apiRoutes(context));
  app.doc31('/v1/openapi.json', {
    openapi: '3.1.0',
    info: { title: 'BesaLock', version: String(API_VERSION) },
  });
  app.notFound((c) => c.json({ code: 'not_found' }, 404));
  // Never send or log error details: they could contain data from a request.
  app.onError((error, c) => {
    if (error instanceof Refusal)
      return c.json({ code: error.code, ...error.details }, error.status);
    return c.json({ code: 'internal' }, 500);
  });
  return app;
}
