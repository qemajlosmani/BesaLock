import Sqlite from 'better-sqlite3';
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { MIGRATIONS } from './migrations.ts';
import * as t from './schema.ts';

export type MethodRow = typeof t.methods.$inferSelect;
export type PasskeyRow = typeof t.passkeys.$inferSelect;
export type UserRow = typeof t.users.$inferSelect;
export type DeviceRow = typeof t.devices.$inferSelect;
export type EntryRow = typeof t.entries.$inferSelect;
export type InvitationRow = typeof t.invitations.$inferSelect;
export type VaultRecordRow = typeof t.vaultRecords.$inferSelect;
export type ActivityRow = typeof t.activity.$inferSelect;

/** Throws unless the file is a whole and undamaged database of this or an older version. */
export function checkDatabase(path: string): void {
  const file = new Sqlite(path, { fileMustExist: true });
  try {
    const version = file.pragma('user_version', { simple: true }) as number;
    if (version < 1 || version > MIGRATIONS.length) throw new Error('Unknown version');
    if (file.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('Damaged');
    file.prepare('SELECT value FROM settings LIMIT 1').get();
  } finally {
    file.close();
  }
}

/** Leaving the WAL mode needs the file for oneself, so it fails while anyone else has it open. */
export function isInUse(path: string): boolean {
  const file = new Sqlite(path, { fileMustExist: true, timeout: 500 });
  try {
    return file.pragma('journal_mode = DELETE', { simple: true }) !== 'delete';
  } catch {
    return true;
  } finally {
    file.close();
  }
}

/** Everything the server knows how to ask the database. Drizzle stays inside this folder. */
export class Database {
  readonly #sqlite: Sqlite.Database;
  readonly #db;

  constructor(path: string) {
    this.#sqlite = new Sqlite(path);
    this.#sqlite.pragma('journal_mode = WAL');
    this.#sqlite.pragma('synchronous = FULL');
    this.#sqlite.pragma('foreign_keys = ON');
    // Overwrites deleted rows, so that old wrapped keys do not stay in the file.
    this.#sqlite.pragma('secure_delete = ON');
    this.#migrate();
    this.#db = drizzle(this.#sqlite);
  }

  #migrate(): void {
    const current = this.#sqlite.pragma('user_version', { simple: true }) as number;
    if (current > MIGRATIONS.length)
      throw new Error('This database was written by a newer server. Update the server.');
    MIGRATIONS.slice(current).forEach((step, i) => {
      this.#sqlite.transaction(() => {
        this.#sqlite.exec(step);
        this.#sqlite.pragma(`user_version = ${current + i + 1}`);
      })();
    });
  }

  /** All or nothing. An exception inside undoes everything. */
  transaction<T>(work: () => T): T {
    return this.#sqlite.transaction(work).immediate();
  }
  close(): void {
    this.#sqlite.close();
  }
  /** Safe while the server is running. */
  async backup(path: string): Promise<void> {
    await this.#sqlite.backup(path);
  }
  columns(table: string): string[] {
    return (this.#sqlite.pragma(`table_info(${table})`) as { name: string }[]).map((c) => c.name);
  }

  setting(key: string): string | undefined {
    return this.#db.select().from(t.settings).where(eq(t.settings.key, key)).get()?.value;
  }
  setSetting(key: string, value: string | null): void {
    if (value === null) this.#db.delete(t.settings).where(eq(t.settings.key, key)).run();
    else
      this.#db
        .insert(t.settings)
        .values({ key, value })
        .onConflictDoUpdate({ target: t.settings.key, set: { value } })
        .run();
  }
  currentChange(): number {
    return Number(this.setting('change') ?? 0);
  }
  /** Number that orders all writes. Clients ask for what came after the last one they know. */
  nextChange(): number {
    const change = this.currentChange() + 1;
    this.setSetting('change', String(change));
    return change;
  }

  addUser(user: typeof t.users.$inferInsert): void {
    this.#db.insert(t.users).values(user).run();
  }
  user(id: string): UserRow | undefined {
    return this.#db.select().from(t.users).where(eq(t.users.id, id)).get();
  }
  userByEmail(email: string): UserRow | undefined {
    return this.#db.select().from(t.users).where(eq(t.users.email, email)).get();
  }
  setUser(id: string, change: Partial<Pick<UserRow, 'active' | 'rootWrap' | 'email'>>): void {
    this.#db.update(t.users).set(change).where(eq(t.users.id, id)).run();
  }

  methods(userId: string): MethodRow[] {
    return this.#db.select().from(t.methods).where(eq(t.methods.userId, userId)).all();
  }
  setMethod(row: MethodRow): void {
    this.#db
      .insert(t.methods)
      .values(row)
      .onConflictDoUpdate({ target: [t.methods.userId, t.methods.method], set: row })
      .run();
  }

  passkeys(userId: string): PasskeyRow[] {
    return this.#db
      .select()
      .from(t.passkeys)
      .where(eq(t.passkeys.userId, userId))
      .orderBy(t.passkeys.createdAt)
      .all();
  }
  passkeyExists(methodId: string, credentialId: Buffer): boolean {
    const same = or(eq(t.passkeys.methodId, methodId), eq(t.passkeys.credentialId, credentialId));
    return this.#db.select().from(t.passkeys).where(same).get() !== undefined;
  }
  addPasskey(row: PasskeyRow): void {
    this.#db.insert(t.passkeys).values(row).run();
  }
  removePasskey(userId: string, methodId: string): boolean {
    const own = and(eq(t.passkeys.userId, userId), eq(t.passkeys.methodId, methodId));
    return this.#db.delete(t.passkeys).where(own).run().changes > 0;
  }

  addChallenge(row: typeof t.challenges.$inferInsert, now: number): void {
    this.#db.delete(t.challenges).where(lt(t.challenges.expiresAt, now)).run();
    this.#db.insert(t.challenges).values(row).run();
  }
  /** A challenge is gone after the first look, whatever comes of it. */
  takeChallenge(hash: Buffer): typeof t.challenges.$inferSelect | undefined {
    return this.#db.delete(t.challenges).where(eq(t.challenges.hash, hash)).returning().get();
  }

  setDevice(row: DeviceRow): void {
    const { name, tokenHash, lastSeenAt } = row;
    this.#db
      .insert(t.devices)
      .values(row)
      .onConflictDoUpdate({
        target: [t.devices.userId, t.devices.deviceId],
        set: { name, tokenHash, lastSeenAt },
      })
      .run();
  }
  deviceByToken(tokenHash: Buffer): DeviceRow | undefined {
    return this.#db.select().from(t.devices).where(eq(t.devices.tokenHash, tokenHash)).get();
  }
  devices(userId: string): DeviceRow[] {
    return this.#db.select().from(t.devices).where(eq(t.devices.userId, userId)).all();
  }
  touchDevice(row: DeviceRow, lastSeenAt: number): void {
    this.#db
      .update(t.devices)
      .set({ lastSeenAt })
      .where(and(eq(t.devices.userId, row.userId), eq(t.devices.deviceId, row.deviceId)))
      .run();
  }
  removeDevice(userId: string, deviceId: string): boolean {
    const where = and(eq(t.devices.userId, userId), eq(t.devices.deviceId, deviceId));
    return this.#db.delete(t.devices).where(where).run().changes > 0;
  }
  removeOtherDevices(userId: string, keep: string | null): void {
    for (const device of this.devices(userId))
      if (device.deviceId !== keep) this.removeDevice(userId, device.deviceId);
  }

  addCompanyRecord(row: typeof t.companyRecords.$inferInsert): void {
    this.#db.insert(t.companyRecords).values(row).run();
  }
  companyRecords(companyId: string, after = 0) {
    return this.#db
      .select()
      .from(t.companyRecords)
      .where(and(eq(t.companyRecords.companyId, companyId), gt(t.companyRecords.change, after)))
      .orderBy(t.companyRecords.seq)
      .all();
  }

  addInvitation(row: typeof t.invitations.$inferInsert): void {
    this.#db.insert(t.invitations).values(row).run();
  }
  invitation(id: string): InvitationRow | undefined {
    return this.#db.select().from(t.invitations).where(eq(t.invitations.id, id)).get();
  }
  /** Answered ones stay until an owner has dealt with them. */
  invitations(companyId: string, now: number): InvitationRow[] {
    const open = or(gt(t.invitations.expiresAt, now), isNotNull(t.invitations.userId));
    return this.#db
      .select()
      .from(t.invitations)
      .where(and(eq(t.invitations.companyId, companyId), open))
      .orderBy(desc(t.invitations.createdAt))
      .all();
  }
  answerInvitation(
    id: string,
    answer: Pick<InvitationRow, 'userId' | 'signingKey' | 'sharingKey' | 'mac'>,
  ): void {
    this.#db.update(t.invitations).set(answer).where(eq(t.invitations.id, id)).run();
  }
  removeInvitation(id: string): void {
    this.#db.delete(t.invitations).where(eq(t.invitations.id, id)).run();
  }

  addVault(row: typeof t.vaults.$inferInsert): void {
    this.#db.insert(t.vaults).values(row).run();
  }
  vault(id: string): typeof t.vaults.$inferSelect | undefined {
    return this.#db.select().from(t.vaults).where(eq(t.vaults.id, id)).get();
  }
  setVaultInfo(id: string, infoEpoch: number, infoBox: Buffer): void {
    this.#db.update(t.vaults).set({ infoEpoch, infoBox }).where(eq(t.vaults.id, id)).run();
  }
  addVaultRecord(row: typeof t.vaultRecords.$inferInsert): void {
    this.#db.insert(t.vaultRecords).values(row).run();
  }
  vaultRecords(vaultId: string, after = 0): VaultRecordRow[] {
    return this.#db
      .select()
      .from(t.vaultRecords)
      .where(and(eq(t.vaultRecords.vaultId, vaultId), gt(t.vaultRecords.change, after)))
      .orderBy(t.vaultRecords.seq)
      .all();
  }
  membershipsOf(userId: string) {
    return this.#db
      .select()
      .from(t.vaultMembers)
      .where(and(eq(t.vaultMembers.userId, userId), isNull(t.vaultMembers.removedAt)))
      .all();
  }
  endedMemberships(userId: string, after: number) {
    return this.#db
      .select()
      .from(t.vaultMembers)
      .where(and(eq(t.vaultMembers.userId, userId), gt(t.vaultMembers.removedAt, after)))
      .all();
  }
  /** Brings the lookup table in line with the verified log. */
  setMembers(
    vaultId: string,
    members: ReadonlyMap<string, 'reader' | 'editor' | 'manager'>,
    change: number,
  ): void {
    const rows = this.#db
      .select()
      .from(t.vaultMembers)
      .where(eq(t.vaultMembers.vaultId, vaultId))
      .all();
    const write = (row: typeof t.vaultMembers.$inferInsert) =>
      this.#db
        .insert(t.vaultMembers)
        .values(row)
        .onConflictDoUpdate({
          target: [t.vaultMembers.vaultId, t.vaultMembers.userId],
          set: row,
        })
        .run();
    for (const row of rows)
      if (!members.has(row.userId) && row.removedAt === null) write({ ...row, removedAt: change });
    for (const [userId, role] of members) {
      const row = rows.find((r) => r.userId === userId && r.removedAt === null);
      write({ vaultId, userId, role, since: row?.since ?? change, removedAt: null });
    }
  }

  entry(vaultId: string, entryId: string): EntryRow | undefined {
    return this.#db
      .select()
      .from(t.entries)
      .where(and(eq(t.entries.vaultId, vaultId), eq(t.entries.entryId, entryId)))
      .get();
  }
  entryHeads(vaultId: string) {
    const { entryId, version, hash, wrappedKey } = t.entries;
    return this.#db
      .select({ entryId, version, hash, hasContent: sql<number>`${wrappedKey} IS NOT NULL` })
      .from(t.entries)
      .where(eq(t.entries.vaultId, vaultId))
      .all();
  }
  entriesSince(vaultId: string, after: number): EntryRow[] {
    return this.#db
      .select()
      .from(t.entries)
      .where(and(eq(t.entries.vaultId, vaultId), gt(t.entries.change, after)))
      .all();
  }
  setEntry(row: typeof t.entries.$inferInsert): void {
    this.#db
      .insert(t.entries)
      .values(row)
      .onConflictDoUpdate({ target: [t.entries.vaultId, t.entries.entryId], set: row })
      .run();
  }
  setEntryKey(
    vaultId: string,
    entryId: string,
    key: Pick<EntryRow, 'keyEpoch' | 'wrappedKey' | 'change'>,
  ): void {
    this.#db
      .update(t.entries)
      .set(key)
      .where(and(eq(t.entries.vaultId, vaultId), eq(t.entries.entryId, entryId)))
      .run();
  }

  addActivity(row: typeof t.activity.$inferInsert): void {
    this.#db.insert(t.activity).values(row).run();
  }
  /** Owners see the whole company, others themselves and the vaults they manage. */
  activity(companyId: string, viewer: { userId: string; vaults: string[] } | null): ActivityRow[] {
    const own =
      viewer === null
        ? undefined
        : or(
            eq(t.activity.actorId, viewer.userId),
            viewer.vaults.length === 0 ? undefined : inArray(t.activity.vaultId, viewer.vaults),
          );
    return this.#db
      .select()
      .from(t.activity)
      .where(and(eq(t.activity.companyId, companyId), own))
      .orderBy(desc(t.activity.id))
      .limit(500)
      .all();
  }
}
