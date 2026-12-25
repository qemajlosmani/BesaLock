import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { I18n } from '@besalock/ui';

/** The frame of the settings: all sections on the left, the chosen one on the right. */
@Component({
  selector: 'bl-settings-page',
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'settings-page' },
  template: `<div class="settings-frame">
    <h1 class="page-head-title">{{ i18n.t('nav.settings') }}</h1>
    <p class="page-head-text">{{ i18n.t('settings.subtitle') }}</p>
    <div class="settings-columns">
      <nav class="settings-list" [attr.aria-label]="i18n.t('nav.settings')">
        @for (page of pages; track page.path) {
          <a [routerLink]="page.path" routerLinkActive="active" ariaCurrentWhenActive="page">{{
            i18n.t(page.label)
          }}</a>
        }
      </nav>
      <div class="settings-main">
        <div>
          <h2 class="text-lg font-bold">{{ heading() }}</h2>
          <p class="page-head-text">{{ text() }}</p>
        </div>
        <ng-content />
      </div>
    </div>
  </div>`,
})
export class SettingsPage {
  protected readonly i18n = inject(I18n);
  readonly heading = input.required<string>();
  readonly text = input.required<string>();
  protected readonly pages = [
    { path: '/settings', label: 'nav.general' },
    { path: '/devices', label: 'nav.devices' },
    { path: '/transfer', label: 'nav.transfer' },
    { path: '/recovery-kit', label: 'nav.kit' },
    { path: '/about', label: 'nav.about' },
  ] as const;
}
