import { createApp } from '../app.ts';
import { newServerCode } from '../company/service.ts';
import { Context } from '../context.ts';
import { Database } from '../db/database.ts';

/** The real server without a network, for tests. The test controls the clock. */
export function testServer(path = ':memory:', origin = 'https://vault.example') {
  const clock = { now: 1_800_000_000_000 };
  const db = new Database(path);
  const context = new Context(db, { origin, trustProxy: true }, () => clock.now);
  return { origin, clock, db, context, app: createApp(context), code: newServerCode(context) };
}
export type TestServer = ReturnType<typeof testServer>;
