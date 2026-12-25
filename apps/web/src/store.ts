import { computed, inject, Injectable, InjectionToken, signal } from '@angular/core';
import {
  checkPasswords,
  passwordsToChange,
  type FailReason,
  type InvitationView,
  type RecoveryKit,
  type Result,
  type VaultClient,
} from '@besalock/client';
import { I18n, type MessageKey } from '@besalock/ui';
import { Preferences } from './preferences.ts';

export const VAULT_CLIENT = new InjectionToken<VaultClient>('VaultClient');

/**
 * The state every screen reads. It is one object that the client replaces, so locking
 * empties all screens at once.
 */
@Injectable({ providedIn: 'root' })
export class Store {
  readonly client = inject(VAULT_CLIENT);
  readonly #i18n = inject(I18n);
  readonly #preferences = inject(Preferences);
  readonly #state = signal(this.client.state());
  readonly #error = signal<FailReason | null>(null);

  readonly status = computed(() => this.#state().status);
  readonly online = computed(() => this.#state().online);
  readonly account = computed(() => this.#state().account);
  readonly vaults = computed(() => this.#state().vaults);
  readonly entries = computed(() => this.#state().entries);
  readonly groups = computed(() => this.#state().groups);
  readonly people = computed(() => this.#state().people);
  readonly warnings = computed(() => this.#state().warnings);
  readonly passkeys = computed(() => this.#state().passkeys);
  readonly isOwner = computed(() => this.account()?.role === 'owner');
  readonly writableVaults = computed(() => this.vaults().filter((v) => v.role !== 'reader'));

  readonly report = computed(() => checkPasswords(this.entries(), Date.now()));
  readonly toReview = computed<ReadonlySet<string>>(() => passwordsToChange(this.report()));
  readonly leaked = computed<ReadonlySet<string>>(
    () => new Set(this.report().leaked.map(({ id }) => id)),
  );
  readonly leakCheck = computed(() => this.#state().leakCheck);
  /** Accepted invitations that wait for an owner. */
  readonly waiting = signal<readonly InvitationView[]>([]);

  readonly kit = computed(() => this.#state().kit);
  /** The page with a recovery kit covers everything. `steps` is null for a new kit. */
  readonly kitPage = signal<{ kit: RecoveryKit; steps: number | null } | null>(null);
  /** How the last new kit ended, for the page it was started from. */
  readonly kitOutcome = signal<'done' | 'dropped' | 'conflict' | 'unsure' | null>(null);
  readonly #kitReminder = computed(() => `${this.account()?.id ?? ''} ${this.kit().status}`);
  /** What the person should know about their kit. A closed reminder stays closed in this browser. */
  readonly kitNotice = computed<MessageKey | null>(() => {
    const { status, notice } = this.kit();
    if (notice !== null) return `kit.notice.${notice}`;
    if (status !== 'unknown' && status !== 'astray') return null;
    return this.#preferences.kitReminder() === this.#kitReminder() ? null : `kit.remind.${status}`;
  });

  /** A setup is running that ends with the recovery kit. Until then the page must not change. */
  readonly settingUp = signal(false);

  readonly busy = signal(false);
  readonly reason = this.#error.asReadonly();
  readonly error = computed(() => {
    const reason = this.#error();
    return reason === null ? '' : this.#i18n.t(`error.${reason}`);
  });

  constructor() {
    this.client.subscribe((state) => {
      this.#state.set(state);
      // Locked while a new kit was on the screen: it does not count, so it must not stay there.
      if (state.status === 'locked' && this.kitPage()?.steps === null) {
        this.kitPage.set(null);
        this.kitOutcome.set('dropped');
      }
    });
  }

  /** Runs one action, keeps its failure for the screen and returns its value. */
  async run<T>(action: (client: VaultClient) => Promise<Result<T>>): Promise<{ value: T } | null> {
    this.#error.set(null);
    this.busy.set(true);
    try {
      const result = await action(this.client);
      if (result.ok) return { value: result.value };
      this.#error.set(result.reason);
      return null;
    } finally {
      this.busy.set(false);
    }
  }
  async closeKitNotice(): Promise<void> {
    if (this.kit().notice === null) this.#preferences.setKitReminder(this.#kitReminder());
    else await this.client.dismissKitNotice();
  }
  /** Quiet: a failure here is no reason to interrupt anyone. */
  async lookForWaiting(): Promise<void> {
    if (!this.isOwner() || !this.online()) return;
    const found = await this.client.invitations();
    if (found.ok) this.waiting.set(found.value.filter((invitation) => invitation.answered));
  }
  clearError(): void {
    this.#error.set(null);
  }
  personName(id: string | null): string {
    return this.people().find((person) => person.id === id)?.email ?? '–';
  }
  vaultName(id: string | null): string {
    return this.vaults().find((vault) => vault.id === id)?.name ?? '–';
  }
}
