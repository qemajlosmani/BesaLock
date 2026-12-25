import { BesaClient, MemoryStorage, type EntryContent, type VaultClient } from '@besalock/client';
import {
  API_VERSION,
  CLIENT_VERSION_HEADER,
  emptyContent,
  LEAK_SERVICE,
  type SyncResponse,
} from '@besalock/core';
import { testServer, type TestServer } from '@besalock/server/testing';
import type { LeakService } from './leak-service.ts';

export type Json = Record<string, unknown>;
/** Sees every answer before the client does and may change it. */
export type Lie = (path: string, answer: Json, request: Json | null) => Json | undefined;

/** The real server, with a liar in front of it. */
export class LyingServer {
  readonly real: TestServer;
  lie: Lie | null = null;
  online = true;
  /** Without one every question about leaks fails the way it does offline. */
  leaks: LeakService | null = null;
  /** Answers a request itself, so that the real server never hears of it. */
  intercept: ((path: string, request: Json) => Json | undefined) | null = null;
  /** Changes a request on its way. */
  change: ((path: string, method: string, body: Json) => Json | undefined) | null = null;
  /** Loses the connection, before the server has heard the request or before its answer arrives. */
  breaks: ((path: string, method: string) => 'before' | 'after' | null) | null = null;
  /** Every byte the clients ever sent. */
  sent = '';
  constructor(real: TestServer = testServer()) {
    this.real = real;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    if (!this.online) throw new TypeError('offline');
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin === LEAK_SERVICE && this.leaks !== null) return this.leaks.fetch(url.href, init);
    if (url.origin !== this.real.origin) throw new TypeError('unknown host');
    const body = typeof init?.body === 'string' ? init.body : '';
    this.sent += `${url.pathname}${url.search}\n${body}\n`;
    const method = init?.method ?? 'GET';
    const broken = this.breaks?.(url.pathname, method) ?? null;
    if (broken === 'before') throw new TypeError('connection lost');
    const own = body === '' ? undefined : this.intercept?.(url.pathname, JSON.parse(body) as Json);
    if (own !== undefined) return Response.json(own);
    const sentInstead =
      body === '' ? undefined : this.change?.(url.pathname, method, JSON.parse(body) as Json);
    const response = await this.real.app.request(
      url.pathname + url.search,
      sentInstead === undefined ? init : { ...init, body: JSON.stringify(sentInstead) },
    );
    if (broken === 'after') throw new TypeError('connection lost');
    const type = response.headers.get('content-type') ?? '';
    if (this.lie === null || !type.includes('json')) return response;
    const answer = (await response.clone().json()) as Json;
    const changed = this.lie(url.pathname, answer, body === '' ? null : (JSON.parse(body) as Json));
    return changed === undefined ? response : Response.json(changed, { status: response.status });
  };

  /** What the server really answers about the recovery key of a person. */
  async recoveryOf(device: TestDevice): Promise<Json> {
    const { token } = JSON.parse(device.storage.text ?? '{}') as { token: string };
    const headers = { authorization: `Bearer ${token}`, [CLIENT_VERSION_HEADER]: `${API_VERSION}` };
    const response = await this.real.app.request('/v1/account/recovery', { headers });
    return (await response.json()) as Json;
  }

  /** Changes the answers to sync requests only. */
  lieInSync(change: (answer: SyncResponse) => void): void {
    this.lie = (path, answer) => {
      if (path !== '/v1/sync') return undefined;
      const copy = structuredClone(answer) as unknown as SyncResponse;
      change(copy);
      return copy as unknown as Json;
    };
  }
}

export class TestDevice {
  readonly storage = new MemoryStorage();
  readonly session = new MemoryStorage();
  readonly client: BesaClient;
  readonly #server: LyingServer;
  private constructor(
    server: LyingServer,
    client: BesaClient,
    from: [MemoryStorage, MemoryStorage],
  ) {
    this.#server = server;
    this.client = client;
    [this.storage, this.session] = from;
  }
  static async start(
    server: LyingServer,
    storage = new MemoryStorage(),
    session = new MemoryStorage(),
  ): Promise<TestDevice> {
    const client = await BesaClient.start({
      storage,
      session,
      fetch: server.fetch,
      now: () => server.real.clock.now,
      deviceName: 'Test',
      live: false,
      leakChecks: true,
    });
    return new TestDevice(server, client, [storage, session]);
  }
  /** The same device after a restart, still unlocked. Avoids the slow passphrase step. */
  async copy(server = this.#server): Promise<TestDevice> {
    const [storage, session] = [new MemoryStorage(), new MemoryStorage()];
    storage.text = this.storage.text;
    session.text = this.session.text;
    return TestDevice.start(server, storage, session);
  }
}

export const PASSPHRASE = 'gravel-Tulip-93-anchor-mist';
export const ANNA = 'anna@example.com';
export const BEN = 'ben@example.com';

/** Gives the value of a result, or fails the test with the reason. */
export function must<T>(result: { ok: true; value: T } | { ok: false; reason: string }): T {
  if (!result.ok) throw new Error(`Refused: ${result.reason}`);
  return result.value;
}

export const login = (title: string, password: string): EntryContent => {
  const content = emptyContent('login', 1);
  return {
    ...content,
    title,
    urls: ['https://hosting.example'],
    fields: content.fields.map((f) => (f.id === 'password' ? { ...f, value: password } : f)),
  };
};
export const passwordOf = (content: EntryContent | undefined): string | undefined =>
  content?.fields.find((f) => f.id === 'password')?.value;
export const entryOf = (client: VaultClient, id: string) =>
  client.state().entries.find((entry) => entry.id === id);

export async function foundCompany(server: LyingServer) {
  const anna = await TestDevice.start(server);
  const kit = must(
    await anna.client.createCompany({
      server: server.real.origin,
      companyName: 'Muster GmbH',
      email: ANNA,
      passphrase: PASSPHRASE,
      serverCode: server.real.code,
      vaultName: 'Private',
      deviceName: 'Test',
    }),
  );
  return { anna, kit };
}

/** Invites somebody, lets them join and confirms them. */
export async function addPerson(server: LyingServer, owner: TestDevice, email = BEN) {
  const link = must(await owner.client.invite(email));
  const device = await TestDevice.start(server);
  const kit = must(
    await device.client.join({
      link,
      passphrase: PASSPHRASE,
      vaultName: 'Private',
      deviceName: 'Test',
    }),
  );
  const [invitation] = must(await owner.client.invitations()).filter((i) => i.email === email);
  must(await owner.client.confirmInvitation(invitation?.id ?? ''));
  must(await device.client.sync());
  return { device, kit, id: device.client.state().account?.id ?? '' };
}
