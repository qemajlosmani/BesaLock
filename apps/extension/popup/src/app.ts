import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  InjectionToken,
  resource,
  signal,
} from '@angular/core';
import {
  checkPasswords,
  passwordsToChange,
  emptyContent,
  hostOf,
  PRODUCT_NAME,
  sameSite,
  serverOfSetupCode,
  VERSION,
  type ClientState,
  type EntryView,
  type FailReason,
  type Result,
  type VaultClient,
} from '@besalock/client';
import {
  Card,
  Clipboard,
  EntryDetail,
  EntryForm,
  EntryList,
  Generator,
  I18n,
  Icon,
  Logo,
  LeakCheck,
  websiteOf,
  ThemeService,
  UnlockForm,
  type EntryDraft,
  Tip,
  Reveal,
  type TopicId,
} from '@besalock/ui';
import { Help } from '@besalock/ui/help';
import type { SaveChoice } from '../../src/offer-rules.ts';
import { CURRENT_PAGE } from './page.ts';
import { SaveOffer } from './save-offer.ts';

export const VAULT_CLIENT = new InjectionToken<VaultClient>('VaultClient');
type View = 'offer' | 'list' | 'detail' | 'new' | 'generator' | 'settings' | 'address';

@Component({
  selector: 'bl-root',
  imports: [
    Card,
    EntryDetail,
    EntryForm,
    EntryList,
    Generator,
    Help,
    Icon,
    Logo,
    UnlockForm,
    Tip,
    LeakCheck,
    Reveal,
    SaveOffer,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-col' },
  styles: `
    // Chrome shows popups up to 800 by 600 pixels.
    $width: 24rem;
    $height: 36rem;
    :host {
      width: $width;
      height: $height;
    }
  `,
  template: `
    <header class="flex items-center gap-2 border-b border-line px-3 py-2">
      @if (helping() || (view() !== 'list' && status() === 'unlocked')) {
        <button
          type="button"
          class="btn-icon"
          [attr.aria-label]="i18n.t('app.back')"
          (click)="helping() ? helping.set(false) : show('list')"
        >
          <bl-icon name="back" />
        </button>
      } @else {
        <bl-logo [size]="26" class="p-1" />
      }
      <h1 class="flex-1 font-bold">{{ helping() ? i18n.t('nav.help') : name }}</h1>
      @if (!helping()) {
        <button
          type="button"
          class="btn-icon"
          [blTip]="i18n.t('nav.help')"
          [attr.aria-label]="i18n.t('nav.help')"
          (click)="helping.set(true)"
        >
          <bl-icon name="help" />
        </button>
      }
      @if (status() === 'unlocked') {
        <button
          type="button"
          class="btn-icon"
          [blTip]="i18n.t('nav.settings')"
          [attr.aria-label]="i18n.t('nav.settings')"
          (click)="show('settings')"
        >
          <bl-icon name="settings" />
        </button>
        <button
          type="button"
          class="btn-icon"
          [blTip]="i18n.t('app.lock')"
          [attr.aria-label]="i18n.t('app.lock')"
          (click)="client.lock()"
        >
          <bl-icon name="lock" />
        </button>
      }
    </header>
    @if (helping()) {
      <section class="min-h-0 flex-1 overflow-y-auto p-4" [attr.aria-label]="i18n.t('nav.help')">
        <bl-help [topic]="topic()" (chosen)="topic.set($event)" />
      </section>
    }
    <!-- Only hidden, so that nothing typed is lost. -->
    <main [hidden]="helping()" class="flex min-h-0 flex-1 flex-col overflow-y-auto">
      @if (error() && status() !== 'locked') {
        <p class="notice notice-danger" role="alert">{{ error() }}</p>
      }
      @for (warning of state().warnings; track $index) {
        <p class="border-b border-danger px-4 py-2 text-danger" role="alert">
          {{ i18n.t(errorKey(warning.code)) }}
        </p>
      }
      @if (status() === 'unlocked' && state().kit.notice; as kit) {
        <div class="flex items-center gap-2 border-b border-line bg-raised px-4 py-2" role="status">
          <p class="flex-1">{{ i18n.t(kitKey(kit)) }}</p>
          @if (kit !== 'unsure') {
            <button type="button" class="btn" (click)="client.dismissKitNotice()">
              {{ i18n.t('app.dismiss') }}
            </button>
          }
        </div>
      }
      @switch (status()) {
        @case ('unlocked') {
          @switch (view()) {
            @case ('offer') {
              @if (offer.value(); as offered) {
                <bl-save-offer
                  [offer]="offered"
                  [entries]="state().entries"
                  [vaults]="writable()"
                  [groups]="state().groups"
                  [busy]="busy()"
                  (saved)="saveOffer($event)"
                  (refused)="refuse(offered.id, $event)"
                />
              }
            }
            @case ('list') {
              @if (notice()) {
                <p class="notice notice-success m-3" role="status">{{ i18n.t('offer.saved') }}</p>
              }
              @if (offer.value(); as offered) {
                <button type="button" class="btn m-3 mb-0" (click)="show('offer')">
                  <bl-icon name="key" /><span class="truncate">{{
                    i18n.t('offer.open', { host: offered.host })
                  }}</span>
                </button>
              }
              @if (host.value(); as host) {
                <section class="border-b border-line px-3 pt-3 pb-2">
                  <h2 class="field-label truncate">{{ i18n.t('popup.for', { host }) }}</h2>
                  @for (entry of matches(); track entry.id) {
                    <button
                      type="button"
                      class="btn btn-primary mb-1 w-full"
                      [disabled]="busy()"
                      (click)="fill(entry.id)"
                    >
                      <span class="truncate">{{
                        i18n.t('popup.fill', { name: entry.content.title })
                      }}</span>
                    </button>
                  } @empty {
                    <p class="mb-2 text-sm text-muted">{{ i18n.t('popup.no-match') }}</p>
                    @for (found of related(); track found.entry.id) {
                      <div class="mb-2 rounded-lg border border-line p-3">
                        <p class="break-words">
                          {{
                            i18n.t('popup.address.found', {
                              name: found.entry.content.title,
                              host: found.saved,
                            })
                          }}
                        </p>
                        @if (found.entry.editable && state().online) {
                          <button
                            type="button"
                            class="btn mt-2 w-full"
                            (click)="askAddress(found.entry.id)"
                          >
                            {{ i18n.t('popup.address.use') }}
                          </button>
                        }
                      </div>
                    }
                    @if (writable().length > 0 && state().online) {
                      <button type="button" class="btn w-full" (click)="create()">
                        <bl-icon name="plus" />{{ i18n.t('popup.save-login') }}
                      </button>
                    }
                  }
                </section>
              }
              <bl-entry-list
                class="flex-1 pt-2"
                [entries]="state().entries"
                [toReview]="toReview()"
                [leaked]="leaked()"
                [label]="i18n.t('popup.others')"
                (chosen)="open($event)"
              />
            }
            @case ('detail') {
              @if (selected(); as entry) {
                <bl-entry-detail
                  [content]="entry.content"
                  [vaultName]="place(entry)"
                  [leaks]="entry.leaks"
                  [changeable]="entry.editable"
                  (replace)="replace(entry)"
                />
              }
            }
            @case ('new') {
              <bl-entry-form
                [level]="2"
                [entries]="state().entries"
                [content]="draft()"
                [vaults]="writable()"
                [vault]="writable()[0]?.id ?? ''"
                [groups]="state().groups"
                [busy]="busy()"
                (saved)="save($event)"
                (cancelled)="show('list')"
              />
            }
            @case ('address') {
              @if (chosenAddress(); as found) {
                <div class="flex flex-col gap-4 p-4">
                  <h2 class="text-lg font-bold">{{ i18n.t('popup.address.title') }}</h2>
                  <p class="font-semibold break-words">{{ found.entry.content.title }}</p>
                  <dl class="panel p-4">
                    <dt class="field-label">{{ i18n.t('popup.address.saved') }}</dt>
                    <dd class="mb-3 font-mono break-all">{{ found.saved }}</dd>
                    <dt class="field-label">{{ i18n.t('popup.address.new') }}</dt>
                    <dd class="font-mono break-all">{{ host.value() }}</dd>
                  </dl>
                  <p>{{ i18n.t('popup.address.text') }}</p>
                  <button
                    type="button"
                    class="btn btn-primary"
                    [disabled]="busy()"
                    (click)="addAddress(found.entry)"
                  >
                    {{ i18n.t('popup.address.confirm') }}
                  </button>
                  <button type="button" class="btn" (click)="show('list')">
                    {{ i18n.t('app.cancel') }}
                  </button>
                </div>
              }
            }
            @case ('settings') {
              <div class="flex flex-col gap-4 px-4 pt-3 pb-5">
                <bl-card [heading]="i18n.t('popup.icons')" [flush]="true">
                  <div class="divide-y divide-line">
                    <div class="flex items-start gap-4 px-4 py-3">
                      <div class="min-w-0 flex-1">
                        <label class="font-medium" for="bl-icons-on">{{
                          i18n.t('popup.icons.on')
                        }}</label>
                        <p class="mt-0.5 text-sm text-muted">{{ i18n.t('popup.icons.text') }}</p>
                        @if (!icons.value()?.on) {
                          <p class="mt-1 text-sm text-muted">{{ i18n.t('popup.icons.access') }}</p>
                        }
                      </div>
                      <input
                        #everywhere
                        id="bl-icons-on"
                        type="checkbox"
                        class="check switch mt-0.5"
                        [checked]="icons.value()?.on"
                        (change)="setIcons(everywhere)"
                      />
                    </div>
                    @if (icons.value()?.on && host.value(); as host) {
                      <div class="flex items-center gap-4 px-4 py-3">
                        <label class="min-w-0 flex-1 truncate" for="bl-icons-here">{{
                          i18n.t('popup.icons.here', { host })
                        }}</label>
                        <input
                          #here
                          id="bl-icons-here"
                          type="checkbox"
                          class="check switch"
                          [checked]="icons.value()?.here"
                          (change)="setIconsHere(here.checked)"
                        />
                      </div>
                    }
                  </div>
                </bl-card>
                <bl-card [heading]="i18n.t('leaks.title')">
                  <bl-leak-check
                    [check]="state().leakCheck"
                    [error]="leaksFailed() ? i18n.t('error.leak_check_failed') : ''"
                    (switched)="client.setLeakCheck($event)"
                    (started)="checkLeaks()"
                  />
                </bl-card>
                @if (icons.value()?.never; as hosts) {
                  @if (hosts.length > 0) {
                    <bl-card [heading]="i18n.t('offer.never.title')" [flush]="true">
                      <p class="border-b border-line px-4 py-3 text-sm text-muted">
                        {{ i18n.t('offer.never.text') }}
                      </p>
                      <ul class="divide-y divide-line">
                        @for (host of hosts; track host) {
                          <li class="flex items-center gap-2 py-1 pr-1 pl-4">
                            <span class="min-w-0 flex-1 truncate">{{ host }}</span>
                            <button
                              type="button"
                              class="btn-icon"
                              [blTip]="i18n.t('offer.never.remove')"
                              [attr.aria-label]="i18n.t('offer.never.remove') + ': ' + host"
                              (click)="askAgain(host)"
                            >
                              <bl-icon name="close" />
                            </button>
                          </li>
                        }
                      </ul>
                    </bl-card>
                  }
                }
                <bl-card [heading]="i18n.t('nav.about')">
                  <p class="text-sm">{{ i18n.t('about.review') }}</p>
                  <p class="mt-2 text-sm text-muted">
                    {{ i18n.t('about.version', { version }) }},
                    <a class="underline" href="/licences.txt" target="_blank">{{
                      i18n.t('about.licences.title')
                    }}</a>
                  </p>
                </bl-card>
              </div>
            }
            @case ('generator') {
              <div class="p-4">
                @if (opened()) {
                  <p class="notice mb-4" role="status">{{ i18n.t('leaks.opened') }}</p>
                }
                <bl-generator />
              </div>
            }
          }
        }
        @case ('locked') {
          <div class="p-5">
            @if (offer.value(); as offered) {
              <div class="notice mb-4">
                <p class="mb-2 break-words">{{ i18n.t('offer.locked', { host: offered.host }) }}</p>
                <button type="button" class="underline" (click)="refuse(offered.id, 'later')">
                  {{ i18n.t('offer.later') }}
                </button>
              </div>
            }
            <h2 class="mb-3 text-lg font-bold">{{ i18n.t('unlock.title') }}</h2>
            <bl-unlock-form
              [email]="state().account?.email ?? ''"
              [company]="state().account?.company ?? ''"
              [server]="state().account?.server ?? ''"
              [error]="error()"
              [busy]="busy()"
              (unlock)="unlock($event)"
            />
          </div>
        }
        @case ('waiting') {
          <p class="p-5">{{ i18n.t('waiting.text') }}</p>
        }
        @default {
          @if (!inTab) {
            <div class="flex flex-col gap-4 p-5">
              <p>{{ i18n.t('popup.setup.text') }}</p>
              <button type="button" class="btn btn-primary" (click)="openSetup()">
                {{ i18n.t('welcome.device') }}
              </button>
            </div>
          } @else {
            <form #form class="flex flex-col gap-4 p-5" (submit)="addDevice($event, form)">
              <h2 class="text-lg font-bold">{{ i18n.t('welcome.device') }}</h2>
              <div>
                <label class="field-label" for="bl-code">{{ i18n.t('form.setup-code') }}</label>
                <textarea
                  id="bl-code"
                  name="code"
                  class="input area font-mono"
                  required
                  spellcheck="false"
                  aria-describedby="bl-code-hint"
                ></textarea>
                <p id="bl-code-hint" class="field-hint">
                  {{ i18n.t('form.setup-code.hint') }}
                </p>
              </div>
              <div>
                <label class="field-label" for="bl-pass">{{ i18n.t('form.passphrase') }}</label>
                <div class="field-box">
                  <input
                    #pass
                    id="bl-pass"
                    name="passphrase"
                    type="password"
                    class="input"
                    required
                    autocomplete="current-password"
                  /><bl-reveal [field]="pass" [name]="i18n.t('form.passphrase')" />
                </div>
              </div>
              <button
                type="submit"
                class="btn btn-primary"
                [disabled]="busy()"
                [attr.aria-busy]="busy()"
              >
                {{ i18n.t(busy() ? 'app.working' : 'app.continue') }}
              </button>
            </form>
          }
        }
      }
    </main>
    @if (status() === 'unlocked' && view() !== 'offer' && !helping()) {
      <footer class="flex justify-between border-t border-line p-2">
        <button type="button" class="btn btn-ghost" (click)="show('generator')">
          <bl-icon name="dice" />{{ i18n.t('nav.generator') }}
        </button>
        <button type="button" class="btn btn-ghost" (click)="openWeb()">
          <bl-icon name="link" />{{ i18n.t('popup.open-web') }}
        </button>
      </footer>
    }
    <div role="status">
      @if (clipboard.message(); as message) {
        <p class="fixed inset-x-3 bottom-16 rounded-lg bg-ink px-3 py-2 text-sm text-page">
          {{ message }}
        </p>
      }
    </div>
  `,
})
export class App {
  protected readonly i18n = inject(I18n);
  protected readonly clipboard = inject(Clipboard);
  protected readonly client = inject(VAULT_CLIENT);
  readonly #page = inject(CURRENT_PAGE);
  protected readonly name = PRODUCT_NAME;
  protected readonly version = VERSION;
  protected readonly inTab = this.#page.isTab();
  protected readonly state = signal(this.client.state());
  protected readonly status = computed(() => this.state().status);
  protected readonly busy = signal(false);
  protected readonly view = signal<View>('list');
  protected readonly helping = signal(false);
  protected readonly topic = signal<TopicId | null>(null);
  protected readonly draft = signal(emptyContent('login', Date.now()));
  protected readonly host = resource({ loader: () => this.#page.host() });
  protected readonly icons = resource({ loader: () => this.#page.icons() });
  /** Asked anew after unlocking: only then it is known whether the login is saved already. */
  protected readonly offer = resource({
    params: () => this.status(),
    loader: () => this.#page.offer(),
  });
  protected readonly notice = signal(false);
  readonly #selected = signal('');
  readonly #reason = signal<FailReason | null>(null);

  protected readonly selected = computed(() =>
    this.state().entries.find((e) => e.id === this.#selected()),
  );
  readonly #report = computed(() => checkPasswords(this.state().entries, Date.now()));
  protected readonly toReview = computed(() => passwordsToChange(this.#report()));
  protected readonly leaked = computed(() => new Set(this.#report().leaked.map(({ id }) => id)));
  protected readonly leaksFailed = signal(false);
  /** A website was opened to change the password there. */
  protected readonly opened = signal(false);
  protected readonly writable = computed(() =>
    this.state().vaults.filter((vault) => vault.role !== 'reader'),
  );
  /** Exact host only: a subdomain or a look-alike never matches. */
  protected readonly matches = computed(() => {
    const host = this.host.value();
    if (host === null || host === undefined) return [];
    return this.state().entries.filter(
      (e) => e.content.type === 'login' && e.content.urls.some((url) => hostOf(url) === host),
    );
  });
  /** Logins of the same site under another address. They are offered, never filled in. */
  protected readonly related = computed(() => {
    const host = this.host.value();
    if (host === null || host === undefined || this.matches().length > 0) return [];
    return this.state()
      .entries.filter((entry) => entry.content.type === 'login')
      .flatMap((entry) => {
        const saved = entry.content.urls.map(hostOf).find((h) => h && sameSite(h, host));
        return saved === undefined ? [] : [{ entry, saved }];
      })
      .slice(0, 3);
  });
  protected readonly chosenAddress = computed(() =>
    this.related().find(({ entry }) => entry.id === this.#selected()),
  );
  protected readonly error = computed(() => {
    const reason = this.#reason();
    return reason === null ? '' : this.i18n.t(`error.${reason}`);
  });

  constructor() {
    inject(ThemeService);
    this.client.subscribe((state) => {
      this.state.set(state);
    });
    // What was just typed on the website comes first.
    effect(() => {
      const offered = this.offer.value();
      if (offered && !offered.locked) this.show('offer');
    });
  }

  protected errorKey(code: FailReason) {
    return `error.${code}` as const;
  }
  protected show(view: View): void {
    this.#reason.set(null);
    this.opened.set(false);
    this.helping.set(false);
    this.view.set(view);
  }
  protected place({ vaultId, groupId }: EntryView): string {
    const { vaults, groups } = this.state();
    const path = groups.find((group) => group.id === groupId)?.path ?? [];
    return [vaults.find((vault) => vault.id === vaultId)?.name ?? '', ...path].join(' / ');
  }
  protected open(id: string): void {
    this.#selected.set(id);
    this.show('detail');
  }
  /** Starts with what the person has typed on the page. Nothing is saved without a click. */
  protected async create(): Promise<void> {
    const host = this.host.value() ?? '';
    const typed: Partial<Record<string, string>> = (await this.#page.typedLogin()) ?? {};
    const content = emptyContent('login', Date.now());
    const fields = content.fields.map((f) => ({ ...f, value: typed[f.id] ?? '' }));
    this.draft.set({ ...content, title: host, urls: [host], fields });
    this.show('new');
  }
  protected kitKey(notice: NonNullable<ClientState['kit']['notice']>) {
    return `kit.notice.${notice}` as const;
  }
  protected async setIcons(box: HTMLInputElement): Promise<void> {
    const on = box.checked;
    // Saved first: the browser's question can close this popup, and the answer still counts.
    await this.#page.icons({ on });
    if (on && !(await this.#page.allowIcons())) {
      await this.#page.icons({ on: false });
      box.checked = false;
    }
    this.icons.reload();
  }
  protected async setIconsHere(here: boolean): Promise<void> {
    await this.#page.icons({ here });
    this.icons.reload();
  }
  protected askAddress(id: string): void {
    this.#selected.set(id);
    this.show('address');
  }
  /** Adds the address of the page. Filling stays a click of its own. */
  protected async addAddress({ id, vaultId, content }: EntryView): Promise<void> {
    const host = this.host.value();
    if (host === null || host === undefined) return;
    const urls = [...content.urls.filter((url) => url !== ''), host];
    const next = { ...content, urls };
    if (await this.#run(() => this.client.saveEntry(vaultId, { id, base: content }, next)))
      this.show('list');
  }
  protected async saveOffer(choice: SaveChoice): Promise<void> {
    if (!(await this.#run(() => this.#page.saveOffer(choice)))) return;
    this.notice.set(true);
    this.offer.set(null);
    this.show('list');
  }
  protected async refuse(id: string, how: 'later' | 'never'): Promise<void> {
    await this.#page.refuseOffer(id, how);
    window.close();
  }
  /** The new password comes from the generator, and saving it is offered after the change. */
  protected async replace({ content }: EntryView): Promise<void> {
    this.show('generator');
    const address = content.urls.map(websiteOf).find((url) => url !== null);
    if (!address) return;
    await this.#page.openWebsite(address);
    this.opened.set(true);
  }
  protected async checkLeaks(): Promise<void> {
    this.leaksFailed.set(false);
    const checked = await this.client.checkLeaks();
    this.leaksFailed.set(!checked.ok && checked.reason === 'leak_check_failed');
  }
  protected async askAgain(host: string): Promise<void> {
    await this.#page.icons({ askAgain: host });
    this.icons.reload();
  }
  protected openSetup(): Promise<void> {
    return this.#page.openSetup();
  }
  async #run<T>(action: () => Promise<Result<T>>): Promise<boolean> {
    this.#reason.set(null);
    this.busy.set(true);
    try {
      const result = await action();
      if (!result.ok) this.#reason.set(result.reason);
      return result.ok;
    } finally {
      this.busy.set(false);
    }
  }
  protected async unlock(passphrase: string): Promise<void> {
    await this.#run(() => this.client.unlock(passphrase));
  }
  protected async addDevice(event: Event, form: HTMLFormElement): Promise<void> {
    event.preventDefault();
    const data = new FormData(form);
    const setupCode = String(data.get('code') ?? '');
    const server = serverOfSetupCode(setupCode);
    if (server === undefined) {
      this.#reason.set('invalid_code');
      return;
    }
    // Has to come first: Chrome only asks right after a click.
    if (!(await this.#page.allowServer(server))) {
      this.#reason.set('unreachable');
      return;
    }
    await this.#run(() =>
      this.client.addDevice({
        setupCode,
        passphrase: String(data.get('passphrase') ?? ''),
        deviceName: /Edg\//.test(navigator.userAgent) ? 'Edge extension' : 'Chrome extension',
      }),
    );
  }
  protected async save(draft: EntryDraft): Promise<void> {
    if (await this.#run(() => this.client.saveEntry(draft.vaultId, null, draft.content)))
      this.show('list');
  }
  protected async fill(id: string): Promise<void> {
    if (await this.#run(() => this.#page.fill(id))) window.close();
  }
  protected async openWeb(): Promise<void> {
    await this.#page.openWebApp(this.state().account?.server ?? '');
  }
}
