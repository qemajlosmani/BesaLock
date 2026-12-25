import type { EntryContent, GroupNode } from '@besalock/core';

export type VaultRole = 'reader' | 'editor' | 'manager';
export type UserRole = 'member' | 'owner';

export interface VaultView {
  id: string;
  name: string;
  /** What the signed-in user may do. */
  role: VaultRole;
  members: { userId: string; role: VaultRole }[];
}

export interface EntryView {
  id: string;
  vaultId: string;
  version: number;
  content: EntryContent;
  /** False for readers, and for content written by a newer client. */
  editable: boolean;
  /** Marked by the signed-in person. Nobody else sees it. */
  favourite: boolean;
  /** Null also when the group in the content does not exist any more. */
  groupId: string | null;
  /** How often the password was found in leaks. Null: not checked, which does not mean fine. */
  leaks: number | null;
}

/** Asking Have I Been Pwned about passwords. A choice for this device. */
export interface LeakCheckView {
  on: boolean;
  /** Every result is at least as new as this. Null before the first one. */
  since: number | null;
  /** Different passwords that could not be checked yet. */
  open: number;
  progress: { done: number; total: number } | null;
}

/** Parents come before their children, and groups with the same parent are sorted by name. */
export interface GroupView extends GroupNode {
  vaultId: string;
  /** Names that lost when two devices renamed the group at the same time. */
  earlierNames: string[];
}

export interface PersonView {
  id: string;
  email: string;
  role: UserRole;
  revoked: boolean;
  /** Short code both people can compare. It stands for the person's public keys. */
  safetyCode: string;
}

export interface InvitationView {
  id: string;
  email: string;
  /** The person has sent their keys and waits for an owner's client to check them. */
  answered: boolean;
  createdAt: number;
  expiresAt: number;
}

export interface DeviceView {
  id: string;
  name: string;
  createdAt: number;
  lastSeenAt: number;
  current: boolean;
}

export interface PasskeyView {
  id: string;
  name: string;
  createdAt: number;
  /** Base64url. Tells the browser which passkey to ask for. */
  credentialId: string;
}

/** What the browser needs to make or use a passkey. Computed by the client, not by the server. */
export interface PasskeyRequest {
  accountId: Uint8Array;
  prfInput: Uint8Array;
}

export interface ActivityView {
  id: number;
  at: number;
  actorId: string | null;
  action: string;
  vaultId: string | null;
  subjectId: string | null;
}

/** Something the client refused. Shown to the user until they dismiss it. */
export interface WarningView {
  code: FailReason;
  vaultId?: string;
  entryId?: string;
}

export type FailReason =
  // Expected failures
  | 'unreachable'
  | 'invalid_answer'
  | 'client_too_old'
  | 'server_too_old'
  | 'wrong_credentials'
  | 'weak_passphrase'
  | 'too_many_attempts'
  | 'session_ended'
  | 'not_allowed'
  | 'not_found'
  | 'conflict'
  | 'invalid_code'
  | 'invalid_setup_code'
  | 'email_taken'
  | 'waiting_for_owner'
  | 'last_manager'
  | 'last_owner'
  | 'locked'
  | 'offline_read_only'
  | 'group_place'
  | 'entry_too_large'
  | 'no_private_vault'
  | 'no_login_form'
  | 'passkey_unsupported'
  | 'passkey_cancelled'
  | 'passkey_exists'
  | 'passkey_unknown'
  | 'unknown_file'
  | 'file_locked'
  | 'leak_check_failed'
  // Nobody knows whether the new recovery kit counts. Both have to be kept.
  | 'kit_unsure'
  // The server's answer failed a security check. Nothing was changed.
  | 'tampered'
  | 'rolled_back'
  | 'entry_missing'
  | 'log_invalid';

export type Result<T = void> = { ok: true; value: T } | { ok: false; reason: FailReason };

export const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
export const fail = (reason: FailReason): { ok: false; reason: FailReason } => ({
  ok: false,
  reason,
});

export interface ClientState {
  /** `new`: this device knows no account yet. `waiting`: joined, an owner has to confirm. */
  status: 'new' | 'locked' | 'waiting' | 'unlocked';
  online: boolean;
  account: {
    id: string;
    email: string;
    role: UserRole;
    server: string;
    /** Name of the company, signed by an owner. Empty if it has none yet. */
    company: string;
  } | null;
  vaults: VaultView[];
  entries: EntryView[];
  groups: GroupView[];
  people: PersonView[];
  warnings: WarningView[];
  /** Known while locked too, so that the screen can offer them. */
  passkeys: PasskeyView[];
  leakCheck: LeakCheckView;
  kit: KitView;
}

export interface ImportReport {
  /** Entries that are new: found by the preview, or saved by the import. */
  entries: number;
  /** Groups that are new. */
  groups: number;
  /** Rows that could not be read. */
  skipped: number;
  /** Already in the vault with exactly the same login, so not saved again. */
  present: number;
}

export const EMPTY_STATE: ClientState = {
  status: 'new',
  online: false,
  account: null,
  vaults: [],
  entries: [],
  groups: [],
  people: [],
  warnings: [],
  passkeys: [],
  leakCheck: { on: false, since: null, open: 0, progress: null },
  kit: { status: 'loading', confirmedAt: null, notice: null },
};

/** What is known about the recovery kit. The server cannot make up any of it. */
export interface KitView {
  /**
   * `unknown`: nobody has confirmed one. `astray`: the server does not show the recovery key of
   * the newest kit, so it may not work.
   */
  status: 'loading' | 'unknown' | 'confirmed' | 'astray';
  confirmedAt: number | null;
  /**
   * `replaced`: another device made a new kit. After a broken connection: `unsure` until the
   * server can be asked, then `settled` (the new kit counts) or `kept` (still the old one).
   */
  notice: 'replaced' | 'settled' | 'kept' | 'unsure' | null;
}

/** Everything on the printed page. Shown once, never stored by the client. */
export interface RecoveryKit {
  server: string;
  email: string;
  /** Holds the server, the account, the Secret Key and the company pin. */
  setupCode: string;
  recoveryKey: string;
}

/** What the screens and the command line can do. The only door to keys and to the server. */
export interface VaultClient {
  state(): ClientState;
  subscribe(listener: (state: ClientState) => void): () => void;

  createCompany(input: {
    server: string;
    companyName: string;
    email: string;
    passphrase: string;
    serverCode: string;
    vaultName: string;
    deviceName: string;
  }): Promise<Result<RecoveryKit>>;
  join(input: {
    link: string;
    passphrase: string;
    vaultName: string;
    deviceName: string;
  }): Promise<Result<RecoveryKit>>;
  addDevice(input: { setupCode: string; passphrase: string; deviceName: string }): Promise<Result>;
  recover(input: {
    setupCode: string;
    recoveryKey: string;
    passphrase: string;
    deviceName: string;
  }): Promise<Result>;

  unlock(passphrase: string): Promise<Result>;
  /** `prf` is the secret the passkey gave for `prfInput`. */
  unlockWithPasskey(credentialId: string, prf: Uint8Array): Promise<Result>;
  passkeyRequest(): Promise<Result<PasskeyRequest>>;
  lock(): Promise<void>;
  /** Signs this device out and removes everything it stored. */
  forgetDevice(): Promise<Result>;
  sync(): Promise<Result>;
  dismissWarning(index: number): Promise<void>;

  saveEntry(
    vaultId: string,
    /** Null for a new entry. `base` is the content the person started to edit. */
    existing: { id: string; base: EntryContent } | null,
    content: EntryContent,
  ): Promise<Result<string>>;
  /**
   * Deletes earlier values of an entry for everyone, for good. Null: all of them. Backups of the
   * server and exported files from before still contain them.
   */
  deleteEarlierValues(
    vaultId: string,
    entryId: string,
    item: EntryContent['history'][number] | null,
  ): Promise<Result>;
  deleteEntry(vaultId: string, entryId: string): Promise<Result>;
  deleteEntries(vaultId: string, entryIds: string[]): Promise<Result>;
  /** Sorts entries into a group of the same vault. Null: directly into the vault. */
  moveEntries(vaultId: string, entryIds: string[], groupId: string | null): Promise<Result>;
  /** Changes who can read the entries: the members of `target` can, the others no longer. */
  moveToVault(
    vaultId: string,
    entryIds: string[],
    target: { vaultId: string; groupId: string | null },
  ): Promise<Result>;
  setFavourite(entryIds: string[], favourite: boolean): Promise<Result>;

  /** On only after the person was told what is sent to whom. Off forgets all results. */
  setLeakCheck(on: boolean): Promise<Result>;
  /** Asks about every password now. */
  checkLeaks(): Promise<Result>;

  createGroup(vaultId: string, name: string, parentId: string | null): Promise<Result<string>>;
  /** Changes only what is given. */
  changeGroup(
    vaultId: string,
    groupId: string,
    change: { name?: string; parentId?: string | null },
  ): Promise<Result>;
  /** Entries and subgroups move up to the parent, unless they are to be deleted as well. */
  deleteGroup(vaultId: string, groupId: string, withContent: boolean): Promise<Result>;

  /** Counts what an import would save. `file_locked`: our own export file, needs its passphrase. */
  previewImport(
    vaultId: string,
    file: Uint8Array,
    passphrase: string,
  ): Promise<Result<ImportReport>>;
  /** Can be repeated after a failure: what was saved already is not saved twice. */
  importFile(vaultId: string, file: Uint8Array, passphrase: string): Promise<Result<ImportReport>>;
  /** Everything this person can read, encrypted with a passphrase of its own. */
  exportFile(passphrase: string): Promise<Result<Uint8Array>>;

  createVault(name: string): Promise<Result<string>>;
  renameVault(vaultId: string, name: string): Promise<Result>;
  /** Adds a person or changes their role. */
  setMember(vaultId: string, userId: string, role: VaultRole): Promise<Result>;
  removeMember(vaultId: string, userId: string): Promise<Result>;

  invite(email: string): Promise<Result<string>>;
  invitations(): Promise<Result<InvitationView[]>>;
  confirmInvitation(id: string): Promise<Result>;
  renameCompany(name: string): Promise<Result>;
  setUserRole(userId: string, role: UserRole): Promise<Result>;
  revokeUser(userId: string): Promise<Result>;

  changePassphrase(current: string, next: string): Promise<Result>;
  /** Asked before the browser makes a passkey, so that a wrong passphrase leaves none behind. */
  checkPassphrase(passphrase: string): Promise<Result>;
  addPasskey(input: {
    passphrase: string;
    name: string;
    credentialId: string;
    prf: Uint8Array;
  }): Promise<Result>;
  removePasskey(id: string): Promise<Result>;
  /** Makes a new kit to be shown. Nothing changes and the old one stays valid until it is confirmed. */
  newRecoveryKit(passphrase: string): Promise<Result<RecoveryKit>>;
  /**
   * The person has saved the kit they see, of the setup or a new one, and proves it with the end
   * of the recovery key. From then on only this kit counts.
   */
  confirmRecoveryKit(ending: string): Promise<Result>;
  /** Forgets a new kit that was not confirmed. */
  dropRecoveryKit(): Promise<Result>;
  dismissKitNotice(): Promise<Result>;
  /** Code that sets up another device. Needs the passphrase as well on that device. */
  setupCode(): Promise<Result<string>>;
  devices(): Promise<Result<DeviceView[]>>;
  signOutDevice(id: string): Promise<Result>;
  activity(): Promise<Result<ActivityView[]>>;
}
