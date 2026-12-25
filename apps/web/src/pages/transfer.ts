import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MAX_IMPORT, type ImportReport } from '@besalock/client';
import { Card, Dropdown, I18n, Reveal } from '@besalock/ui';
import { HelpLink } from '../help-link.ts';
import { Store } from '../store.ts';
import { SettingsPage } from './settings-page.ts';
import { PassphraseFields } from './passphrase-fields.ts';

@Component({
  selector: 'bl-transfer',
  imports: [Card, HelpLink, Dropdown, PassphraseFields, SettingsPage, Reveal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    .file:focus-within {
      border-color: var(--bl-accent);
      outline: 1px solid var(--bl-accent);
    }
  `,
  template: `<bl-settings-page
    [heading]="i18n.t('nav.transfer')"
    [text]="i18n.t('settings.text.transfer')"
  >
    <bl-card [level]="3" [heading]="i18n.t('transfer.import')">
      <bl-help-link topic="import" />
      <form class="flex flex-col gap-4" (submit)="start($event)">
        <p>{{ i18n.t('transfer.import.text') }}</p>
        <div>
          <label class="field-label" for="bl-into">{{ i18n.t('transfer.into') }}</label>
          <bl-dropdown
            fieldId="bl-into"
            [choices]="vaults()"
            [value]="vaultId()"
            (changed)="chooseVault($event)"
          />
        </div>
        <div>
          <label class="field-label" for="bl-file">{{ i18n.t('transfer.file') }}</label>
          <!-- The browser's own field speaks the language of the browser, not of BesaLock. -->
          <label class="file input flex cursor-pointer items-center gap-3">
            <input
              id="bl-file"
              type="file"
              class="input sr-only!"
              accept=".json,.csv,.xml,.txt,.besalock"
              (change)="choose($any($event.target))"
            />
            <span class="badge" aria-hidden="true">{{ i18n.t('transfer.choose') }}</span>
            <span class="truncate" [class.text-muted]="fileName() === ''">{{
              fileName() || i18n.t('transfer.no-file')
            }}</span>
          </label>
        </div>
        @if (encrypted()) {
          <div>
            <label class="field-label" for="bl-file-passphrase">{{
              i18n.t('transfer.export.passphrase')
            }}</label>
            <div class="flex gap-2">
              <div class="field-box">
                <input
                  #secret
                  id="bl-file-passphrase"
                  type="password"
                  class="input"
                  autocomplete="off"
                  (keydown.enter)="$event.preventDefault(); open(secret.value)"
                /><bl-reveal [field]="secret" [name]="i18n.t('form.passphrase')" />
              </div>
              <button
                type="button"
                class="btn"
                [disabled]="store.busy()"
                (click)="open(secret.value)"
              >
                {{ i18n.t('app.continue') }}
              </button>
            </div>
          </div>
        }
        @if (report(); as found) {
          <div role="status">
            <p>
              {{ i18n.t(done() ? 'transfer.done' : 'transfer.preview', { n: found.entries }) }}
            </p>
            @if (found.groups > 0) {
              <p>
                {{
                  i18n.t(done() ? 'transfer.groups.done' : 'transfer.groups', {
                    n: found.groups,
                  })
                }}
              </p>
            }
            @if (found.present > 0) {
              <p class="text-muted">{{ i18n.t('transfer.present', { n: found.present }) }}</p>
            }
            @if (found.skipped > 0) {
              <p class="text-danger">{{ i18n.t('transfer.skipped', { n: found.skipped }) }}</p>
            }
          </div>
        }
        @if (store.error() && part() === 'import') {
          <p class="notice notice-danger" role="alert">{{ store.error() }}</p>
        }
        @if (report(); as found) {
          @if (!done() && found.entries > 0) {
            <button
              type="submit"
              class="btn btn-primary self-start"
              [disabled]="store.busy()"
              [attr.aria-busy]="store.busy()"
            >
              {{
                store.busy()
                  ? i18n.t('app.working')
                  : i18n.t('transfer.start', { n: found.entries })
              }}
            </button>
          }
        }
      </form></bl-card
    >
    <bl-card [level]="3" [heading]="i18n.t('transfer.export')">
      <bl-help-link topic="export" />
      <form class="flex flex-col gap-4" (submit)="save($event)">
        <p>{{ i18n.t('transfer.export.text') }}</p>
        <bl-passphrase-fields [(value)]="exportPassphrase" />
        @if (store.error() && part() === 'export') {
          <p class="notice notice-danger" role="alert">{{ store.error() }}</p>
        }
        <button
          type="submit"
          class="btn btn-primary self-start"
          [disabled]="store.busy() || exportPassphrase() === ''"
        >
          {{ i18n.t('transfer.export.start') }}
        </button>
      </form></bl-card
    >
  </bl-settings-page>`,
})
export class Transfer {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  readonly #chosen = signal<string | null>(null);
  protected readonly vaultId = computed(
    () => this.#chosen() ?? this.store.writableVaults()[0]?.id ?? '',
  );
  protected readonly vaults = computed(() =>
    this.store.writableVaults().map(({ id, name }) => ({ value: id, label: name })),
  );
  protected readonly fileName = signal('');
  protected readonly report = signal<ImportReport | null>(null);
  protected readonly done = signal(false);
  protected readonly encrypted = signal(false);
  protected readonly part = signal<'import' | 'export'>('import');
  protected readonly exportPassphrase = signal('');
  #file: Uint8Array | null = null;
  #passphrase = '';

  constructor() {
    this.store.clearError();
  }

  protected chooseVault(id: string): void {
    this.#chosen.set(id);
    void this.#preview();
  }
  protected async choose(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    this.fileName.set(file?.name ?? '');
    this.#passphrase = '';
    this.encrypted.set(false);
    // One byte more than allowed is enough for the client to refuse the file.
    this.#file = file ? new Uint8Array(await file.slice(0, MAX_IMPORT + 1).arrayBuffer()) : null;
    await this.#preview();
  }
  protected async open(passphrase: string): Promise<void> {
    this.#passphrase = passphrase;
    await this.#preview();
  }
  async #preview(): Promise<void> {
    this.part.set('import');
    this.done.set(false);
    this.report.set(null);
    const file = this.#file;
    if (file === null) return;
    const found = await this.store.run(async (client) => {
      const result = await client.previewImport(this.vaultId(), file, this.#passphrase);
      if (!result.ok && result.reason === 'file_locked') this.encrypted.set(true);
      return result;
    });
    this.report.set(found?.value ?? null);
  }
  protected async start(event: Event): Promise<void> {
    event.preventDefault();
    const file = this.#file;
    if (file === null || this.report() === null || this.done()) return;
    const saved = await this.store.run((c) => c.importFile(this.vaultId(), file, this.#passphrase));
    if (saved === null) return;
    this.report.set(saved.value);
    this.done.set(true);
    this.#file = null;
    this.#passphrase = '';
  }
  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    this.part.set('export');
    const saved = await this.store.run((client) => client.exportFile(this.exportPassphrase()));
    if (saved === null) return;
    const url = URL.createObjectURL(new Blob([new Uint8Array(saved.value)]));
    const link = document.createElement('a');
    link.href = url;
    link.download = `besalock-${new Date().toISOString().slice(0, 10)}.besalock`;
    link.click();
    URL.revokeObjectURL(url);
  }
}
