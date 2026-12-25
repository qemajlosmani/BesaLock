import type { ClientState, Result, VaultClient } from './contract.ts';

/**
 * Lets a screen use a client that lives elsewhere: in a web worker, or in the background script
 * of the extension. Keys never cross, only calls, results and what is shown.
 */
export interface Port {
  post(message: unknown): void;
  listen(receive: (message: unknown) => void): void;
}

type Method = Exclude<keyof VaultClient, 'state' | 'subscribe'>;
const METHODS = {
  createCompany: true,
  join: true,
  addDevice: true,
  recover: true,
  unlock: true,
  unlockWithPasskey: true,
  passkeyRequest: true,
  lock: true,
  forgetDevice: true,
  sync: true,
  dismissWarning: true,
  saveEntry: true,
  deleteEarlierValues: true,
  deleteEntry: true,
  deleteEntries: true,
  moveEntries: true,
  moveToVault: true,
  setFavourite: true,
  setLeakCheck: true,
  checkLeaks: true,
  createGroup: true,
  changeGroup: true,
  deleteGroup: true,
  previewImport: true,
  importFile: true,
  exportFile: true,
  createVault: true,
  renameVault: true,
  setMember: true,
  removeMember: true,
  invite: true,
  invitations: true,
  confirmInvitation: true,
  renameCompany: true,
  setUserRole: true,
  revokeUser: true,
  changePassphrase: true,
  checkPassphrase: true,
  addPasskey: true,
  removePasskey: true,
  newRecoveryKit: true,
  confirmRecoveryKit: true,
  dropRecoveryKit: true,
  dismissKitNotice: true,
  setupCode: true,
  devices: true,
  signOutDevice: true,
  activity: true,
} as const satisfies Record<Method, true>;

interface Call {
  call: number;
  method: Method;
  args: unknown[];
}
type Answer = { state: ClientState } | { answer: number; result?: unknown; failed?: true };

const isCall = (message: unknown): message is Call =>
  typeof message === 'object' &&
  message !== null &&
  'method' in message &&
  typeof message.method === 'string' &&
  Object.hasOwn(METHODS, message.method) &&
  'args' in message &&
  Array.isArray(message.args);

/** Returns a function that ends the connection. */
export function serveClient(client: VaultClient, port: Port): () => void {
  const post = (answer: Answer) => {
    port.post(answer);
  };
  port.listen((message) => {
    if (!isCall(message)) return;
    const { call, method, args } = message;
    const run = client[method].bind(client) as (...args: unknown[]) => Promise<unknown>;
    run(...args).then(
      (result) => {
        // The new state first, so that a screen never shows the old one after a result.
        post({ state: client.state() });
        post({ answer: call, result });
      },
      () => {
        post({ answer: call, failed: true });
      },
    );
  });
  post({ state: client.state() });
  return client.subscribe((state) => {
    post({ state });
  });
}

/** Resolves as soon as the other side has told its state. */
export function connectClient(port: Port): Promise<VaultClient> {
  const listeners = new Set<(state: ClientState) => void>();
  const waiting = new Map<number, (answer: { result?: unknown; failed?: true }) => void>();
  let current: ClientState | null = null;
  let calls = 0;

  return new Promise((resolve) => {
    port.listen((message) => {
      const answer = message as Answer;
      if ('state' in answer) {
        const first = current === null;
        current = answer.state;
        for (const listener of listeners) listener(answer.state);
        if (first) resolve(client(answer.state));
      } else {
        waiting.get(answer.answer)?.(answer);
        waiting.delete(answer.answer);
      }
    });
  });

  function client(first: ClientState): VaultClient {
    const call =
      (method: Method) =>
      (...args: unknown[]) =>
        new Promise<unknown>((resolve, reject) => {
          const id = ++calls;
          waiting.set(id, ({ result, failed }) => {
            if (failed) reject(new Error(`The client failed in ${method}`));
            else resolve(result as Result<unknown>);
          });
          port.post({ call: id, method, args } satisfies Call);
        });
    const methods = Object.fromEntries(
      (Object.keys(METHODS) as Method[]).map((method) => [method, call(method)]),
    );
    return {
      ...methods,
      state: () => current ?? first,
      subscribe: (listener: (state: ClientState) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as VaultClient;
  }
}
