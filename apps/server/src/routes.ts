import {
  acceptInvitationRequest,
  accountKeysResponse,
  activeUser,
  activityResponse,
  addPasskeyRequest,
  apiId,
  apiSession,
  apiVaultRecord,
  apiVaultSetup,
  appendCompanyRequest,
  appendVaultRequest,
  challengeRequest,
  challengeResponse,
  conflictResponse,
  createCompanyRequest,
  createInvitationRequest,
  deleteEntryRequest,
  devicesResponse,
  errorResponse,
  invitationsResponse,
  openInvitationResponse,
  kitNoteRequest,
  putEntryRequest,
  recoveryResponse,
  replaceRecoveryRequest,
  renameVaultRequest,
  replacePassphraseRequest,
  signInRequest,
  signInResponse,
  syncResponse,
  type UserId,
} from '@besalock/core';
import { getConnInfo } from '@hono/node-server/conninfo';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context as Http } from 'hono';
import { streamSSE } from 'hono/streaming';
import * as auth from './auth/service.ts';
import * as company from './company/service.ts';
import type { Caller, Context } from './context.ts';
import { Refusal } from './refusal.ts';
import { changesSince } from './sync/service.ts';
import * as vaults from './vaults/service.ts';

const done = z.strictObject({});
const vaultLogResponse = z.strictObject({ log: z.array(apiVaultRecord) });
const vaultPath = z.object({ vaultId: apiId });
const entryPath = z.object({ vaultId: apiId, entryId: apiId });

const json = <T extends z.ZodType>(schema: T) => ({ content: { 'application/json': { schema } } });
const answers = <T extends z.ZodType>(schema: T) => ({
  200: { description: 'Done', ...json(schema) },
  default: { description: 'Refused, with a fixed code', ...json(errorResponse) },
});
const body = <T extends z.ZodType>(schema: T) => ({ ...json(schema), required: true });

/** All calls under /v1. Thin on purpose: every rule is in the services. */
export function apiRoutes(context: Context) {
  const app = new OpenAPIHono({
    defaultHook: (result) => {
      if (!result.success) throw new Refusal('invalid_request');
    },
  });
  const caller = (c: Http): Caller => {
    const header = c.req.header('authorization') ?? '';
    if (!header.startsWith('Bearer ')) throw new Refusal('not_signed_in');
    return auth.callerOf(context, header.slice(7));
  };
  const address = (c: Http): string => {
    // The last address was added by our own proxy, everything before it can be invented.
    const forwarded = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
    if (context.config.trustProxy && forwarded) return forwarded;
    try {
      return getConnInfo(c).remote.address ?? 'unknown';
    } catch {
      return 'unknown';
    }
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/companies',
      request: { body: body(createCompanyRequest) },
      responses: answers(apiSession),
    }),
    (c) => c.json({ token: company.createCompany(context, c.req.valid('json'), address(c)) }, 200),
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/auth/challenge',
      request: { body: body(challengeRequest) },
      responses: answers(challengeResponse),
    }),
    (c) => {
      const { accountId } = c.req.valid('json');
      return c.json({ challenge: auth.createChallenge(context, accountId, address(c)) }, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/auth/session',
      request: { body: body(signInRequest) },
      responses: answers(signInResponse),
    }),
    (c) => c.json(auth.signIn(context, c.req.valid('json'), address(c)), 200),
  );
  app.openapi(
    createRoute({ method: 'get', path: '/account/keys', responses: answers(accountKeysResponse) }),
    (c) => c.json(auth.accountKeys(context, caller(c).userId), 200),
  );
  app.openapi(
    createRoute({
      method: 'put',
      path: '/account/passphrase',
      request: { body: body(replacePassphraseRequest) },
      responses: answers(done),
    }),
    (c) => {
      auth.replacePassphrase(context, caller(c), c.req.valid('json'), address(c));
      return c.json({}, 200);
    },
  );
  app.openapi(
    createRoute({ method: 'get', path: '/account/recovery', responses: answers(recoveryResponse) }),
    (c) => c.json(auth.recoveryOf(context, caller(c).userId), 200),
  );
  app.openapi(
    createRoute({
      method: 'put',
      path: '/account/recovery',
      request: { body: body(replaceRecoveryRequest) },
      responses: answers(done),
    }),
    (c) => {
      auth.replaceRecovery(context, caller(c), c.req.valid('json'), address(c));
      return c.json({}, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'put',
      path: '/account/recovery/note',
      request: { body: body(kitNoteRequest) },
      responses: answers(done),
    }),
    (c) => {
      auth.setKitNote(context, caller(c), c.req.valid('json'));
      return c.json({}, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/account/passkeys',
      request: { body: body(addPasskeyRequest) },
      responses: answers(done),
    }),
    (c) => {
      auth.addPasskey(context, caller(c), c.req.valid('json'), address(c));
      return c.json({}, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'delete',
      path: '/account/passkeys/{methodId}',
      request: { params: z.object({ methodId: apiId }) },
      responses: answers(done),
    }),
    (c) => {
      auth.removePasskey(context, caller(c), c.req.valid('param').methodId);
      return c.json({}, 200);
    },
  );
  app.openapi(
    createRoute({ method: 'get', path: '/devices', responses: answers(devicesResponse) }),
    (c) => {
      const { userId, deviceId: own } = caller(c);
      const devices = context.db
        .devices(userId)
        .map(({ deviceId, name, createdAt, lastSeenAt }) => ({
          deviceId,
          name,
          createdAt,
          lastSeenAt,
          current: deviceId === own,
        }));
      return c.json({ devices }, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'delete',
      path: '/devices/{deviceId}',
      request: { params: z.object({ deviceId: apiId }) },
      responses: answers(done),
    }),
    (c) => {
      const { userId, companyId } = caller(c);
      const { deviceId } = c.req.valid('param');
      context.change(companyId, () => {
        if (!context.db.removeDevice(userId, deviceId)) throw new Refusal('not_found');
        context.log(companyId, userId, 'device_removed');
      });
      return c.json({}, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/company/log',
      request: { body: body(appendCompanyRequest) },
      responses: answers(done),
    }),
    (c) => {
      company.appendCompanyRecord(context, caller(c), c.req.valid('json'));
      return c.json({}, 200);
    },
  );
  app.openapi(
    createRoute({ method: 'get', path: '/invitations', responses: answers(invitationsResponse) }),
    (c) => c.json({ invitations: company.listInvitations(context, caller(c)) }, 200),
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/invitations',
      request: { body: body(createInvitationRequest) },
      responses: answers(done),
    }),
    (c) => {
      company.createInvitation(context, caller(c), c.req.valid('json'));
      return c.json({}, 200);
    },
  );
  const invitationPath = z.object({ invitationId: apiId });
  app.openapi(
    createRoute({
      method: 'get',
      path: '/invitations/{invitationId}',
      request: { params: invitationPath },
      responses: answers(openInvitationResponse),
    }),
    (c) => {
      const { invitationId } = c.req.valid('param');
      return c.json(company.showInvitation(context, invitationId, address(c)), 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/invitations/{invitationId}/accept',
      request: { params: invitationPath, body: body(acceptInvitationRequest) },
      responses: answers(apiSession),
    }),
    (c) => {
      const { invitationId } = c.req.valid('param');
      const request = c.req.valid('json');
      const token = company.acceptInvitation(context, invitationId, request, address(c));
      return c.json({ token }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/vaults',
      request: { body: body(apiVaultSetup) },
      responses: answers(done),
    }),
    (c) => {
      vaults.createVault(context, caller(c), c.req.valid('json'));
      return c.json({}, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'get',
      path: '/vaults/{vaultId}/members',
      request: { params: vaultPath },
      responses: answers(vaultLogResponse),
    }),
    (c) => c.json({ log: vaults.vaultLog(context, caller(c), c.req.valid('param').vaultId) }, 200),
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/vaults/{vaultId}/members',
      request: { params: vaultPath, body: body(appendVaultRequest) },
      responses: answers(done),
    }),
    (c) => {
      const { vaultId } = c.req.valid('param');
      vaults.appendVaultRecord(context, caller(c), vaultId, c.req.valid('json'));
      return c.json({}, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'put',
      path: '/vaults/{vaultId}/info',
      request: { params: vaultPath, body: body(renameVaultRequest) },
      responses: answers(done),
    }),
    (c) => {
      const { vaultId } = c.req.valid('param');
      vaults.renameVault(context, caller(c), vaultId, c.req.valid('json'));
      return c.json({}, 200);
    },
  );
  const entryAnswers = {
    ...answers(done),
    409: { description: 'Someone else saved first', ...json(conflictResponse) },
  };
  app.openapi(
    createRoute({
      method: 'put',
      path: '/vaults/{vaultId}/entries/{entryId}',
      request: { params: entryPath, body: body(putEntryRequest) },
      responses: entryAnswers,
    }),
    (c) => {
      const { baseVersion, record, ...boxes } = c.req.valid('json');
      vaults.saveEntry(context, caller(c), c.req.valid('param'), baseVersion, record, boxes);
      return c.json({}, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: '/vaults/{vaultId}/entries/{entryId}/tombstone',
      request: { params: entryPath, body: body(deleteEntryRequest) },
      responses: entryAnswers,
    }),
    (c) => {
      const { baseVersion, record } = c.req.valid('json');
      vaults.saveEntry(context, caller(c), c.req.valid('param'), baseVersion, record, null);
      return c.json({}, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/sync',
      request: { query: z.object({ since: z.coerce.number().int().min(0).default(0) }) },
      responses: answers(syncResponse),
    }),
    (c) => c.json(changesSince(context, caller(c), c.req.valid('query').since), 200),
  );
  app.openapi(
    createRoute({ method: 'get', path: '/activity', responses: answers(activityResponse) }),
    (c) => {
      const { userId, companyId } = caller(c);
      const isOwner = activeUser(context.company(companyId), userId as UserId)?.role === 'owner';
      const managed = context.db
        .membershipsOf(userId)
        .filter((m) => m.role === 'manager')
        .map((m) => m.vaultId);
      const rows = context.db.activity(companyId, isOwner ? null : { userId, vaults: managed });
      const activity = rows.map(({ id, at, actorId, action, vaultId, subjectId }) => ({
        id,
        at,
        actorId,
        action,
        vaultId,
        subjectId,
      }));
      return c.json({ activity }, 200);
    },
  );

  app.get('/events', (c) => {
    const { companyId } = caller(c);
    return streamSSE(c, async (stream) => {
      let changed = false;
      let wake: () => void = () => undefined;
      const stop = context.signals.listen(companyId, () => {
        changed = true;
        wake();
      });
      stream.onAbort(() => {
        wake();
      });
      try {
        while (!stream.aborted) {
          // Ends when the device was signed out meanwhile.
          caller(c);
          await stream.writeSSE({ event: changed ? 'changed' : 'alive', data: '' });
          changed = false;
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 25_000);
            wake = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        }
      } catch {
        // Signed out or gone. Closing the stream is the answer.
      } finally {
        stop();
      }
    });
  });
  return app;
}
