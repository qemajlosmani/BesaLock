import { ChangeDetectionStrategy, Component, inject, resource } from '@angular/core';
import { Card, Empty, I18n, Icon } from '@besalock/ui';
import { HelpLink } from '../help-link.ts';
import { Store } from '../store.ts';
import { SettingsPage } from './settings-page.ts';

@Component({
  selector: 'bl-devices',
  imports: [Card, HelpLink, Empty, Icon, SettingsPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<bl-settings-page
    [heading]="i18n.t('nav.devices')"
    [text]="i18n.t('settings.text.devices')"
  >
    @if (store.error()) {
      <p class="notice notice-danger" role="alert">{{ store.error() }}</p>
    }
    <bl-card [level]="3" [heading]="i18n.t('devices.title')" [flush]="true">
      <bl-help-link topic="devices" />
      <ul class="divide-y divide-line">
        @for (device of devices.value(); track device.id) {
          <li class="row-pad flex items-center gap-3 py-3 pr-4!">
            <bl-icon name="device" class="text-muted" />
            <span class="min-w-0 flex-1">
              <span class="block font-semibold">{{ device.name }}</span>
              <span class="text-sm text-muted">{{
                device.current
                  ? i18n.t('devices.current')
                  : i18n.t('devices.seen', { date: i18n.date(device.lastSeenAt) })
              }}</span>
            </span>
            @if (!device.current) {
              <button
                type="button"
                class="btn"
                [attr.aria-label]="i18n.t('devices.sign-out.name', { name: device.name })"
                (click)="signOut(device.id)"
              >
                {{ i18n.t('devices.sign-out') }}
              </button>
            }
          </li>
        }
      </ul></bl-card
    >
    <bl-card [level]="3" [heading]="i18n.t('activity.title')" [flush]="true">
      @if (activity.value()?.length) {
        <ul class="divide-y divide-line">
          @for (row of activity.value(); track row.id) {
            <li class="flex flex-wrap items-baseline gap-x-4 px-4 py-2.5">
              <span class="min-w-0 flex-1 basis-56">
                <span class="block font-medium">{{
                  i18n.lookup('activity.' + row.action, 'activity.unknown')
                }}</span>
                <span class="block text-sm break-words text-muted"
                  >{{ store.personName(row.actorId)
                  }}{{ row.vaultId ? ' · ' + store.vaultName(row.vaultId) : '' }}</span
                >
              </span>
              <span class="text-sm whitespace-nowrap text-muted tabular-nums">{{
                i18n.date(row.at)
              }}</span>
            </li>
          }
        </ul>
      } @else {
        <bl-empty [compact]="true" icon="device" [text]="i18n.t('activity.none')" />
      }
    </bl-card>
  </bl-settings-page>`,
})
export class Devices {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected readonly devices = resource({
    loader: async () => (await this.store.run((c) => c.devices()))?.value ?? [],
  });
  protected readonly activity = resource({
    loader: async () => (await this.store.run((c) => c.activity()))?.value ?? [],
  });
  protected async signOut(id: string): Promise<void> {
    await this.store.run((c) => c.signOutDevice(id));
    this.devices.reload();
  }
}
