import {
  accountKeysResponse,
  activeUser,
  activityResponse,
  apiSession,
  applyCompanyRecord,
  applyEdit,
  applyVaultRecord,
  arrangeGroups,
  challengeResponse,
  cleanCompanyName,
  companyPin,
  CONTENT_SCHEMA,
  MAX_CONTENT,
  MAX_TEXT,
  decodeInvitation,
  decodeRecoveryKey,
  decodeSetupCode,
  devicesResponse,
  encodeInvitation,
  encodeRecoveryKey,
  encodeSetupCode,
  entryContent,
  EXPORT_SCHEMA,
  favouritesContent,
  fieldValue,
  groupContent,
  groupsBelow,
  idBytes,
  idFrom,
  invitationsResponse,
  isEntry,
  mayPlaceGroup,
  mayWrite,
  mergeItems,
  nextCompanyRecord,
  openInvitationResponse,
  passphraseAccepted,
  planVaultChange,
  readImport,
  recoveryResponse,
  safetyCode,
  serverOrigin,
  signCompanyRecord,
  signEntryRecord,
  signInResponse,
  signVaultRecord,
  syncResponse,
  ZERO_HASH,
  type AccountKeys,
  type ApiEntry,
  type ApiVaultRecord,
  type AuthMethod,
  type CompanyId,
  type CompanyState,
  type EntryContent,
  type EntryId,
  type ExportContent,
  type GroupContent,
  readExport,
  type ImportResult,
  type ItemContent,
  type SetupCode,
  type SignInMethod,
  type Signed,
  type SignedVaultRecord,
  type UserId,
  type VaultAction,
  type VaultId,
} from '@besalock/core';
import {
  asKey,
  checkInvitationMac,
  equalBytes,
  hash,
  invitationMac,
  invitationSecret,
  isExport,
  newEntryKey,
  newId,
  newRecoveryKey,
  newRootSeed,
  newVaultKey,
  openExport,
  passkeyPrfInput,
  sealEntry,
  sealExport,
  sealVaultInfo,
  signingPublicKey,
  toBase64Url,
  unlockWithPasskey,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
  unwrapRootKey,
  utf8ToBytes,
  wrapEntryKey,
  wrapRootKey,
  wrapVaultKey,
  type AccountKey,
  type RootSeed,
  type UnlockKeys,
  type VaultKey,
} from '@besalock/crypto';
import * as z from 'zod';
import {
  bytesOf,
  newAccount,
  newPasskey,
  openAccountKey,
  openReader,
  openWithPasskey,
  passphraseMethod,
  recoveryMethod,
  signChallenge,
} from './account.ts';
import { Api, nothing } from './api.ts';
import { checkServer } from './check-server.ts';
import {
  EMPTY_STATE,
  fail,
  ok,
  type ClientState,
  type FailReason,
  type GroupView,
  type ImportReport,
  type PasskeyRequest,
  type RecoveryKit,
  type Result,
  type UserRole,
  type VaultClient,
  type VaultRole,
  type WarningView,
} from './contract.ts';
import { KitNotes, sameMethod, type OpenKit } from './kit.ts';
import { LeakNotes } from './leaks.ts';
import { followChanges } from './live.ts';
import {
  applySync,
  entryKeyOf,
  extendCompany,
  isActive,
  loadReplica,
  readEntry,
  saveReplica,
  type Reader,
  type Replica,
  type VaultCopy,
} from './replica.ts';
import {
  EMPTY_CACHE,
  savedDevice,
  type DeviceStorage,
  type SavedDevice,
  type SavedKit,
  type SessionMemory,
} from './storage.ts';

export interface ClientOptions {
  storage: DeviceStorage;
  session?: SessionMemory;
  fetch: typeof fetch;
  now: () => number;
  /** Shown in the list of devices after signing in again. */
  deviceName: string;
  /** Keep a connection open that tells about changes. */
  live: boolean;
  /** Check new passwords and those of last week by itself, once the person has agreed. */
  leakChecks?: boolean;
}

/** Exists only while unlocked. */
interface Open {
  accountKey: AccountKey;
  reader: Reader;
  replica: Replica;
  leaks: LeakNotes;
  kits: KitNotes;
  /** The server was asked about the recovery kit, whatever came of it. */
  kitAsked: boolean;
  stopLive: () => void;
}

const done = ok(undefined);
/** Before a device has asked for the first time, it knows the recovery key from its own setup. */
function knownKit({ kit, keys }: SavedDevice): SavedKit | null {
  if (kit !== null) return kit;
  const method = keys.methods.find((known) => known.method === 'recovery');
  if (method === undefined) return null;
  return { method, note: null, doubt: null, astray: false, notice: null };
}
const setupCodeOf = ({ server, keys, secretKey, pin }: SavedDevice): string =>
  encodeSetupCode({
    server,
    accountId: keys.accountId as UserId,
    secretKey: bytesOf(secretKey),
    pin: bytesOf(pin),
  });
const RETRIES = 4;
const signedText = (signed: Signed) => ({
  record: toBase64Url(signed.record),
  signature: toBase64Url(signed.signature),
});
const vaultRecordText = (signed: SignedVaultRecord): ApiVaultRecord => ({
  ...signedText(signed),
  wraps: [...signed.wraps].map(([recipientId, wrapped]) => ({
    recipientId,
    wrapped: toBase64Url(wrapped),
  })),
  snapshot:
    signed.snapshot &&
    [...signed.snapshot].map(([entryId, entry]) => ({
      entryId,
      version: entry.version,
      hash: toBase64Url(entry.hash),
    })),
});
const vaultInfo = (name: string) => utf8ToBytes(JSON.stringify({ schema: 1, name }));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The real client. Everything runs one after the other, so no step sees a half-done one. */
export class BesaClient implements VaultClient {
  readonly #options: ClientOptions;
  readonly #listeners = new Set<(state: ClientState) => void>();
  #api: Api | null = null;
  #device: SavedDevice | null = null;
  #open: Open | null = null;
  #state: ClientState = EMPTY_STATE;
  #warnings: WarningView[] = [];
  #online = false;
  #written = '';
  #queue: Promise<unknown> = Promise.resolve();
  #checking: Promise<boolean> | null = null;
  #shownAt = 0;
  /** Shown to the person, but not confirmed yet. */
  #newKit: OpenKit | null = null;

  private constructor(options: ClientOptions) {
    this.#options = options;
  }

  /** Reads what the device has stored, and unlocks if the browser still holds the session. */
  static async start(options: ClientOptions): Promise<BesaClient> {
    const client = new BesaClient(options);
    await client.#read();
    const session = await options.session?.read();
    if (typeof session === 'string') {
      const key = bytesOf(session);
      if (key.length === 32) await client.#openWith(asKey<AccountKey>(key));
    }
    client.#publish();
    return client;
  }
  async #read(): Promise<void> {
    const text = await this.#options.storage.read();
    this.#device = null;
    if (text === null) return;
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const saved = savedDevice.safeParse(json);
    // Damaged or from another version. The server has everything, so the device starts anew.
    if (!saved.success) return;
    this.#written = text;
    this.#use(saved.data);
  }

  state(): ClientState {
    return this.#state;
  }
  subscribe(listener: (state: ClientState) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // ---------------------------------------------------------------- helpers

  #run<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
    const result = this.#queue.then(work);
    this.#queue = result.catch(() => undefined);
    return result.finally(() => {
      this.#publish();
    });
  }
  #runOpen<T>(work: (open: Open, api: Api) => Promise<Result<T>>): Promise<Result<T>> {
    return this.#run(() =>
      this.#open === null || this.#api === null
        ? Promise.resolve(fail('locked'))
        : work(this.#open, this.#api),
    );
  }

  #use(device: SavedDevice): void {
    this.#device = device;
    if (this.#api?.server !== device.server)
      this.#api = new Api(device.server, this.#options.fetch);
    this.#api.token = device.token;
  }
  async #save(change: Partial<SavedDevice> = {}): Promise<void> {
    if (this.#device === null) return;
    const { replica } = this.#open ?? {};
    const cache = replica === undefined ? this.#device.cache : saveReplica(replica);
    const companyName = replica?.company?.name ?? this.#device.companyName;
    const leaks = this.#open === null ? this.#device.leaks : this.#open.leaks.sealed();
    this.#use({ ...this.#device, cache, companyName, leaks, ...change });
    const text = JSON.stringify(this.#device);
    if (text === this.#written) return;
    await this.#options.storage.write(text);
    this.#written = text;
  }

  #publish(): void {
    const device = this.#device;
    const open = this.#open;
    let state: ClientState;
    if (device === null) state = EMPTY_STATE;
    else {
      const { accountId: id, email } = device.keys;
      const own = open?.replica.company?.users.get(id as UserId);
      const account = {
        id,
        email,
        server: device.server,
        role: own?.role ?? 'member',
        company: open?.replica.company?.name ?? device.companyName,
      } as const;
      state = {
        ...EMPTY_STATE,
        status:
          open === null
            ? 'locked'
            : isActive(open.replica, open.reader.id)
              ? 'unlocked'
              : 'waiting',
        online: this.#online,
        account,
        warnings: this.#warnings,
        passkeys: device.keys.passkeys.map(({ methodId, name, createdAt, credentialId }) => ({
          id: methodId,
          name,
          createdAt,
          credentialId,
        })),
        ...(open === null
          ? {}
          : { ...views(open), kit: open.kits.view(knownKit(device), open.kitAsked) }),
      };
    }
    this.#state = state;
    for (const listener of this.#listeners) listener(state);
  }
  #warn(warnings: WarningView[]): void {
    const fresh = warnings.filter((w) => !this.#warnings.some((known) => same(known, w)));
    this.#warnings = [...this.#warnings, ...fresh];
  }

  // ---------------------------------------------------------------- signing in

  async #proof(api: Api, accountId: string, deviceId: string, keys: UnlockKeys) {
    const answer = await api.call('POST', '/auth/challenge', challengeResponse, { accountId });
    if (!answer.ok) return answer;
    const { challenge } = answer.value;
    const signature = signChallenge(api.server, accountId, deviceId, challenge, keys.auth);
    return ok({ challenge, signature });
  }

  async #signIn(
    api: Api,
    accountId: string,
    device: { deviceId: string; name: string },
    method: SignInMethod,
    unlock: UnlockKeys,
    open: (keys: AccountKeys) => AccountKey | undefined,
  ): Promise<Result<{ token: string; keys: AccountKeys; accountKey: AccountKey }>> {
    const proof = await this.#proof(api, accountId, device.deviceId, unlock);
    if (!proof.ok) return proof;
    const request = { accountId, method, ...proof.value, device };
    const answer = await api.call('POST', '/auth/session', signInResponse, request);
    if (!answer.ok) return answer;
    const { token, keys } = answer.value;
    // The server accepted us, so a key that does not open was changed by the server.
    const accountKey = open(keys);
    if (keys.accountId !== accountId || accountKey === undefined) return fail('tampered');
    return ok({ token, keys, accountKey });
  }

  /** Opens the local copy. The device stays locked when the keys do not fit it. */
  async #openWith(accountKey: AccountKey): Promise<boolean> {
    const device = this.#device;
    if (device === null) return false;
    const reader = openReader(device.keys, accountKey, bytesOf(device.pin));
    if (reader === undefined) return false;
    const { replica, warnings } = loadReplica(device.cache, reader);
    this.#warn(warnings);
    const leaks = new LeakNotes(accountKey, idBytes(device.keys.accountId), device.leaks);
    const kits = new KitNotes(accountKey, idBytes(device.keys.accountId));
    const stopLive = () => undefined;
    this.#open = { accountKey, reader, replica, leaks, kits, kitAsked: false, stopLive };
    await this.#options.session?.write(toBase64Url(accountKey));
    if (this.#options.live && this.#api !== null)
      this.#open.stopLive = followChanges(this.#api, () => {
        void this.sync();
      });
    return true;
  }

  async #close(): Promise<void> {
    this.#newKit = null;
    if (this.#open !== null) {
      this.#open.stopLive();
      this.#open.leaks.stop.abort();
      this.#open.accountKey.fill(0);
      this.#open.reader.secrets.signing.fill(0);
      this.#open.reader.secrets.sharing.fill(0);
      for (const vault of this.#open.replica.vaults.values())
        for (const key of vault.keys.values()) key.fill(0);
      this.#open = null;
    }
    this.#online = false;
    await this.#options.session?.clear();
  }

  unlock(passphrase: string): Promise<Result> {
    return this.#unlockBy('passphrase', ({ keys, secretKey }) => {
      const id = idBytes(keys.accountId);
      const unlock = unlockWithPassphrase(passphrase, bytesOf(secretKey), id);
      return ok({ unlock, open: (from) => openAccountKey(from, 'passphrase', unlock) });
    });
  }

  passkeyRequest(): Promise<Result<PasskeyRequest>> {
    const device = this.#device;
    if (device === null) return Promise.resolve(fail('not_found'));
    const accountId = idBytes(device.keys.accountId);
    return Promise.resolve(ok({ accountId, prfInput: passkeyPrfInput(accountId) }));
  }

  unlockWithPasskey(credentialId: string, prf: Uint8Array): Promise<Result> {
    return this.#unlockBy('passkey', ({ keys }) => {
      if (prf.length !== 32) return fail('passkey_unsupported');
      const known = keys.passkeys.some((passkey) => passkey.credentialId === credentialId);
      if (!known) return fail('passkey_unknown');
      const unlock = unlockWithPasskey(prf, idBytes(keys.accountId));
      const open = (from: AccountKeys) => openWithPasskey(from, credentialId, unlock);
      // The passkey is the right one, so the box was changed by whoever stored it.
      return open(keys) === undefined ? fail('tampered') : ok({ unlock, open });
    });
  }

  #unlockBy(
    method: SignInMethod,
    prepare: (device: SavedDevice) => Result<{
      unlock: UnlockKeys;
      open: (keys: AccountKeys) => AccountKey | undefined;
    }>,
  ): Promise<Result> {
    return this.#run(async () => {
      if (this.#open !== null) return done;
      // Another tab may have changed the passphrase or removed the account.
      await this.#read();
      const [device, api] = [this.#device, this.#api];
      if (device === null || api === null) return fail('not_found');
      const prepared = prepare(device);
      if (!prepared.ok) return prepared;
      const { unlock, open } = prepared.value;
      const refused = method === 'passkey' ? 'passkey_unknown' : 'wrong_credentials';
      const local = open(device.keys);
      if (local !== undefined && device.token !== null) {
        if (!(await this.#openWith(local))) return fail('tampered');
        const synced = await this.#sync();
        if (synced.ok || synced.reason !== 'session_ended') {
          const keys = await this.#fetchPasskeys(device);
          if (open(keys) !== undefined) return done;
          // Removed on another device: this one only learns it now.
          await this.#close();
          return fail(refused);
        }
      }
      // Signed out meanwhile, or the passphrase was changed on another device.
      const { accountId } = device.keys;
      const named = { deviceId: device.deviceId, name: this.#options.deviceName };
      const signedIn = await this.#signIn(api, accountId, named, method, unlock, open);
      if (!signedIn.ok) {
        const offline = signedIn.reason === 'unreachable';
        if (offline && local !== undefined && (await this.#openWith(local))) return done;
        if (offline && local === undefined) return fail(refused);
        return signedIn.reason === 'wrong_credentials' ? fail(refused) : signedIn;
      }
      const { token, keys: accountKeys, accountKey } = signedIn.value;
      if (accountKeys.companyId !== device.keys.companyId) return fail('tampered');
      await this.#save({ token, keys: accountKeys });
      if (!(await this.#openWith(accountKey))) return fail('tampered');
      return this.#syncAfterUnlock();
    });
  }

  /**
   * Passkeys can be added and removed on other devices. Only their list is taken from the server:
   * a wrong one cannot open anything, and the passphrase keeps working whatever the server says.
   */
  async #fetchPasskeys({ keys }: SavedDevice): Promise<AccountKeys> {
    const answer = await this.#api?.call('GET', '/account/keys', accountKeysResponse);
    if (!answer?.ok || answer.value.accountId !== keys.accountId) return keys;
    const next = { ...keys, passkeys: answer.value.passkeys };
    await this.#save({ keys: next });
    return next;
  }

  /** Being offline or a refused entry does not keep anyone out. It is shown as a warning. */
  async #syncAfterUnlock(): Promise<Result> {
    const synced = await this.#sync();
    return !synced.ok && synced.reason === 'session_ended' ? synced : done;
  }

  lock(): Promise<void> {
    return this.#run(async () => {
      await this.#close();
      return done;
    }).then(() => undefined);
  }

  forgetDevice(): Promise<Result> {
    return this.#run(async () => {
      const device = this.#device;
      if (device !== null && device.token !== null)
        await this.#api?.call('DELETE', `/devices/${device.deviceId}`, nothing);
      await this.#close();
      await this.#options.storage.clear();
      this.#device = null;
      this.#api = null;
      this.#written = '';
      this.#warnings = [];
      return done;
    });
  }

  // ---------------------------------------------------------------- setting up

  async #server(address: string): Promise<Result<Api>> {
    const origin = serverOrigin(address);
    if (origin === undefined) return fail('unreachable');
    const checked = await checkServer(origin, this.#options.fetch);
    return checked.ok ? ok(new Api(origin, this.#options.fetch)) : fail(checked.reason);
  }

  async #begin(
    device: Omit<SavedDevice, 'format' | 'companyName' | 'leaks' | 'kit'>,
    accountKey: AccountKey,
  ): Promise<Result> {
    await this.#close();
    this.#api = null;
    this.#warnings = [];
    this.#use({ format: 1, companyName: '', leaks: null, kit: null, ...device });
    await this.#save();
    if (!(await this.#openWith(accountKey))) return fail('tampered');
    return this.#syncAfterUnlock();
  }

  createCompany(input: Parameters<VaultClient['createCompany']>[0]): Promise<Result<RecoveryKit>> {
    return this.#run(async () => {
      if (!passphraseAccepted(input.passphrase)) return fail('weak_passphrase');
      const server = await this.#server(input.server);
      if (!server.ok) return server;
      const api = server.value;
      const email = input.email.trim().toLowerCase();
      const account = newAccount(input.passphrase, input.deviceName);
      const companyId: CompanyId = idFrom(newId());
      const root = newRootSeed();
      const signed = signCompanyRecord(
        {
          companyId,
          seq: 1,
          prevHash: ZERO_HASH,
          action: 'found',
          userId: account.id,
          role: 'owner',
          signingKey: account.publicKeys.signing,
          sharingKey: account.publicKeys.sharing,
          newRootKey: signingPublicKey(root),
          time: this.#options.now(),
          email,
        },
        root,
      );
      let company = applyCompanyRecord(null, signed, companyId);
      if (company === undefined) throw new Error('Own record refused');
      const name = cleanCompanyName(input.companyName);
      let named: Signed | null = null;
      if (name !== '') {
        const change = { action: 'name', email: name, time: this.#options.now() } as const;
        named = signCompanyRecord(nextCompanyRecord(company, change), root);
        company = applyCompanyRecord(company, named, companyId);
        if (company === undefined) throw new Error('Own record refused');
      }
      const vault = this.#newVault(input.vaultName, account);
      const ref = { companyId: idBytes(companyId), ownerId: idBytes(account.id) };
      const answer = await api.call('POST', '/companies', apiSession, {
        serverCode: input.serverCode,
        companyId,
        account: account.setup,
        record: signedText(signed),
        name: named && signedText(named),
        rootWrap: toBase64Url(wrapRootKey(account.publicKeys.sharing, ref, root)),
        vault: this.#vaultSetup(vault, company, account.id, account.secrets.signing),
      });
      if (!answer.ok) return answer;
      return this.#finishSetup(api, account, answer.value.token, email, companyId, {
        pin: companyPin(company.rootKey),
        firstVault: null,
        cache: EMPTY_CACHE,
      });
    });
  }

  join(input: Parameters<VaultClient['join']>[0]): Promise<Result<RecoveryKit>> {
    return this.#run(async () => {
      if (!passphraseAccepted(input.passphrase)) return fail('weak_passphrase');
      const link = decodeInvitation(input.link);
      if (link === undefined) return fail('invalid_code');
      const server = await this.#server(link.server);
      if (!server.ok) return server;
      const api = server.value;
      const path = `/invitations/${link.invitationId}`;
      const opened = await api.call('GET', path, openInvitationResponse);
      if (!opened.ok) return opened;
      const { companyId, email, companyLog } = opened.value;
      if (companyId !== link.companyId) return fail('tampered');
      // The link names the root key. Without a match, somebody else's company is behind it.
      const pin = pinFor(companyLog, link.companyId, link.rootKeyHash);
      if (pin === undefined) return fail('tampered');

      const account = newAccount(input.passphrase, input.deviceName);
      const { signing, sharing } = account.publicKeys;
      const keys = { userId: idBytes(account.id), signingKey: signing, sharingKey: sharing };
      const answer = await api.call('POST', `${path}/accept`, apiSession, {
        account: account.setup,
        signingKey: toBase64Url(signing),
        sharingKey: toBase64Url(sharing),
        mac: toBase64Url(invitationMac(link.secret, idBytes(link.invitationId), keys)),
      });
      if (!answer.ok) return answer;
      const vault = this.#newVault(input.vaultName, account);
      return this.#finishSetup(api, account, answer.value.token, email, link.companyId, {
        pin,
        firstVault: vault,
        cache: { ...EMPTY_CACHE, companyLog },
      });
    });
  }

  async #finishSetup(
    api: Api,
    account: ReturnType<typeof newAccount>,
    token: string,
    email: string,
    companyId: CompanyId,
    rest: { pin: Uint8Array } & Pick<SavedDevice, 'firstVault' | 'cache'>,
  ): Promise<Result<RecoveryKit>> {
    const { id, secretKey, setup } = account;
    const { pin, ...others } = rest;
    const { secrets, passphrase, recovery } = setup;
    const begun = await this.#begin(
      {
        ...others,
        server: api.server,
        deviceId: setup.device.deviceId,
        secretKey: toBase64Url(secretKey),
        pin: toBase64Url(pin),
        keys: {
          accountId: id,
          companyId,
          email,
          secrets,
          methods: [passphrase, recovery],
          passkeys: [],
        },
        token,
      },
      account.accountKey,
    );
    // The account exists now, so the kit is shown even if the first sync was refused.
    if (!begun.ok) this.#warn([{ code: begun.reason }]);
    const recoveryKey = encodeRecoveryKey(account.recoveryKey);
    this.#newKit = { recoveryKey, method: recovery, count: 1, change: null };
    return ok({
      server: api.server,
      email,
      setupCode: encodeSetupCode({ server: api.server, accountId: id, secretKey, pin }),
      recoveryKey,
    });
  }

  addDevice(input: Parameters<VaultClient['addDevice']>[0]): Promise<Result> {
    return this.#run(async () => {
      const code = decodeSetupCode(input.setupCode);
      if (code === undefined) return fail('invalid_code');
      const id = idBytes(code.accountId);
      const unlock = unlockWithPassphrase(input.passphrase, code.secretKey, id);
      const entered = await this.#enter(code, 'passphrase', unlock, input.deviceName);
      if (!entered.ok) return entered;
      return this.#begin(entered.value.device, entered.value.accountKey);
    });
  }

  recover(input: Parameters<VaultClient['recover']>[0]): Promise<Result> {
    return this.#run(async () => {
      if (!passphraseAccepted(input.passphrase)) return fail('weak_passphrase');
      const code = decodeSetupCode(input.setupCode);
      const recoveryKey = decodeRecoveryKey(input.recoveryKey);
      if (code === undefined || recoveryKey === undefined) return fail('invalid_code');
      const unlock = unlockWithRecoveryKey(recoveryKey, idBytes(code.accountId));
      const entered = await this.#enter(code, 'recovery', unlock, input.deviceName);
      if (!entered.ok) return entered;
      const { api, device, accountKey } = entered.value;
      const replaced = await this.#replacePassphrase(
        api,
        device,
        accountKey,
        { method: 'recovery', unlock },
        input.passphrase,
      );
      return replaced.ok ? this.#begin({ ...device, keys: replaced.value }, accountKey) : replaced;
    });
  }

  async #enter(code: SetupCode, method: AuthMethod, unlock: UnlockKeys, name: string) {
    const server = await this.#server(code.server);
    if (!server.ok) return server;
    const api = server.value;
    const deviceId = idFrom(newId());
    const signedIn = await this.#signIn(
      api,
      code.accountId,
      { deviceId, name },
      method,
      unlock,
      (keys) => openAccountKey(keys, method, unlock),
    );
    if (!signedIn.ok) return signedIn;
    const { token, keys, accountKey } = signedIn.value;
    api.token = token;
    const device = {
      server: api.server,
      deviceId,
      secretKey: toBase64Url(code.secretKey),
      pin: toBase64Url(code.pin),
      keys,
      token,
      firstVault: null,
      cache: EMPTY_CACHE,
    };
    return ok({ api, device, accountKey });
  }

  async #replacePassphrase(
    api: Api,
    device: Pick<SavedDevice, 'deviceId' | 'secretKey' | 'keys'>,
    accountKey: AccountKey,
    approval: { method: AuthMethod; unlock: UnlockKeys },
    next: string,
  ): Promise<Result<AccountKeys>> {
    const { accountId } = device.keys;
    const proof = await this.#proof(api, accountId, device.deviceId, approval.unlock);
    if (!proof.ok) return proof;
    const secretKey = bytesOf(device.secretKey);
    const passphrase = passphraseMethod(next, secretKey, accountId, accountKey);
    const request = { approvedBy: approval.method, ...proof.value, passphrase };
    const answer = await api.call('PUT', '/account/passphrase', nothing, request);
    if (!answer.ok) return answer;
    const others = device.keys.methods.filter((m) => m.method !== 'passphrase');
    return ok({ ...device.keys, methods: [passphrase, ...others] });
  }

  #approve(device: SavedDevice, passphrase: string): Result<UnlockKeys> {
    const id = idBytes(device.keys.accountId);
    const unlock = unlockWithPassphrase(passphrase, bytesOf(device.secretKey), id);
    return openAccountKey(device.keys, 'passphrase', unlock) === undefined
      ? fail('wrong_credentials')
      : ok(unlock);
  }

  checkPassphrase(passphrase: string): Promise<Result> {
    return this.#runOpen(() => {
      const device = this.#device;
      return Promise.resolve(
        device === null ? fail('locked') : asDone(this.#approve(device, passphrase)),
      );
    });
  }

  addPasskey({ passphrase, prf, ...chosen }: Parameters<VaultClient['addPasskey']>[0]) {
    return this.#runOpen(async (open, api) => {
      const device = this.#device;
      if (device === null) return fail('locked');
      if (prf.length !== 32) return fail('passkey_unsupported');
      const approved = this.#approve(device, passphrase);
      if (!approved.ok) return approved;
      const { accountId } = device.keys;
      const passkey = newPasskey(prf, accountId, open.accountKey, chosen);
      const proof = await this.#proof(api, accountId, device.deviceId, approved.value);
      if (!proof.ok) return proof;
      const answer = await api.call('POST', '/account/passkeys', nothing, {
        approvedBy: 'passphrase',
        ...proof.value,
        passkey,
      });
      if (!answer.ok) return answer;
      const added = { ...passkey, createdAt: this.#options.now() };
      const passkeys = [...device.keys.passkeys, added];
      await this.#save({ keys: { ...device.keys, passkeys } });
      return done;
    });
  }

  removePasskey(id: string): Promise<Result> {
    return this.#runOpen(async (_, api) => {
      const device = this.#device;
      if (device === null) return fail('locked');
      const answer = await api.call('DELETE', `/account/passkeys/${id}`, nothing);
      if (!answer.ok && answer.reason !== 'not_found') return answer;
      const passkeys = device.keys.passkeys.filter((passkey) => passkey.methodId !== id);
      await this.#save({ keys: { ...device.keys, passkeys } });
      return done;
    });
  }

  changePassphrase(current: string, next: string): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      const device = this.#device;
      if (device === null) return fail('locked');
      if (!passphraseAccepted(next)) return fail('weak_passphrase');
      const approved = this.#approve(device, current);
      if (!approved.ok) return approved;
      const approval = { method: 'passphrase', unlock: approved.value } as const;
      const keys = await this.#replacePassphrase(api, device, open.accountKey, approval, next);
      if (!keys.ok) return keys;
      await this.#save({ keys: keys.value });
      return done;
    });
  }

  setupCode(): Promise<Result<string>> {
    return this.#runOpen(() =>
      Promise.resolve(this.#device === null ? fail('locked') : ok(setupCodeOf(this.#device))),
    );
  }

  // ---------------------------------------------------------------- recovery kit

  /** What the server has is compared with what this device knows. Null: no usable answer. */
  async #askForKit(open: Open, api: Api) {
    const answer = await api.call('GET', '/account/recovery', recoveryResponse);
    open.kitAsked = true;
    if (!answer.ok || this.#device === null) return null;
    const kit = open.kits.learn(knownKit(this.#device), answer.value);
    await this.#save({ kit });
    return { kit, offered: answer.value };
  }

  async #syncKit(open: Open, api: Api): Promise<void> {
    const found = await this.#askForKit(open, api);
    if (found === null) return;
    const { kit, offered } = found;
    // Confirmed while there was no connection.
    if (kit.astray || kit.note === null || offered.note !== null) return;
    const { methodId } = kit.method;
    await api.call('PUT', '/account/recovery/note', nothing, { methodId, note: kit.note });
  }

  newRecoveryKit(passphrase: string): Promise<Result<RecoveryKit>> {
    return this.#runOpen(async (open, api) => {
      this.#newKit = null;
      const device = this.#device;
      if (device === null) return fail('locked');
      const approved = this.#approve(device, passphrase);
      if (!approved.ok) return approved;
      const found = await this.#askForKit(open, api);
      if (found === null) return fail('unreachable');
      const { kit, offered } = found;
      const last = Math.max(
        open.kits.open(kit.method, kit.note)?.count ?? 0,
        open.kits.open(offered.recovery, offered.note)?.count ?? 0,
      );
      const secret = newRecoveryKey();
      const recoveryKey = encodeRecoveryKey(secret);
      this.#newKit = {
        recoveryKey,
        method: recoveryMethod(secret, device.keys.accountId, open.accountKey),
        count: last + 1,
        change: { replaces: offered.recovery.methodId, unlock: approved.value },
      };
      const { server, keys } = device;
      return ok({ server, email: keys.email, setupCode: setupCodeOf(device), recoveryKey });
    });
  }

  confirmRecoveryKit(ending: string): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      const [device, shown] = [this.#device, this.#newKit];
      if (device === null || shown === null) return fail('not_found');
      if (ending.trim().toUpperCase() !== shown.recoveryKey.slice(-4)) return fail('invalid_code');
      const { method, change } = shown;
      const note = open.kits.seal(method, shown.count, this.#options.now());
      const mine: SavedKit = { method, note, doubt: null, astray: false, notice: null };
      const finish = async (kit: SavedKit) => {
        this.#newKit = null;
        await this.#save({ kit: { ...kit, notice: null } });
        return done;
      };
      if (change === null) {
        await finish(mine);
        await this.#syncKit(open, api);
        return done;
      }
      const { replaces, unlock } = change;
      const proof = await this.#proof(api, device.keys.accountId, device.deviceId, unlock);
      if (!proof.ok) return proof;
      const before = knownKit(device);
      if (before === null) return fail('not_found');
      // Written down first: should this device stop now, it asks the server at the next start.
      await this.#save({ kit: { ...before, doubt: method.methodId } });
      const request = {
        approvedBy: 'passphrase',
        ...proof.value,
        replaces,
        recovery: method,
        note,
      };
      const answer = await api.call('PUT', '/account/recovery', nothing, request);
      const lost = !answer.ok && ['unreachable', 'invalid_answer'].includes(answer.reason);
      if (!answer.ok && !lost && answer.reason !== 'conflict') {
        await this.#save({ kit: before });
        return answer;
      }
      if (answer.ok) await this.#save({ kit: mine });
      // The word of the server is not enough: it has to show the new key.
      const found = await this.#askForKit(open, api);
      if (found === null) return answer.ok ? finish(mine) : fail('kit_unsure');
      if (sameMethod(found.offered.recovery, method) && !found.kit.astray) return finish(found.kit);
      if (answer.ok) {
        this.#newKit = null;
        return fail('kit_unsure');
      }
      if (lost && found.kit.astray) return fail('kit_unsure');
      await this.#save({ kit: { ...found.kit, doubt: null, notice: before.notice } });
      if (!lost) this.#newKit = null;
      return answer;
    });
  }

  dropRecoveryKit(): Promise<Result> {
    return this.#runOpen(() => {
      this.#newKit = null;
      return Promise.resolve(done);
    });
  }

  dismissKitNotice(): Promise<Result> {
    return this.#runOpen(async () => {
      const kit = this.#device?.kit ?? null;
      if (kit !== null) await this.#save({ kit: { ...kit, notice: null } });
      return done;
    });
  }

  // ---------------------------------------------------------------- sync

  sync(): Promise<Result> {
    return this.#runOpen(async () => {
      const synced = await this.#sync();
      // Refused data is shown as a warning, the rest is up to date.
      return synced;
    });
  }

  /** Fetches, checks and stores what changed, and does what is left to do for this person. */
  async #sync(chores = true): Promise<Result> {
    const [open, api] = [this.#open, this.#api];
    if (open === null || api === null) return fail('locked');
    const answer = await api.call('GET', `/sync?since=${open.replica.cursor}`, syncResponse);
    this.#online = answer.ok || answer.reason !== 'unreachable';
    if (!answer.ok) {
      if (answer.reason === 'session_ended') {
        await this.#save({ token: null });
        await this.#close();
      }
      return answer;
    }
    const { replica, warnings } = applySync(open.replica, answer.value, open.reader);
    open.replica = replica;
    this.#warn(warnings);
    await this.#save();
    if (chores && isActive(replica, open.reader.id)) {
      await this.#createFirstVault(open, api);
      await this.#dropRevoked(open, api);
    }
    if (chores) await this.#syncKit(open, api);
    if (chores) this.#checkDue();
    const [first] = warnings;
    return first === undefined ? done : fail(first.code);
  }

  async #createFirstVault(open: Open, api: Api): Promise<void> {
    const waiting = this.#device?.firstVault ?? null;
    const { company, vaults } = open.replica;
    if (waiting === null || company === null) return;
    if (!vaults.has(waiting.vaultId as VaultId)) {
      const { id, secrets } = open.reader;
      const setup = this.#vaultSetup(waiting, company, id, secrets.signing);
      const answer = await api.call('POST', '/vaults', nothing, setup);
      if (!answer.ok) return;
      await this.#sync(false);
    }
    await this.#save({ firstVault: null });
  }

  /** Managers take people who left the company out of their vaults, with a new vault key. */
  async #dropRevoked(open: Open, api: Api): Promise<void> {
    for (const vaultId of open.replica.vaults.keys())
      for (;;) {
        const { company, vaults } = open.replica;
        const state = vaults.get(vaultId)?.state;
        if (company === null || state?.members.get(open.reader.id) !== 'manager') break;
        const gone = [...state.members.keys()].find((id) => activeUser(company, id) === undefined);
        if (gone === undefined) break;
        const removed = await this.#tryChangeVault(open, api, vaultId, 'remove', gone, null);
        const synced = await this.#sync(false);
        if (!removed.ok || !synced.ok) break;
      }
  }

  dismissWarning(index: number): Promise<void> {
    this.#warnings = this.#warnings.filter((_, i) => i !== index);
    this.#publish();
    return Promise.resolve();
  }

  /** Tries again on the newest state when somebody else was faster. */
  async #writing<T>(attempt: () => Promise<Result<T>>): Promise<Result<T>> {
    for (let i = 0; i < RETRIES; i++) {
      const result = await attempt();
      if (result.ok) {
        await this.#sync();
        return result;
      }
      if (result.reason === 'unreachable') {
        this.#online = false;
        return fail('offline_read_only');
      }
      if (result.reason !== 'conflict') return result;
      const synced = await this.#sync(false);
      if (!synced.ok) return synced;
    }
    return fail('conflict');
  }

  // ---------------------------------------------------------------- entries

  saveEntry(
    vaultId: string,
    existing: { id: string; base: EntryContent } | null,
    content: EntryContent,
  ): Promise<Result<string>> {
    return this.#runOpen((open, api) => {
      const { now } = this.#options;
      const mine = existing === null ? content : applyEdit(existing.base, content, now());
      return this.#writing(() => this.#put(open, api, vaultId, existing, mine));
    });
  }

  deleteEarlierValues(
    vaultId: string,
    entryId: string,
    item: EntryContent['history'][number] | null,
  ): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      const written = await this.#change(open, api, vaultId, entryId, (base) =>
        isEntry(base)
          ? {
              ...base,
              history: item === null ? [] : base.history.filter((old) => !same(old, item)),
            }
          : undefined,
      );
      return this.#finish(written.ok ? done : written);
    });
  }

  /** One attempt. `conflict` means that somebody else was faster. */
  async #put(
    open: Open,
    api: Api,
    vaultId: string,
    existing: { id: string; base: ItemContent } | null,
    mine: ItemContent,
  ): Promise<Result<string>> {
    let entryId: EntryId = existing === null ? idFrom(newId()) : (existing.id as EntryId);
    const vault = open.replica.vaults.get(vaultId as VaultId);
    const { company } = open.replica;
    if (vault === undefined || company === null) return fail('not_found');
    if (!mayWrite(vault.state.members.get(open.reader.id))) return fail('not_allowed');
    let entry = vault.entries.get(entryId);
    if (entry?.understood === false) return fail('not_allowed');
    let next = mine;
    if (entry !== undefined && entry.content === null) {
      // Deleted meanwhile. The change must not get lost, so it becomes a new entry.
      if (!isEntry(mine)) return fail('not_found');
      entryId = idFrom(newId());
      entry = undefined;
    } else if (existing !== null && entry?.content && !same(entry.content, existing.base)) {
      const merged = mergeItems(existing.base, mine, entry.content, this.#options.now());
      if (merged === undefined) return fail('invalid_answer');
      next = merged;
    }
    if (isEntry(next) && next.notes.length > MAX_TEXT) return fail('entry_too_large');
    const checked = anyItem.safeParse(next);
    if (!checked.success) return fail('invalid_answer');

    const version = (entry?.head.version ?? 0) + 1;
    const ref = { vaultId: idBytes(vaultId), entryId: idBytes(entryId), version };
    const vaultKey = vault.keys.get(vault.state.epoch);
    if (vaultKey === undefined) return fail('tampered');
    const key = newEntryKey();
    const box = sealEntry(key, ref, utf8ToBytes(JSON.stringify(checked.data)));
    if (box.length > MAX_CONTENT) return fail('entry_too_large');
    const { epoch } = vault.state;
    const author = { id: open.reader.id, key: open.reader.secrets.signing };
    const signed = signEntryRecord(vault.state, entryId, entry?.head, author, box);
    const api_: ApiEntry = {
      ...signedText(signed),
      entryId,
      version,
      keyEpoch: epoch,
      wrappedKey: toBase64Url(wrapEntryKey(vaultKey, ref, epoch, key)),
      content: toBase64Url(box),
    };
    const answer = await api.call('PUT', `/vaults/${vaultId}/entries/${entryId}`, nothing, {
      baseVersion: version - 1,
      record: signedText(signed),
      keyEpoch: epoch,
      wrappedKey: api_.wrappedKey,
      content: api_.content,
    });
    if (!answer.ok) return answer;
    this.#remember(open, vault, company, api_);
    return ok(entryId as string);
  }

  // ---------------------------------------------------------------- leaked passwords

  setLeakCheck(on: boolean): Promise<Result> {
    return this.#runOpen(async ({ leaks }) => {
      leaks.switch(on);
      await this.#save();
      this.#checkDue();
      return done;
    });
  }
  async checkLeaks(): Promise<Result> {
    const open = this.#open;
    if (open === null) return fail('locked');
    if (!open.leaks.on) return fail('not_allowed');
    // One that runs by itself may leave out what is new enough.
    await this.#checking;
    const checked = await this.#checkLeaks(open, passwordsOf(open));
    if (this.#open !== open) return fail('locked');
    return checked ? done : fail('leak_check_failed');
  }
  /** Quiet: whoever saves an entry or syncs does not wait for it. */
  #checkDue(): void {
    const open = this.#open;
    const { now } = this.#options;
    if (this.#options.leakChecks !== true || open?.leaks.mayTry(now()) !== true) return;
    const due = open.leaks.due(passwordsOf(open), now());
    if (due.length > 0 && this.#checking === null) void this.#checkLeaks(open, due);
  }
  /** Runs beside everything else, because it only reads and can take a while. */
  async #checkLeaks(open: Open, passwords: string[]): Promise<boolean> {
    if (this.#checking !== null) return this.#checking;
    const { fetch, now } = this.#options;
    this.#checking = open.leaks.check(fetch, passwords, now, () => {
      if (this.#open === open) this.#showProgress();
    });
    const checked = await this.#checking.finally(() => {
      this.#checking = null;
    });
    await this.#run(async () => {
      if (this.#open !== open) return done;
      open.leaks.forgetOthers(passwordsOf(open));
      await this.#save();
      // Something may have been saved meanwhile.
      this.#checkDue();
      return done;
    });
    return checked;
  }
  /** Not for every single answer: each time all screens get the whole state. */
  #showProgress(): void {
    const at = this.#options.now();
    if (Math.abs(at - this.#shownAt) < 250) return;
    this.#shownAt = at;
    this.#publish();
  }

  // ---------------------------------------------------------------- import and export

  /** Compares with what the vault holds, so that importing twice changes nothing. */
  #newOnes(open: Open, vaultId: string, file: Uint8Array, passphrase: string) {
    const vault = open.replica.vaults.get(vaultId as VaultId);
    if (vault === undefined) return fail('not_found');
    if (!mayWrite(vault.state.members.get(open.reader.id))) return fail('not_allowed');
    let found: ImportResult | undefined;
    if (isExport(file)) {
      const content = passphrase === '' ? undefined : openExport(passphrase, file);
      if (content === undefined) return fail('file_locked');
      found = readExport(content);
    } else found = readImport(file, this.#options.now());
    if (found === undefined) return fail('unknown_file');
    const known = new Set(
      [...vault.entries.values()].flatMap(({ content }) =>
        isEntry(content) ? [mark(content)] : [],
      ),
    );
    const fresh = found.entries.filter(({ content }) => {
      const own = mark(content);
      return !known.has(own) && known.add(own);
    });
    const { entries, skipped } = found;
    const present = entries.length - fresh.length;
    const there = new Set(groupsOf(open, vaultId).map(({ path }) => JSON.stringify(path)));
    // Every step of the way, the outer groups first.
    const wanted = [...found.groups, ...fresh.map(({ path }) => path)].flatMap((path) =>
      path.map((_, i) => path.slice(0, i + 1)),
    );
    const paths = [...new Set(wanted.map((path) => JSON.stringify(path)))]
      .filter((path) => !there.has(path))
      .map((path) => JSON.parse(path) as string[]);
    const report: ImportReport = { entries: fresh.length, groups: paths.length, skipped, present };
    return ok({ fresh, paths, report });
  }

  previewImport(vaultId: string, file: Uint8Array, passphrase: string) {
    return this.#runOpen<ImportReport>((open) => {
      const read = this.#newOnes(open, vaultId, file, passphrase);
      return Promise.resolve(read.ok ? ok(read.value.report) : read);
    });
  }

  importFile(vaultId: string, file: Uint8Array, passphrase: string) {
    return this.#runOpen<ImportReport>(async (open, api) => {
      const read = this.#newOnes(open, vaultId, file, passphrase);
      if (!read.ok) return read;
      const ids = new Map(
        groupsOf(open, vaultId).map(({ id, path }) => [JSON.stringify(path), id]),
      );
      const idOf = (path: readonly string[]) => ids.get(JSON.stringify(path)) ?? null;
      for (const path of read.value.paths) {
        const group = newGroup(path.at(-1) ?? '', idOf(path.slice(0, -1)));
        const saved = await this.#putSoon(open, api, vaultId, null, group);
        if (!saved.ok) return this.#finish(saved);
        ids.set(JSON.stringify(path), saved.value);
      }
      for (const { content, path } of read.value.fresh) {
        const sorted = { ...content, groupId: idOf(path) };
        const saved = await this.#putSoon(open, api, vaultId, null, sorted);
        if (!saved.ok) return this.#finish(saved);
      }
      return this.#finish(ok(read.value.report));
    });
  }

  exportFile(passphrase: string): Promise<Result<Uint8Array>> {
    return this.#runOpen((open) => {
      if (!passphraseAccepted(passphrase)) return Promise.resolve(fail('weak_passphrase'));
      const content: ExportContent = {
        schema: EXPORT_SCHEMA,
        createdAt: this.#options.now(),
        vaults: [...open.replica.vaults].map(([id, { name, entries }]) => ({
          name,
          groups: groupsOf(open, id).map((group) => ({
            id: group.id,
            name: group.name,
            parentId: group.parentId,
          })),
          entries: [...entries.values()].flatMap((e) =>
            isEntry(e.content) && e.understood ? [e.content] : [],
          ),
        })),
      };
      return Promise.resolve(ok(sealExport(passphrase, utf8ToBytes(JSON.stringify(content)))));
    });
  }

  /** Own writes count as seen at once, so that the server cannot drop them quietly. */
  #remember(open: Open, vault: VaultCopy, company: CompanyState, api: ApiEntry): void {
    const entryId = api.entryId as EntryId;
    const entry = readEntry(vault, company, api, vault.entries.get(entryId)?.head);
    if (typeof entry === 'string') return;
    const entries = new Map(vault.entries).set(entryId, entry);
    const vaults = new Map(open.replica.vaults).set(vault.state.vaultId, { ...vault, entries });
    open.replica = { ...open.replica, vaults };
  }

  deleteEntry(vaultId: string, entryId: string): Promise<Result> {
    return this.deleteEntries(vaultId, [entryId]);
  }
  deleteEntries(vaultId: string, entryIds: string[]): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      let result: Result = done;
      for (const id of entryIds) {
        // Changed meanwhile: the person should look at the new version before it goes.
        result = await this.#tombstone(open, api, vaultId, id);
        if (!result.ok) break;
      }
      return this.#finish(result);
    });
  }

  /** Leaves a signed marker instead of the entry or group. */
  async #tombstone(open: Open, api: Api, vaultId: string, id: string): Promise<Result> {
    const entryId = id as EntryId;
    const vault = open.replica.vaults.get(vaultId as VaultId);
    const entry = vault?.entries.get(entryId);
    const { company } = open.replica;
    if (vault === undefined || company === null || !entry?.content) return fail('not_found');
    if (!mayWrite(vault.state.members.get(open.reader.id))) return fail('not_allowed');
    const author = { id: open.reader.id, key: open.reader.secrets.signing };
    const signed = signEntryRecord(vault.state, entryId, entry.head, author, null);
    const path = `/vaults/${vaultId}/entries/${entryId}/tombstone`;
    const answer = await api.call('POST', path, nothing, {
      baseVersion: entry.head.version,
      record: signedText(signed),
    });
    if (!answer.ok) return answer;
    this.#remember(open, vault, company, {
      ...signedText(signed),
      entryId,
      version: entry.head.version + 1,
      keyEpoch: vault.state.epoch,
      wrappedKey: null,
      content: null,
    });
    return done;
  }

  // ---------------------------------------------------------------- groups and favourites

  /** Fetches once after several writes, whether they went well or not. */
  async #finish<T>(result: Result<T>): Promise<Result<T>> {
    await this.#sync();
    return !result.ok && result.reason === 'unreachable' ? fail('offline_read_only') : result;
  }

  /** One write of several. Somebody else being faster is no reason to stop. */
  async #putSoon(
    open: Open,
    api: Api,
    vaultId: string,
    existing: { id: string; base: ItemContent } | null,
    mine: ItemContent,
  ): Promise<Result<string>> {
    for (let i = 0; ; i++) {
      const result = await this.#put(open, api, vaultId, existing, mine);
      if (result.ok || result.reason !== 'conflict' || i === RETRIES) return result;
      const synced = await this.#sync(false);
      if (!synced.ok) return synced;
    }
  }

  /** Changes something that exists, starting from what this device knows about it. */
  #change(
    open: Open,
    api: Api,
    vaultId: string,
    id: string,
    change: (base: ItemContent) => ItemContent | undefined,
  ): Promise<Result<string>> {
    const base = open.replica.vaults.get(vaultId as VaultId)?.entries.get(id as EntryId)?.content;
    if (!base) return Promise.resolve(fail('not_found'));
    const next = change(base);
    if (next === undefined) return Promise.resolve(fail('not_found'));
    if (same(base, next)) return Promise.resolve(ok(id));
    return this.#putSoon(open, api, vaultId, { id, base }, next);
  }

  async #moveAll(
    open: Open,
    api: Api,
    vaultId: string,
    entryIds: readonly string[],
    groupId: string | null,
  ): Promise<Result> {
    for (const id of entryIds) {
      const to = (base: ItemContent) => (isEntry(base) ? { ...base, groupId } : undefined);
      const moved = await this.#change(open, api, vaultId, id, to);
      if (!moved.ok) return moved;
    }
    return done;
  }

  #groupExists(open: Open, vaultId: string, groupId: string | null): boolean {
    const vault = open.replica.vaults.get(vaultId as VaultId);
    if (vault === undefined) return false;
    return groupId === null || vault.entries.get(groupId as EntryId)?.content?.type === 'group';
  }

  moveEntries(vaultId: string, entryIds: string[], groupId: string | null): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      if (!this.#groupExists(open, vaultId, groupId)) return fail('not_found');
      return this.#finish(await this.#moveAll(open, api, vaultId, entryIds, groupId));
    });
  }

  moveToVault(
    vaultId: string,
    entryIds: string[],
    target: { vaultId: string; groupId: string | null },
  ): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      const from = open.replica.vaults.get(vaultId as VaultId);
      if (from === undefined || vaultId === target.vaultId) return fail('not_found');
      if (!this.#groupExists(open, target.vaultId, target.groupId)) return fail('not_found');
      if (!mayWrite(from.state.members.get(open.reader.id))) return fail('not_allowed');
      const marked = favouritesOf(open);
      const renamed = new Map<string, string>();
      let result: Result = done;
      for (const id of entryIds) {
        const old = open.replica.vaults.get(from.state.vaultId)?.entries.get(id as EntryId);
        if (!old || !isEntry(old.content) || !old.understood) {
          result = fail(old?.content ? 'not_allowed' : 'not_found');
          break;
        }
        // The copy comes first, so that a failure in between never loses the entry.
        const content = { ...old.content, groupId: target.groupId };
        const copy = await this.#putSoon(open, api, target.vaultId, null, content);
        if (!copy.ok) {
          result = copy;
          break;
        }
        result = await this.#tombstone(open, api, vaultId, id);
        if (!result.ok) {
          // Somebody changed the original meanwhile. It stays, and the older copy goes again.
          await this.#tombstone(open, api, target.vaultId, copy.value);
          break;
        }
        if (marked.has(id)) renamed.set(id, copy.value);
      }
      // A lost mark is no reason to say that the move failed.
      if (renamed.size > 0)
        await this.#mark(open, api, (ids) => ids.map((id) => renamed.get(id) ?? id));
      return this.#finish(result);
    });
  }

  setFavourite(entryIds: string[], favourite: boolean): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      const marked = await this.#mark(open, api, (ids) => {
        const others = ids.filter((id) => !entryIds.includes(id));
        return favourite ? [...others, ...entryIds] : others;
      });
      return this.#finish(marked);
    });
  }

  /** Favourites are nobody else's business, so they are kept in a vault without other members. */
  async #mark(open: Open, api: Api, change: (ids: string[]) => string[]): Promise<Result> {
    const own = open.reader.id;
    const lists = favouriteLists(open);
    for (const { vaultId, id } of lists) {
      const written = await this.#change(open, api, vaultId, id, (base) =>
        base.type === 'favourites' ? { ...base, entryIds: change(base.entryIds) } : undefined,
      );
      if (!written.ok) return written;
    }
    if (lists.length > 0) return done;
    const [vault] = [...open.replica.vaults.values()]
      .filter(({ state }) => state.members.size === 1 && mayWrite(state.members.get(own)))
      .sort((a, b) => (a.state.vaultId < b.state.vaultId ? -1 : 1));
    if (vault === undefined) return fail('no_private_vault');
    const content = { schema: CONTENT_SCHEMA, type: 'favourites', ownerId: own } as const;
    return asDone(
      await this.#putSoon(open, api, vault.state.vaultId, null, {
        ...content,
        entryIds: change([]),
      }),
    );
  }

  createGroup(vaultId: string, name: string, parentId: string | null): Promise<Result<string>> {
    return this.#runOpen(async (open, api) => {
      if (!mayPlaceGroup(groupsOf(open, vaultId), null, parentId)) return fail('group_place');
      return this.#finish(await this.#putSoon(open, api, vaultId, null, newGroup(name, parentId)));
    });
  }

  changeGroup(
    vaultId: string,
    groupId: string,
    change: { name?: string; parentId?: string | null },
  ): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      const { name, parentId } = change;
      if (parentId !== undefined && !mayPlaceGroup(groupsOf(open, vaultId), groupId, parentId))
        return fail('group_place');
      const written = await this.#change(open, api, vaultId, groupId, (base) =>
        base.type !== 'group'
          ? undefined
          : {
              ...base,
              name: name?.trim() ?? base.name,
              parentId: parentId === undefined ? base.parentId : parentId,
            },
      );
      return this.#finish(asDone(written));
    });
  }

  deleteGroup(vaultId: string, groupId: string, withContent: boolean): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      const nodes = groupsOf(open, vaultId);
      const node = nodes.find((n) => n.id === groupId);
      const vault = open.replica.vaults.get(vaultId as VaultId);
      if (node === undefined || vault === undefined) return fail('not_found');
      const inside = (groups: ReadonlySet<string | null>) =>
        [...vault.entries].flatMap(([id, { content }]) =>
          isEntry(content) && groups.has(content.groupId) ? [id as string] : [],
        );
      const remove = async (ids: readonly string[]): Promise<Result> => {
        for (const id of ids) {
          const removed = await this.#tombstone(open, api, vaultId, id);
          if (!removed.ok) return removed;
        }
        return done;
      };
      if (withContent) {
        const below = groupsBelow(nodes, groupId);
        // From the inside out, so that stopping halfway leaves a whole tree.
        const groups = nodes.filter((n) => below.has(n.id)).map((n) => n.id);
        return this.#finish(await remove([...inside(below), ...groups.reverse()]));
      }
      const { parentId } = node;
      const up = await this.#moveAll(open, api, vaultId, inside(new Set([groupId])), parentId);
      if (!up.ok) return this.#finish(up);
      for (const child of nodes.filter((n) => n.parentId === groupId)) {
        const moved = await this.#change(open, api, vaultId, child.id, (base) =>
          base.type === 'group' ? { ...base, parentId } : undefined,
        );
        if (!moved.ok) return this.#finish(asDone(moved));
      }
      return this.#finish(await remove([groupId]));
    });
  }

  // ---------------------------------------------------------------- vaults

  #newVault(name: string, owner: { id: UserId; publicKeys: { sharing: Uint8Array } }) {
    const id = newId();
    const key = newVaultKey();
    const ref = { vaultId: id, epoch: 1, recipientId: idBytes(owner.id) };
    return {
      vaultId: idFrom<VaultId>(id),
      wrapped: toBase64Url(wrapVaultKey(owner.publicKeys.sharing, ref, key)),
      info: toBase64Url(sealVaultInfo(key, id, 1, vaultInfo(name))),
    };
  }
  #vaultSetup(
    vault: { vaultId: string; wrapped: string; info: string },
    company: CompanyState,
    id: UserId,
    key: Reader['secrets']['signing'],
  ) {
    const signed = signVaultRecord(
      null,
      vault.vaultId as VaultId,
      company,
      { id, key, time: this.#options.now() },
      { action: 'create', subjectId: id, role: 'manager', epoch: 1 },
      new Map([[id, bytesOf(vault.wrapped)]]),
      null,
    );
    const { vaultId, info } = vault;
    return { vaultId, record: vaultRecordText(signed), info: { epoch: 1, box: info } };
  }

  createVault(name: string): Promise<Result<string>> {
    return this.#runOpen((open, api) => {
      const vault = this.#newVault(name, open.reader);
      return this.#writing(async () => {
        const { company } = open.replica;
        if (company === null || !isActive(open.replica, open.reader.id))
          return fail('waiting_for_owner');
        const { id, secrets } = open.reader;
        const setup = this.#vaultSetup(vault, company, id, secrets.signing);
        const answer = await api.call('POST', '/vaults', nothing, setup);
        return answer.ok ? ok(vault.vaultId as string) : answer;
      });
    });
  }

  renameVault(vaultId: string, name: string): Promise<Result> {
    return this.#runOpen((open, api) =>
      this.#writing(async () => {
        const vault = open.replica.vaults.get(vaultId as VaultId);
        const key = vault?.keys.get(vault.state.epoch);
        if (vault === undefined || key === undefined) return fail('not_found');
        const { epoch } = vault.state;
        const box = toBase64Url(sealVaultInfo(key, idBytes(vaultId), epoch, vaultInfo(name)));
        return asDone(await api.call('PUT', `/vaults/${vaultId}/info`, nothing, { epoch, box }));
      }),
    );
  }

  setMember(vaultId: string, userId: string, role: VaultRole): Promise<Result> {
    return this.#changeVault(vaultId, userId, role);
  }
  removeMember(vaultId: string, userId: string): Promise<Result> {
    return this.#changeVault(vaultId, userId, null);
  }
  #changeVault(vaultId: string, userId: string, role: VaultRole | null): Promise<Result> {
    return this.#runOpen((open, api) =>
      this.#writing(() => {
        const vault = open.replica.vaults.get(vaultId as VaultId);
        const before = vault?.state.members.get(userId as UserId);
        if (before === (role ?? undefined)) return Promise.resolve(done);
        const action = role === null ? 'remove' : before === undefined ? 'add' : 'role';
        return this.#tryChangeVault(open, api, vaultId as VaultId, action, userId as UserId, role);
      }),
    );
  }

  async #tryChangeVault(
    open: Open,
    api: Api,
    vaultId: VaultId,
    action: Exclude<VaultAction, 'create'>,
    subjectId: UserId,
    role: VaultRole | null,
  ): Promise<Result> {
    const vault = open.replica.vaults.get(vaultId);
    const { company } = open.replica;
    if (vault === undefined || company === null) return fail('not_found');
    const { state } = vault;
    const { id, secrets } = open.reader;
    if (state.members.get(id) !== 'manager') return fail('not_allowed');
    const plan = planVaultChange(state, action, subjectId, role);
    if (plan === undefined) return fail('last_manager');
    const { epoch } = plan;
    const newKey = epoch !== state.epoch;
    const key: VaultKey | undefined = newKey ? newVaultKey() : vault.keys.get(epoch);
    if (key === undefined) return fail('tampered');

    const wraps = new Map<UserId, Uint8Array>();
    for (const recipient of plan.recipients) {
      // Public keys come only from the verified company log.
      const user = company.users.get(recipient);
      if (user === undefined) return fail('log_invalid');
      const ref = { vaultId: idBytes(vaultId), epoch, recipientId: idBytes(recipient) };
      wraps.set(recipient, wrapVaultKey(user.sharingKey, ref, key));
    }
    const entryKeys: { entryId: string; wrappedKey: string }[] = [];
    if (newKey)
      for (const [entryId, entry] of vault.entries) {
        if (entry.head.deleted) continue;
        const entryKey = entryKeyOf(vault, entry.api);
        if (entryKey === undefined) return fail('tampered');
        const { version } = entry.head;
        const ref = { vaultId: idBytes(vaultId), entryId: idBytes(entryId), version };
        const wrappedKey = toBase64Url(wrapEntryKey(key, ref, epoch, entryKey));
        entryKeys.push({ entryId, wrappedKey });
      }
    const snapshot = newKey
      ? new Map([...vault.entries].map(([entryId, entry]) => [entryId, entry.head]))
      : null;
    const signed = signVaultRecord(
      state,
      vaultId,
      company,
      { id, key: secrets.signing, time: this.#options.now() },
      { action, subjectId, role, epoch },
      wraps,
      snapshot,
    );
    if (applyVaultRecord(state, signed, vaultId, company) === undefined) return fail('not_allowed');
    const info = sealVaultInfo(key, idBytes(vaultId), epoch, vaultInfo(vault.name));
    const answer = await api.call('POST', `/vaults/${vaultId}/members`, nothing, {
      record: vaultRecordText(signed),
      rekey: newKey ? { entryKeys, info: toBase64Url(info) } : null,
    });
    return asDone(answer);
  }

  // ---------------------------------------------------------------- company

  /** Only owners get this far. The key is compared with the verified company log. */
  #rootKey(open: Open): RootSeed | undefined {
    const { rootWrap, company } = open.replica;
    if (rootWrap === null || company === null) return undefined;
    const { id, secrets } = open.reader;
    const ref = { companyId: idBytes(company.companyId), ownerId: idBytes(id) };
    const root = unwrapRootKey(secrets.sharing, ref, bytesOf(rootWrap));
    return root && equalBytes(signingPublicKey(root), company.rootKey) ? root : undefined;
  }

  async #appendCompany(
    open: Open,
    api: Api,
    change: Parameters<typeof nextCompanyRecord>[1],
    extra: { invitationId?: string; wrapFor?: UserId[]; wrapKey?: RootSeed } = {},
  ): Promise<Result> {
    const { company } = open.replica;
    const root = this.#rootKey(open);
    if (company === null || root === undefined) return fail('not_allowed');
    const signed = signCompanyRecord(nextCompanyRecord(company, change), root);
    if (applyCompanyRecord(company, signed, company.companyId) === undefined)
      return fail('last_owner');
    const rootWraps = (extra.wrapFor ?? []).flatMap((ownerId) => {
      const user = company.users.get(ownerId);
      if (user === undefined) return [];
      const ref = { companyId: idBytes(company.companyId), ownerId: idBytes(ownerId) };
      const wrapped = wrapRootKey(user.sharingKey, ref, extra.wrapKey ?? root);
      return [{ recipientId: ownerId, wrapped: toBase64Url(wrapped) }];
    });
    const { invitationId = null } = extra;
    const request = { record: signedText(signed), invitationId, rootWraps };
    return asDone(await api.call('POST', '/company/log', nothing, request));
  }

  invite(email: string): Promise<Result<string>> {
    return this.#runOpen(async (open, api) => {
      const { company } = open.replica;
      const root = this.#rootKey(open);
      if (company === null || root === undefined) return fail('not_allowed');
      const id = newId();
      const invited = email.trim().toLowerCase();
      const request = { invitationId: idFrom(id), email: invited };
      const answer = await api.call('POST', '/invitations', nothing, request);
      if (!answer.ok) return answer;
      const link = encodeInvitation({
        server: api.server,
        invitationId: idFrom(id),
        secret: invitationSecret(root, id, invited),
        companyId: company.companyId,
        rootKeyHash: hash(company.rootKey),
      });
      return ok(link);
    });
  }

  invitations() {
    return this.#runOpen(async (_, api) => {
      const answer = await api.call('GET', '/invitations', invitationsResponse);
      if (!answer.ok) return answer;
      return ok(
        answer.value.invitations.map(({ invitationId, answer: given, ...rest }) => ({
          id: invitationId,
          answered: given !== null,
          ...rest,
        })),
      );
    });
  }

  confirmInvitation(id: string): Promise<Result> {
    return this.#runOpen(async (open, api) => {
      const root = this.#rootKey(open);
      if (root === undefined) return fail('not_allowed');
      const list = await api.call('GET', '/invitations', invitationsResponse);
      if (!list.ok) return list;
      const invitation = list.value.invitations.find((i) => i.invitationId === id);
      if (!invitation?.answer) return fail('not_found');
      const { email, answer } = invitation;
      const signingKey = bytesOf(answer.signingKey);
      const sharingKey = bytesOf(answer.sharingKey);
      const secret = invitationSecret(root, idBytes(id), email);
      const keys = { userId: idBytes(answer.userId), signingKey, sharingKey };
      if (!checkInvitationMac(secret, idBytes(id), keys, bytesOf(answer.mac)))
        return fail('tampered');
      const userId = answer.userId as UserId;
      return this.#writing(() => {
        const time = this.#options.now();
        const change = { userId, signingKey, sharingKey, email, time, role: 'member' } as const;
        return this.#appendCompany(open, api, { action: 'add', ...change }, { invitationId: id });
      });
    });
  }

  renameCompany(typed: string): Promise<Result> {
    return this.#runOpen((open, api) => {
      const name = cleanCompanyName(typed);
      if (name === '') return Promise.resolve(fail('not_allowed'));
      return this.#writing(() => {
        const change = { action: 'name', email: name, time: this.#options.now() } as const;
        return open.replica.company?.name === name
          ? Promise.resolve(done)
          : this.#appendCompany(open, api, change);
      });
    });
  }

  setUserRole(userId: string, role: UserRole): Promise<Result> {
    const id = userId as UserId;
    return this.#runOpen(async (open, api) => {
      if (role === 'member') {
        const rotated = await this.#replaceRootKey(open, api, id);
        if (!rotated.ok) return rotated;
      }
      return this.#writing(() => {
        const change = { action: 'role', userId: id, role, time: this.#options.now() } as const;
        return this.#appendCompany(open, api, change, role === 'owner' ? { wrapFor: [id] } : {});
      });
    });
  }

  revokeUser(userId: string): Promise<Result> {
    const id = userId as UserId;
    return this.#runOpen(async (open, api) => {
      const { company, vaults } = open.replica;
      if (company === null || id === open.reader.id) return fail('not_allowed');
      for (const { state } of vaults.values()) {
        const managers = [...state.members].filter(([, role]) => role === 'manager');
        if (managers.length === 1 && managers[0]?.[0] === id) return fail('last_manager');
      }
      if (activeUser(company, id)?.role === 'owner') {
        const rotated = await this.#replaceRootKey(open, api, id);
        if (!rotated.ok) return rotated;
      }
      return this.#writing(() => {
        const change = { action: 'revoke', userId: id, time: this.#options.now() } as const;
        return this.#appendCompany(open, api, change);
      });
    });
  }

  /** An owner who leaves knew the root key. Everyone else gets a new one first. */
  #replaceRootKey(open: Open, api: Api, leaving: UserId): Promise<Result> {
    return this.#writing(() => {
      const { company } = open.replica;
      if (company === null) return Promise.resolve(fail('log_invalid'));
      const owners = [...company.users.values()].filter(
        (user) => user.role === 'owner' && user.revokedAt === null && user.id !== leaving,
      );
      if (owners.length === 0) return Promise.resolve(fail('last_owner'));
      const next = newRootSeed();
      return this.#appendCompany(
        open,
        api,
        { action: 'rootKey', newRootKey: signingPublicKey(next), time: this.#options.now() },
        { wrapFor: owners.map((owner) => owner.id), wrapKey: next },
      );
    });
  }

  // ---------------------------------------------------------------- lists

  devices() {
    return this.#runOpen(async (_, api) => {
      const answer = await api.call('GET', '/devices', devicesResponse);
      if (!answer.ok) return answer;
      return ok(answer.value.devices.map(({ deviceId, ...rest }) => ({ id: deviceId, ...rest })));
    });
  }
  signOutDevice(id: string): Promise<Result> {
    return this.#runOpen(async (_, api) => {
      const answer = await api.call('DELETE', `/devices/${encodeURIComponent(id)}`, nothing);
      if (id === this.#device?.deviceId) await this.#sync();
      return asDone(answer);
    });
  }
  activity() {
    return this.#runOpen(async (open, api) => {
      const answer = await api.call('GET', '/activity', activityResponse);
      if (!answer.ok) return answer;
      // The server takes groups and favourites for entries. Only this device knows better.
      const named = answer.value.activity.map((row) => {
        const vault = open.replica.vaults.get(row.vaultId as VaultId);
        const type = vault?.entries.get(row.subjectId as EntryId)?.content?.type;
        return type === 'group' || type === 'favourites'
          ? { ...row, action: row.action.replace(/^entry_/, `${type}_`) }
          : row;
      });
      return ok(named);
    });
  }
}

const anyItem = z.union([entryContent, groupContent, favouritesContent]);
const newGroup = (name: string, parentId: string | null): GroupContent => ({
  schema: CONTENT_SCHEMA,
  type: 'group',
  name: name.trim(),
  parentId,
  history: [],
});

function groupsOf(open: Open, vaultId: string): GroupView[] {
  const vault = open.replica.vaults.get(vaultId as VaultId);
  const groups = [...(vault?.entries ?? [])].flatMap(([id, { content }]) =>
    content?.type === 'group' ? [{ ...content, id: id as string }] : [],
  );
  const earlier = new Map(
    groups.map(({ id, history }) => [
      id,
      history.filter((item) => item.fieldId === 'name').map((item) => item.value),
    ]),
  );
  return arrangeGroups(groups).map((node) => ({
    ...node,
    vaultId,
    earlierNames: earlier.get(node.id) ?? [],
  }));
}

/** Normally one list. Two devices can each have made one while they did not know each other. */
function favouriteLists({ replica, reader }: Open) {
  return [...replica.vaults].flatMap(([vaultId, { entries, state }]) =>
    mayWrite(state.members.get(reader.id))
      ? [...entries].flatMap(([id, { content }]) =>
          content?.type === 'favourites' && content.ownerId === reader.id
            ? [{ vaultId, id, entryIds: content.entryIds }]
            : [],
        )
      : [],
  );
}
const favouritesOf = (open: Open): Set<string> =>
  new Set(favouriteLists(open).flatMap((list) => list.entryIds));

/** The password of a login, and nothing else: no card numbers, codes or notes. */
const passwordOf = (content: EntryContent): string =>
  content.type === 'login' ? fieldValue(content, 'password') : '';
/** Each different one once. */
const passwordsOf = ({ replica }: Open): string[] => {
  const all = [...replica.vaults.values()].flatMap(({ entries }) =>
    [...entries.values()].map(({ content }) => (isEntry(content) ? passwordOf(content) : '')),
  );
  return [...new Set(all.filter((password) => password !== ''))];
};

/** Two entries with the same mark are the same login, card or note. */
const mark = (content: EntryContent): string =>
  JSON.stringify([
    content.type,
    content.title,
    fieldValue(content, 'username'),
    content.fields.filter((f) => f.kind !== 'text' && f.value !== '').map((f) => f.value),
    content.urls.filter(Boolean),
    content.notes,
  ]);

const asDone = (result: Result<unknown>): Result => (result.ok ? done : result);

function pinFor(
  log: Parameters<typeof extendCompany>[1],
  companyId: CompanyId,
  rootKeyHash: Uint8Array,
): Uint8Array | undefined {
  let company: CompanyState | null = null;
  let pin: Uint8Array | undefined;
  let found = false;
  for (const record of log) {
    let next: ReturnType<typeof extendCompany> | FailReason;
    try {
      next = extendCompany(company, [record], companyId, null);
    } catch {
      return undefined;
    }
    if (typeof next === 'string' || next.company === null) return undefined;
    company = next.company;
    pin ??= companyPin(company.rootKey);
    found ||= equalBytes(hash(company.rootKey), rootKeyHash);
  }
  return found ? pin : undefined;
}

function views(
  open: Open,
): Pick<ClientState, 'vaults' | 'entries' | 'groups' | 'people' | 'leakCheck'> {
  const { replica, reader, leaks } = open;
  const vaults = [...replica.vaults].map(([id, { name, state }]) => ({
    id,
    name,
    role: state.members.get(reader.id) ?? 'reader',
    members: [...state.members].map(([userId, role]) => ({ userId, role })),
  }));
  const groups = vaults.flatMap(({ id }) => groupsOf(open, id));
  const known = new Map(groups.map((group) => [group.id, group.vaultId]));
  const marked = favouritesOf(open);
  const entries = [...replica.vaults].flatMap(([vaultId, { entries: all, state }]) => {
    const writable = mayWrite(state.members.get(reader.id));
    return [...all].flatMap(([id, { content, head, understood }]) =>
      isEntry(content)
        ? [
            {
              id,
              vaultId,
              version: head.version,
              content,
              editable: writable && understood,
              favourite: marked.has(id),
              groupId:
                content.groupId !== null && known.get(content.groupId) === vaultId
                  ? content.groupId
                  : null,
              leaks: leaks.on && passwordOf(content) ? leaks.countOf(passwordOf(content)) : null,
            },
          ]
        : [],
    );
  });
  const people = [...(replica.company?.users.values() ?? [])].map((user) => ({
    id: user.id,
    email: user.email,
    role: user.role,
    revoked: user.revokedAt !== null,
    safetyCode: safetyCode(user),
  }));
  const passwords = leaks.on ? passwordsOf(open) : [];
  const leakCheck = {
    on: leaks.on,
    since: leaks.oldest(passwords),
    open: leaks.open(passwords),
    progress: leaks.progress && { ...leaks.progress },
  };
  return { vaults, entries, groups, people, leakCheck };
}
