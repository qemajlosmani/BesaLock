import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Card, I18n, PageHead } from '@besalock/ui';
import { HelpLink } from '../help-link.ts';
import { Store } from '../store.ts';
import { Leaks } from './leaks.ts';

/** How things stand, in numbers. The entries behind them are listed in the password review. */
@Component({
  selector: 'bl-security',
  imports: [Card, HelpLink, Leaks, PageHead, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page' },
  template: `<bl-page-head
      [heading]="i18n.t('nav.security')"
      [text]="i18n.t('security.checked', { n: report().checked })"
    >
      <bl-help-link topic="review" />
    </bl-page-head>
    <div class="page-body">
      <bl-card [heading]="i18n.t('security.reasons')" [flush]="true">
        <ul class="divide-y divide-line">
          @for (row of rows(); track row.kind) {
            <li class="flex items-center gap-4 px-4 py-4">
              <span
                class="w-10 flex-none text-center text-2xl font-bold"
                [class.text-danger]="row.count && row.kind === 'leaked'"
                [class.text-warning]="row.count && (row.kind === 'weak' || row.kind === 'reused')"
                [class.text-muted]="!row.count"
                >{{ row.count ?? '–' }}</span
              >
              <div class="min-w-0 flex-1">
                <h3 class="font-semibold">{{ i18n.t(titleKey(row.kind)) }}</h3>
                <p class="text-sm text-muted">{{ row.text }}</p>
              </div>
              @if (row.count) {
                <a
                  class="btn"
                  routerLink="/"
                  [queryParams]="{ view: 'review', kind: row.kind }"
                  [attr.aria-label]="i18n.t('security.show') + ': ' + i18n.t(titleKey(row.kind))"
                  >{{ i18n.t('security.show') }}</a
                >
              }
            </li>
          }
        </ul>
        <p class="border-t border-line px-4 py-3 text-sm text-muted">
          {{ i18n.t('security.intro') }}
        </p>
      </bl-card>
      <bl-card [heading]="i18n.t('leaks.title')"><bl-leaks /></bl-card>
    </div>`,
})
export class Security {
  protected readonly i18n = inject(I18n);
  readonly #store = inject(Store);
  protected readonly report = this.#store.report;
  protected readonly rows = computed(() => {
    const { leaked, weak, reused, old } = this.report();
    const check = this.#store.leakCheck();
    const asked = check.on && check.open === 0;
    const row = (kind: 'weak' | 'reused' | 'old', count: number) => ({
      kind,
      count,
      text: this.i18n.t(`security.${kind}.text`),
    });
    return [
      {
        kind: 'leaked' as const,
        // Not asked is not the same as nothing found.
        count: leaked.length > 0 || asked ? leaked.length : null,
        text: this.i18n.t(
          leaked.length > 0
            ? 'security.leaked.text'
            : !check.on
              ? 'leaks.off'
              : asked
                ? 'leaks.none'
                : 'leaks.unknown',
        ),
      },
      row('weak', weak.length),
      row('reused', reused.flat().length),
      row('old', old.length),
    ];
  });
  protected titleKey(kind: 'leaked' | 'weak' | 'reused' | 'old') {
    return `security.${kind}` as const;
  }
}
