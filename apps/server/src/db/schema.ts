import { blob, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const bytes = (name: string) => blob(name, { mode: 'buffer' });

/** Counters and the hash of the one-time setup code. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  companyId: text('company_id').notNull(),
  email: text('email').notNull().unique(),
  secrets: bytes('secrets').notNull(),
  /** In the company log and not revoked. Always follows the signed log. */
  active: integer('active', { mode: 'boolean' }).notNull(),
  rootWrap: bytes('root_wrap'),
  createdAt: integer('created_at').notNull(),
});

export const methods = sqliteTable(
  'methods',
  {
    userId: text('user_id').notNull(),
    method: text('method', { enum: ['passphrase', 'recovery'] }).notNull(),
    methodId: text('method_id').notNull(),
    authKey: bytes('auth_key').notNull(),
    wrappedAccountKey: bytes('wrapped_account_key').notNull(),
    /** Only for the recovery key: sealed proof that the kit was confirmed. */
    note: bytes('note'),
  },
  (t) => [primaryKey({ columns: [t.userId, t.method] })],
);

/** Public parts of a person's passkeys, and the account key each of them can open. */
export const passkeys = sqliteTable('passkeys', {
  methodId: text('method_id').primaryKey(),
  userId: text('user_id').notNull(),
  credentialId: bytes('credential_id').notNull(),
  name: text('name').notNull(),
  authKey: bytes('auth_key').notNull(),
  wrappedAccountKey: bytes('wrapped_account_key').notNull(),
  createdAt: integer('created_at').notNull(),
});

/** One row per signed-in device. Signing out deletes it. */
export const devices = sqliteTable(
  'devices',
  {
    userId: text('user_id').notNull(),
    deviceId: text('device_id').notNull(),
    name: text('name').notNull(),
    tokenHash: bytes('token_hash').notNull().unique(),
    createdAt: integer('created_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.deviceId] })],
);

export const challenges = sqliteTable('challenges', {
  hash: bytes('hash').primaryKey(),
  accountId: text('account_id').notNull(),
  expiresAt: integer('expires_at').notNull(),
});

export const companyRecords = sqliteTable(
  'company_records',
  {
    companyId: text('company_id').notNull(),
    seq: integer('seq').notNull(),
    record: bytes('record').notNull(),
    signature: bytes('signature').notNull(),
    change: integer('change').notNull(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.seq] })],
);

export const invitations = sqliteTable('invitations', {
  id: text('id').primaryKey(),
  companyId: text('company_id').notNull(),
  email: text('email').notNull(),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  userId: text('user_id'),
  signingKey: bytes('signing_key'),
  sharingKey: bytes('sharing_key'),
  mac: bytes('mac'),
});

export const vaults = sqliteTable('vaults', {
  id: text('id').primaryKey(),
  companyId: text('company_id').notNull(),
  infoEpoch: integer('info_epoch').notNull(),
  infoBox: bytes('info_box').notNull(),
});

export const vaultRecords = sqliteTable(
  'vault_records',
  {
    vaultId: text('vault_id').notNull(),
    seq: integer('seq').notNull(),
    record: bytes('record').notNull(),
    signature: bytes('signature').notNull(),
    /** As in the API: JSON with Base64url inside. */
    wraps: text('wraps').notNull(),
    snapshot: text('snapshot'),
    change: integer('change').notNull(),
  },
  (t) => [primaryKey({ columns: [t.vaultId, t.seq] })],
);

/** Copy of the newest state of the vault log, for lookups. */
export const vaultMembers = sqliteTable(
  'vault_members',
  {
    vaultId: text('vault_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role', { enum: ['reader', 'editor', 'manager'] }).notNull(),
    /** Change with which the person got in. Before it they have seen nothing. */
    since: integer('since').notNull(),
    /** Change that removed the person. The row stays, so that their client gets the proof. */
    removedAt: integer('removed_at'),
  },
  (t) => [primaryKey({ columns: [t.vaultId, t.userId] }), index('vault_members_user').on(t.userId)],
);

export const entries = sqliteTable(
  'entries',
  {
    vaultId: text('vault_id').notNull(),
    entryId: text('entry_id').notNull(),
    version: integer('version').notNull(),
    record: bytes('record').notNull(),
    signature: bytes('signature').notNull(),
    hash: bytes('hash').notNull(),
    keyEpoch: integer('key_epoch').notNull(),
    wrappedKey: bytes('wrapped_key'),
    content: bytes('content'),
    change: integer('change').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.vaultId, t.entryId] }),
    index('entries_change').on(t.vaultId, t.change),
  ],
);

export const activity = sqliteTable(
  'activity',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    at: integer('at').notNull(),
    companyId: text('company_id').notNull(),
    actorId: text('actor_id'),
    action: text('action').notNull(),
    vaultId: text('vault_id'),
    subjectId: text('subject_id'),
  },
  (t) => [index('activity_company').on(t.companyId, t.id)],
);
