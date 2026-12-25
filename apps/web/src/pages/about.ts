import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PRODUCT_NAME, VERSION } from '@besalock/client';
import { Card, I18n, Logo } from '@besalock/ui';
import { HelpLink } from '../help-link.ts';
import { SettingsPage } from './settings-page.ts';

@Component({
  selector: 'bl-about',
  imports: [Card, HelpLink, Logo, SettingsPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<bl-settings-page
    [heading]="i18n.t('nav.about')"
    [text]="i18n.t('settings.text.about')"
  >
    <bl-card [level]="3" [heading]="name">
      <div class="flex items-center gap-4">
        <bl-logo [size]="56" />
        <p>{{ i18n.t('about.version', { version }) }}</p>
      </div>
    </bl-card>
    <bl-card [level]="3" [heading]="i18n.t('about.licences.title')">
      <p class="mb-3">{{ i18n.t('about.licences') }}</p>
      <a class="btn" href="/licences.txt" target="_blank" rel="noopener">{{
        i18n.t('about.licences.show')
      }}</a>
    </bl-card>
    <bl-card [level]="3" [heading]="i18n.t('about.review.title')"
      ><bl-help-link topic="privacy" />
      <p>{{ i18n.t('about.review') }}</p></bl-card
    >
  </bl-settings-page>`,
})
export class About {
  protected readonly i18n = inject(I18n);
  protected readonly name = PRODUCT_NAME;
  protected readonly version = VERSION;
}
