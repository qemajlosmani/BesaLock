import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Card, Generator, I18n, PageHead } from '@besalock/ui';
import { HelpLink } from '../help-link.ts';

@Component({
  selector: 'bl-generator-page',
  imports: [Card, HelpLink, Generator, PageHead],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page' },
  template: `<bl-page-head
      [heading]="i18n.t('nav.generator')"
      [text]="i18n.t('generator.subtitle')"
    >
      <bl-help-link topic="generator" />
    </bl-page-head>
    <div class="page-body">
      <bl-card [heading]="i18n.t('generator.title')"><bl-generator /></bl-card>
      <bl-card [heading]="i18n.t('generator.tips')">
        <ul class="flex list-disc flex-col gap-2 pl-4">
          @for (tip of tips; track tip) {
            <li>{{ i18n.t(tip) }}</li>
          }
        </ul>
      </bl-card>
    </div>`,
})
export class GeneratorPage {
  protected readonly i18n = inject(I18n);
  protected readonly tips = [
    'generator.tip.once',
    'generator.tip.length',
    'generator.tip.type',
  ] as const;
}
