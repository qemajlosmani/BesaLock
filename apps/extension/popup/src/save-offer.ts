import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  linkedSignal,
  type OnDestroy,
  output,
  signal,
  viewChild,
  afterNextRender,
} from '@angular/core';
import { hostOf, type EntryView, type GroupView, type VaultView } from '@besalock/client';
import { Dropdown, I18n, Icon, Tip } from '@besalock/ui';
import type { Offer, SaveChoice } from '../../src/offer-rules.ts';
import { CURRENT_PAGE } from './page.ts';

/** This window can open under the mouse of somebody who is about to click or type. */
const CALM = 700;

/** Asks whether a login that was just typed on a website should be saved. */
@Component({
  selector: 'bl-save-offer',
  imports: [Dropdown, Icon, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="flex flex-col gap-3 px-4 pt-4" novalidate (submit)="answer($event)">
      <div class="flex items-start gap-3">
        <span class="icon-tile"><bl-icon name="key" [size]="20" /></span>
        <div class="min-w-0">
          <h2 #heading tabindex="-1" class="text-lg font-bold outline-none">
            {{ i18n.t(target() ? 'offer.update.title' : 'offer.title') }}
          </h2>
          <p class="text-sm break-words text-muted">
            {{ i18n.t('offer.text', { host: offer().host }) }}
          </p>
        </div>
      </div>
      @if (choices().length > 1) {
        <div>
          <label class="field-label" for="bl-offer-target">{{ i18n.t('offer.target') }}</label>
          <bl-dropdown
            fieldId="bl-offer-target"
            [choices]="choices()"
            [value]="target()?.id ?? ''"
            (changed)="entryId.set($event || null)"
          />
        </div>
      }
      @if (!target()) {
        <div>
          <label class="field-label" for="bl-offer-title">{{ i18n.t('entry.title') }}</label>
          <input
            id="bl-offer-title"
            class="input"
            autocomplete="off"
            maxlength="1000"
            [value]="title()"
            [attr.aria-invalid]="missing()"
            [attr.aria-describedby]="missing() ? 'bl-offer-error' : null"
            (input)="title.set($any($event.target).value)"
          />
          @if (missing()) {
            <p id="bl-offer-error" class="field-error">{{ i18n.t('entry.title.missing') }}</p>
          }
        </div>
        <div>
          <label class="field-label" for="bl-offer-url">{{ i18n.t('entry.url') }}</label>
          <input
            id="bl-offer-url"
            type="url"
            class="input"
            autocomplete="off"
            [value]="url()"
            (input)="url.set($any($event.target).value)"
          />
        </div>
        <div>
          <label class="field-label" for="bl-offer-name">{{ i18n.t('field.username') }}</label>
          <input
            id="bl-offer-name"
            class="input"
            autocomplete="off"
            spellcheck="false"
            maxlength="1000"
            [value]="username()"
            (input)="username.set($any($event.target).value)"
          />
        </div>
      }
      <div>
        <label class="field-label" for="bl-offer-password">{{ i18n.t('field.password') }}</label>
        <div class="field-box">
          <input
            id="bl-offer-password"
            class="input font-mono"
            readonly
            [value]="shown() ?? '••••••••••'"
          />
          <button
            type="button"
            class="field-action"
            [blTip]="
              i18n.t(shown() === null ? 'entry.show' : 'entry.hide', { name: passwordName() })
            "
            [attr.aria-label]="
              i18n.t(shown() === null ? 'entry.show' : 'entry.hide', { name: passwordName() })
            "
            (click)="toggle()"
          >
            <bl-icon [name]="shown() === null ? 'eye' : 'hidden'" />
          </button>
        </div>
        @if (target()) {
          <p class="field-hint">{{ i18n.t('offer.history') }}</p>
        }
      </div>
      @if (!target()) {
        @if (vaults().length > 1) {
          <div>
            <label class="field-label" for="bl-offer-vault">{{ i18n.t('entry.vault') }}</label>
            <bl-dropdown
              fieldId="bl-offer-vault"
              [choices]="places()"
              [value]="vaultId()"
              (changed)="vaultId.set($event); group.set('')"
            />
          </div>
        }
        @if (groupChoices().length > 1) {
          <div>
            <label class="field-label" for="bl-offer-group">{{ i18n.t('field.group') }}</label>
            <bl-dropdown
              fieldId="bl-offer-group"
              [choices]="groupChoices()"
              [value]="groupId()"
              (changed)="group.set($event)"
            />
          </div>
        }
      }
      <div class="sticky bottom-0 -mx-4 border-t border-line bg-surface px-4 pt-3 pb-1">
        <div class="flex gap-2">
          <button
            type="button"
            class="btn flex-1"
            [disabled]="!calm() || busy()"
            (click)="refused.emit('later')"
          >
            {{ i18n.t('offer.later') }}
          </button>
          <button
            type="submit"
            class="btn btn-primary flex-1"
            [disabled]="!calm() || busy()"
            [attr.aria-busy]="busy()"
          >
            {{ i18n.t(target() ? 'offer.update' : 'app.save') }}
          </button>
        </div>
        <button
          type="button"
          class="btn btn-ghost mt-1 w-full"
          [disabled]="!calm() || busy()"
          (click)="refused.emit('never')"
        >
          {{ i18n.t('offer.never') }}
        </button>
      </div>
    </form>
  `,
})
export class SaveOffer implements OnDestroy {
  protected readonly i18n = inject(I18n);
  readonly #page = inject(CURRENT_PAGE);
  readonly offer = input.required<Offer>();
  readonly entries = input.required<readonly EntryView[]>();
  /** Those the person may write to. */
  readonly vaults = input.required<readonly VaultView[]>();
  readonly groups = input.required<readonly GroupView[]>();
  readonly busy = input(false);
  readonly saved = output<SaveChoice>();
  readonly refused = output<'later' | 'never'>();
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  protected readonly calm = signal(false);
  protected readonly shown = signal<string | null>(null);
  readonly #tried = signal(false);
  protected readonly title = linkedSignal(() => this.offer().host.replace(/^www\./, ''));
  protected readonly url = linkedSignal(() => this.offer().origin);
  protected readonly username = linkedSignal(() => this.offer().username);
  protected readonly entryId = linkedSignal(() => this.offer().entryId);
  /** Every sync brings a new list. The choice of the person stays as long as the vault is there. */
  protected readonly vaultId = linkedSignal<readonly VaultView[], string>({
    source: this.vaults,
    computation: (vaults, before) =>
      vaults.some(({ id }) => id === before?.value) ? (before?.value ?? '') : (vaults[0]?.id ?? ''),
  });
  protected readonly group = signal('');
  /** A group that is gone, or belongs to another vault, counts as none. */
  protected readonly groupId = computed(() =>
    this.groupChoices().some(({ value }) => value === this.group()) ? this.group() : '',
  );
  protected readonly passwordName = computed(() => this.i18n.t('field.password'));
  protected readonly missing = computed(() => this.#tried() && this.title().trim() === '');

  /** Logins of exactly this host. The background script checks the choice again. */
  readonly #logins = computed(() =>
    this.entries().filter(
      ({ content, editable }) =>
        editable &&
        content.type === 'login' &&
        content.urls.some((url) => hostOf(url) === this.offer().host),
    ),
  );
  protected readonly target = computed(() => this.#logins().find((e) => e.id === this.entryId()));
  protected readonly choices = computed(() => [
    ...this.#logins().map((entry) => ({
      value: entry.id,
      label: [entry.content.title, this.nameOf(entry)].filter(Boolean).join(', '),
    })),
    { value: '', label: this.i18n.t('offer.new') },
  ]);
  protected readonly places = computed(() =>
    this.vaults().map(({ id, name }) => ({ value: id, label: name })),
  );
  protected readonly groupChoices = computed(() => [
    { value: '', label: this.i18n.t('move.top') },
    ...this.groups()
      .filter((group) => group.vaultId === this.vaultId())
      .map(({ id, path }) => ({ value: id, label: path.join(' / ') })),
  ]);
  #wait: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    afterNextRender(() => {
      // On the heading and not on a button: a key meant for the website must not answer.
      this.heading().nativeElement.focus();
      this.#start();
      document.addEventListener('visibilitychange', this.#start);
    });
  }
  /** The time only counts while this page can be seen. */
  readonly #start = () => {
    clearTimeout(this.#wait);
    this.calm.set(false);
    if (document.visibilityState === 'visible')
      this.#wait = setTimeout(() => {
        this.calm.set(true);
      }, CALM);
  };
  ngOnDestroy(): void {
    clearTimeout(this.#wait);
    document.removeEventListener('visibilitychange', this.#start);
  }

  protected nameOf({ content }: EntryView): string {
    return content.fields.find((field) => field.id === 'username')?.value ?? '';
  }
  protected async toggle(): Promise<void> {
    this.shown.set(
      this.shown() === null ? await this.#page.offeredPassword(this.offer().id) : null,
    );
  }
  protected answer(event: Event): void {
    event.preventDefault();
    this.#tried.set(true);
    const entryId = this.target()?.id ?? null;
    if (!this.calm() || !event.isTrusted || (entryId === null && this.missing())) return;
    this.saved.emit({
      id: this.offer().id,
      entryId,
      title: this.title(),
      url: this.url(),
      username: this.username(),
      vaultId: this.vaultId(),
      groupId: this.groupId() || null,
    });
  }
}
