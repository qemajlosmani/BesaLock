/** Applied in order and never changed once released. A new version adds a step at the end. */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT;
  CREATE TABLE users (
    id TEXT PRIMARY KEY NOT NULL,
    company_id TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    secrets BLOB NOT NULL,
    active INTEGER NOT NULL,
    root_wrap BLOB,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE methods (
    user_id TEXT NOT NULL REFERENCES users (id),
    method TEXT NOT NULL,
    method_id TEXT NOT NULL,
    auth_key BLOB NOT NULL,
    wrapped_account_key BLOB NOT NULL,
    PRIMARY KEY (user_id, method)
  ) STRICT;
  CREATE TABLE devices (
    user_id TEXT NOT NULL REFERENCES users (id),
    device_id TEXT NOT NULL,
    name TEXT NOT NULL,
    token_hash BLOB NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, device_id)
  ) STRICT;
  CREATE TABLE challenges (
    hash BLOB PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE company_records (
    company_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    record BLOB NOT NULL,
    signature BLOB NOT NULL,
    change INTEGER NOT NULL,
    PRIMARY KEY (company_id, seq)
  ) STRICT;
  CREATE TABLE invitations (
    id TEXT PRIMARY KEY NOT NULL,
    company_id TEXT NOT NULL,
    email TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    user_id TEXT,
    signing_key BLOB,
    sharing_key BLOB,
    mac BLOB
  ) STRICT;
  CREATE TABLE vaults (
    id TEXT PRIMARY KEY NOT NULL,
    company_id TEXT NOT NULL,
    info_epoch INTEGER NOT NULL,
    info_box BLOB NOT NULL
  ) STRICT;
  CREATE TABLE vault_records (
    vault_id TEXT NOT NULL REFERENCES vaults (id),
    seq INTEGER NOT NULL,
    record BLOB NOT NULL,
    signature BLOB NOT NULL,
    wraps TEXT NOT NULL,
    snapshot TEXT,
    change INTEGER NOT NULL,
    PRIMARY KEY (vault_id, seq)
  ) STRICT;
  CREATE TABLE vault_members (
    vault_id TEXT NOT NULL REFERENCES vaults (id),
    user_id TEXT NOT NULL REFERENCES users (id),
    role TEXT NOT NULL,
    since INTEGER NOT NULL,
    removed_at INTEGER,
    PRIMARY KEY (vault_id, user_id)
  ) STRICT;
  CREATE INDEX vault_members_user ON vault_members (user_id);
  CREATE TABLE entries (
    vault_id TEXT NOT NULL REFERENCES vaults (id),
    entry_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    record BLOB NOT NULL,
    signature BLOB NOT NULL,
    hash BLOB NOT NULL,
    key_epoch INTEGER NOT NULL,
    wrapped_key BLOB,
    content BLOB,
    change INTEGER NOT NULL,
    PRIMARY KEY (vault_id, entry_id)
  ) STRICT;
  CREATE INDEX entries_change ON entries (vault_id, change);
  CREATE TABLE activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
    at INTEGER NOT NULL,
    company_id TEXT NOT NULL,
    actor_id TEXT,
    action TEXT NOT NULL,
    vault_id TEXT,
    subject_id TEXT
  ) STRICT;
  CREATE INDEX activity_company ON activity (company_id, id);
  `,
  `
  CREATE TABLE passkeys (
    method_id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users (id),
    credential_id BLOB NOT NULL UNIQUE,
    name TEXT NOT NULL,
    auth_key BLOB NOT NULL,
    wrapped_account_key BLOB NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX passkeys_user ON passkeys (user_id);
  `,
  'ALTER TABLE methods ADD COLUMN note BLOB;',
];
