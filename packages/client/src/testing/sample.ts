import {
  applyEdit,
  arrangeGroups,
  emptyContent,
  groupsBelow,
  type EntryContent,
} from '@besalock/core';
import {
  EMPTY_STATE,
  ok,
  type ClientState,
  type EntryView,
  type GroupView,
  type InvitationView,
  type RecoveryKit,
  type Result,
  type UserRole,
  type VaultClient,
  type VaultRole,
} from '../contract.ts';

const DAY = 86_400_000;
const done = { ok: true, value: undefined } as const;

/**
 * Stand-in without encryption or server, for screen tests. Everything in it is made up
 * and is forgotten when the page closes.
 */
export class SampleClient implements VaultClient {
  #listeners = new Set<(state: ClientState) => void>();
  #state: ClientState = { ...EMPTY_STATE };
  #unlocked: ClientState;
  #invitations: InvitationView[];
  #devices;
  readonly now: () => number;

  constructor(status: ClientState['status'] = 'locked', now: () => number = Date.now) {
    this.now = now;
    this.#unlocked = sampleState(now());
    this.#invitations = [
      {
        id: 'inv-1',
        email: 'jonas@example.com',
        answered: true,
        createdAt: now() - DAY,
        expiresAt: now() + 6 * DAY,
      },
      {
        id: 'inv-2',
        email: 'mira@example.com',
        answered: false,
        createdAt: now() - 2 * DAY,
        expiresAt: now() + 5 * DAY,
      },
    ];
    this.#devices = [
      {
        id: 'd1',
        name: 'Edge, Windows',
        createdAt: now() - 40 * DAY,
        lastSeenAt: now(),
        current: true,
      },
      {
        id: 'd2',
        name: 'Chrome, Windows',
        createdAt: now() - 12 * DAY,
        lastSeenAt: now() - 3 * DAY,
        current: false,
      },
    ];
    if (status === 'unlocked') this.#state = this.#unlocked;
    else if (status !== 'new')
      this.#state = { ...EMPTY_STATE, status, account: this.#unlocked.account };
  }

  state() {
    return this.#state;
  }
  subscribe(listener: (state: ClientState) => void) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  #set(state: ClientState) {
    this.#state = state;
    if (state.status === 'unlocked') this.#unlocked = state;
    for (const listener of this.#listeners) listener(state);
  }
  #open(): Promise<Result<RecoveryKit>> {
    this.#set(this.#unlocked);
    return Promise.resolve(ok(SAMPLE_KIT));
  }

  createCompany() {
    return this.#open();
  }
  join() {
    return this.#open();
  }
  addDevice(): Promise<Result> {
    this.#set(this.#unlocked);
    return Promise.resolve(done);
  }
  recover(): Promise<Result> {
    return this.addDevice();
  }
  unlock(passphrase: string): Promise<Result> {
    if (passphrase === 'wrong') return Promise.resolve({ ok: false, reason: 'wrong_credentials' });
    return this.addDevice();
  }
  unlockWithPasskey(): Promise<Result> {
    return this.addDevice();
  }
  passkeyRequest() {
    return Promise.resolve(ok({ accountId: new Uint8Array(16), prfInput: new Uint8Array(32) }));
  }
  checkPassphrase(): Promise<Result> {
    return Promise.resolve(done);
  }
  addPasskey(): Promise<Result> {
    return Promise.resolve(done);
  }
  removePasskey(): Promise<Result> {
    return Promise.resolve(done);
  }
  newRecoveryKit(): Promise<Result<RecoveryKit>> {
    return Promise.resolve(ok(SAMPLE_KIT));
  }
  confirmRecoveryKit(): Promise<Result> {
    return Promise.resolve(done);
  }
  dropRecoveryKit(): Promise<Result> {
    return Promise.resolve(done);
  }
  dismissKitNotice(): Promise<Result> {
    return Promise.resolve(done);
  }
  lock() {
    this.#set({ ...EMPTY_STATE, status: 'locked', account: this.#unlocked.account });
    return Promise.resolve();
  }
  forgetDevice(): Promise<Result> {
    this.#set({ ...EMPTY_STATE });
    return Promise.resolve(done);
  }
  sync(): Promise<Result> {
    return Promise.resolve(done);
  }
  dismissWarning(index: number) {
    this.#set({ ...this.#state, warnings: this.#state.warnings.filter((_, i) => i !== index) });
    return Promise.resolve();
  }

  saveEntry(
    vaultId: string,
    existing: { id: string; base: EntryContent } | null,
    content: EntryContent,
  ) {
    const id = existing?.id ?? `e${this.now()}`;
    const before = this.#state.entries.find((entry) => entry.id === id);
    const entry = {
      id,
      vaultId,
      version: (before?.version ?? 0) + 1,
      editable: true,
      content: before ? applyEdit(before.content, content, this.now()) : content,
      favourite: before?.favourite ?? false,
      leaks: null,
      groupId: content.groupId,
    };
    const others = this.#state.entries.filter((e) => e.id !== id);
    this.#set({ ...this.#state, entries: [...others, entry] });
    return Promise.resolve(ok(id));
  }
  deleteEarlierValues(
    _vaultId: string,
    entryId: string,
    item: EntryContent['history'][number] | null,
  ) {
    const kept = (content: EntryContent) =>
      item === null ? [] : content.history.filter((old) => old !== item);
    this.#set({
      ...this.#state,
      entries: this.#state.entries.map((entry) =>
        entry.id === entryId
          ? { ...entry, content: { ...entry.content, history: kept(entry.content) } }
          : entry,
      ),
    });
    return Promise.resolve(done);
  }
  deleteEntry(vaultId: string, entryId: string): Promise<Result> {
    return this.deleteEntries(vaultId, [entryId]);
  }
  deleteEntries(_vaultId: string, ids: string[]): Promise<Result> {
    this.#set({ ...this.#state, entries: this.#state.entries.filter((e) => !ids.includes(e.id)) });
    return Promise.resolve(done);
  }
  #entries(ids: readonly string[], change: Partial<EntryView>): Promise<Result> {
    const entries = this.#state.entries.map((e) => (ids.includes(e.id) ? { ...e, ...change } : e));
    this.#set({ ...this.#state, entries });
    return Promise.resolve(done);
  }
  moveEntries(_vaultId: string, ids: string[], groupId: string | null): Promise<Result> {
    return this.#entries(ids, { groupId });
  }
  moveToVault(
    _vaultId: string,
    ids: string[],
    target: { vaultId: string; groupId: string | null },
  ): Promise<Result> {
    return this.#entries(ids, target);
  }
  setLeakCheck(on: boolean): Promise<Result> {
    this.#set({ ...this.#state, leakCheck: { on, since: null, open: 0, progress: null } });
    return Promise.resolve(done);
  }
  checkLeaks(): Promise<Result> {
    const entries = this.#state.entries.map((entry) => ({
      ...entry,
      leaks: entry.content.title === 'Mail' ? 1234 : 0,
    }));
    this.#set({ ...this.#state, entries });
    return Promise.resolve(done);
  }
  setFavourite(ids: string[], favourite: boolean): Promise<Result> {
    return this.#entries(ids, { favourite });
  }

  #groups(vaultId: string, groups: { id: string; name: string; parentId: string | null }[]) {
    const others = this.#state.groups.filter((g) => g.vaultId !== vaultId);
    const own = arrangeGroups(groups).map((node) => ({ ...node, vaultId, earlierNames: [] }));
    this.#set({ ...this.#state, groups: [...others, ...own] });
  }
  #groupsOf(vaultId: string): GroupView[] {
    return this.#state.groups.filter((g) => g.vaultId === vaultId);
  }
  createGroup(vaultId: string, name: string, parentId: string | null) {
    const id = `g${this.#state.groups.length + 1}`;
    this.#groups(vaultId, [...this.#groupsOf(vaultId), { id, name, parentId }]);
    return Promise.resolve(ok(id));
  }
  changeGroup(
    vaultId: string,
    id: string,
    change: { name?: string; parentId?: string | null },
  ): Promise<Result> {
    this.#groups(
      vaultId,
      this.#groupsOf(vaultId).map((g) => (g.id === id ? { ...g, ...change } : g)),
    );
    return Promise.resolve(done);
  }
  async deleteGroup(vaultId: string, id: string, withContent: boolean): Promise<Result> {
    const groups = this.#groupsOf(vaultId);
    const gone = withContent ? groupsBelow(groups, id) : new Set([id]);
    const parentId = groups.find((g) => g.id === id)?.parentId ?? null;
    const inside = this.#state.entries.filter((e) => e.groupId !== null && gone.has(e.groupId));
    const ids = inside.map((e) => e.id);
    await (withContent
      ? this.deleteEntries(vaultId, ids)
      : this.moveEntries(vaultId, ids, parentId));
    this.#groups(
      vaultId,
      groups
        .filter((g) => !gone.has(g.id))
        .map((g) => (g.parentId === id ? { ...g, parentId } : g)),
    );
    return done;
  }

  previewImport() {
    return Promise.resolve(ok({ entries: 2, groups: 1, skipped: 1, present: 0 }));
  }
  importFile() {
    return this.previewImport();
  }
  exportFile() {
    return Promise.resolve(ok(new Uint8Array(4)));
  }
  createVault(name: string) {
    const id = `v${this.now()}`;
    const vault = {
      id,
      name,
      role: 'manager',
      members: [{ userId: 'u1', role: 'manager' }],
    } as const;
    this.#set({
      ...this.#state,
      vaults: [...this.#state.vaults, { ...vault, members: [...vault.members] }],
    });
    return Promise.resolve(ok(id));
  }
  renameVault(vaultId: string, name: string): Promise<Result> {
    const vaults = this.#state.vaults.map((v) => (v.id === vaultId ? { ...v, name } : v));
    this.#set({ ...this.#state, vaults });
    return Promise.resolve(done);
  }
  setMember(vaultId: string, userId: string, role: VaultRole): Promise<Result> {
    return this.#members(vaultId, (members) => [
      ...members.filter((m) => m.userId !== userId),
      { userId, role },
    ]);
  }
  removeMember(vaultId: string, userId: string): Promise<Result> {
    return this.#members(vaultId, (members) => members.filter((m) => m.userId !== userId));
  }
  #members(
    vaultId: string,
    change: (m: { userId: string; role: VaultRole }[]) => { userId: string; role: VaultRole }[],
  ): Promise<Result> {
    const vaults = this.#state.vaults.map((v) =>
      v.id === vaultId ? { ...v, members: change(v.members) } : v,
    );
    if (vaults.some((v) => !v.members.some((m) => m.role === 'manager')))
      return Promise.resolve({ ok: false, reason: 'last_manager' });
    this.#set({ ...this.#state, vaults });
    return Promise.resolve(done);
  }

  invite(email: string) {
    this.#invitations.push({
      id: `inv-${this.now()}`,
      email,
      answered: false,
      createdAt: this.now(),
      expiresAt: this.now() + 7 * DAY,
    });
    return Promise.resolve(ok('https://vault.example/join#sample'));
  }
  invitations() {
    return Promise.resolve(ok([...this.#invitations]));
  }
  confirmInvitation(id: string): Promise<Result> {
    this.#invitations = this.#invitations.filter((i) => i.id !== id);
    return Promise.resolve(done);
  }
  renameCompany(company: string): Promise<Result> {
    const { account } = this.#state;
    this.#set({ ...this.#state, account: account && { ...account, company } });
    return Promise.resolve(done);
  }
  setUserRole(userId: string, role: UserRole): Promise<Result> {
    const people = this.#state.people.map((p) => (p.id === userId ? { ...p, role } : p));
    this.#set({ ...this.#state, people });
    return Promise.resolve(done);
  }
  revokeUser(userId: string): Promise<Result> {
    const people = this.#state.people.map((p) => (p.id === userId ? { ...p, revoked: true } : p));
    this.#set({ ...this.#state, people });
    return Promise.resolve(done);
  }

  changePassphrase(): Promise<Result> {
    return Promise.resolve(done);
  }
  setupCode() {
    return Promise.resolve(ok(SAMPLE_KIT.setupCode));
  }
  devices() {
    return Promise.resolve(ok([...this.#devices]));
  }
  signOutDevice(id: string): Promise<Result> {
    this.#devices = this.#devices.filter((device) => device.id !== id);
    return Promise.resolve(done);
  }
  activity() {
    const at = this.now();
    const row = (id: number, hours: number, actorId: string, action: string, vault = true) => ({
      id,
      at: at - hours * 3_600_000,
      actorId,
      action,
      vaultId: vault ? 'v2' : null,
      subjectId: null,
    });
    return Promise.resolve(
      ok([
        row(4, 1, 'u1', 'entry_changed'),
        row(3, 5, 'u2', 'entry_created'),
        row(2, 30, 'u1', 'member_added'),
        row(1, 50, 'u1', 'signed_in', false),
      ]),
    );
  }
}

const SAMPLE_KIT: RecoveryKit = {
  server: 'https://vault.example',
  email: 'anna@example.com',
  recoveryKey: 'SAMPLE-RECOVERY-KEY',
  setupCode: 'SAMPLE-SETUP-CODE',
};

function sampleState(now: number): ClientState {
  const login = (
    title: string,
    username: string,
    password: string,
    url: string,
    tags: string[] = [],
    age = 20,
  ): EntryContent => {
    const content = emptyContent('login', now - age * DAY);
    const values: Record<string, string> = { username, password };
    return {
      ...content,
      title,
      urls: url === '' ? [] : [url],
      tags,
      fields: content.fields.map((f) => ({ ...f, value: values[f.id] ?? '' })),
    };
  };
  const note = {
    ...emptyContent('note', now),
    title: 'Alarm system',
    notes: 'Panel is next to the back door.',
  };
  const card = emptyContent('card', now);
  const contents: [string, EntryContent][] = [
    ['v1', login('Mail', 'anna@example.com', 'vR7#kPq2mWx9-TzL4bNc', 'https://mail.example')],
    ['v1', login('Travel portal', 'anna', 'sommer2023', 'https://travel.example', [], 500)],
    [
      'v2',
      login('Hosting', 'admin@example.com', 'hK3-wQz8!tRbV5mYx2Ps', 'https://hosting.example', [
        'server',
      ]),
    ],
    ['v2', login('Parts supplier', 'workshop', 'Teile-1234', 'https://parts.example')],
    ['v2', login('Office Wi-Fi', 'office', 'Teile-1234', '')],
    ['v2', note],
    [
      'v2',
      {
        ...card,
        title: 'Company card',
        fields: card.fields.map((f) => ({ ...f, value: f.id === 'holder' ? 'Example Ltd' : '' })),
      },
    ],
    ['v3', login('Accounting', 'anna', 'bL9+dGs4_nVc7@JkR2wM', 'https://accounting.example')],
  ];
  return {
    status: 'unlocked',
    passkeys: [],
    leakCheck: { on: false, since: null, open: 0, progress: null },
    online: true,
    account: {
      id: 'u1',
      email: 'anna@example.com',
      role: 'owner',
      company: 'Muster GmbH',
      server: 'https://vault.example',
    },
    vaults: [
      { id: 'v1', name: 'Private', role: 'manager', members: [{ userId: 'u1', role: 'manager' }] },
      {
        id: 'v2',
        name: 'Office',
        role: 'manager',
        members: [
          { userId: 'u1', role: 'manager' },
          { userId: 'u2', role: 'editor' },
        ],
      },
      {
        id: 'v3',
        name: 'Finance',
        role: 'reader',
        members: [
          { userId: 'u1', role: 'reader' },
          { userId: 'u2', role: 'manager' },
        ],
      },
    ],
    entries: contents.map(([vaultId, content], i) => ({
      id: `e${i + 1}`,
      vaultId,
      version: 1,
      content,
      editable: vaultId !== 'v3',
      favourite: content.title === 'Mail',
      leaks: null,
      groupId: content.title === 'Hosting' ? 'g2' : null,
    })),
    groups: arrangeGroups([
      { id: 'g1', name: 'Technology', parentId: null },
      { id: 'g2', name: 'Servers', parentId: 'g1' },
    ]).map((node) => ({ ...node, vaultId: 'v2', earlierNames: [] })),
    people: [
      {
        id: 'u1',
        email: 'anna@example.com',
        role: 'owner',
        revoked: false,
        safetyCode: '4821 0937 5566',
      },
      {
        id: 'u2',
        email: 'ben@example.com',
        role: 'member',
        revoked: false,
        safetyCode: '7710 2384 9012',
      },
    ],
    warnings: [],
    kit: { status: 'confirmed', confirmedAt: now - 40 * DAY, notice: null },
  };
}
