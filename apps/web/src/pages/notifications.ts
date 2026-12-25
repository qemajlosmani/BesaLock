import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { FailReason } from '@besalock/client';
import { Empty, I18n, Icon, PageHead } from '@besalock/ui';
import { Store } from '../store.ts';

@Component({
  selector: 'bl-notifications',
  imports: [Empty, Icon, PageHead, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page' },
  template: `<bl-page-head
      [heading]="i18n.t('nav.notifications')"
      [text]="i18n.t('notices.subtitle')"
    />
    <div class="page-body">
      <ul class="card-box divide-y divide-line empty:hidden">
        @for (warning of store.warnings(); track $index) {
          <li class="flex items-center gap-3 px-4 py-3.5 text-danger">
            <bl-icon name="warning" />
            <span class="flex-1">{{ i18n.t(errorKey(warning.code)) }}</span>
          </li>
        }
        @if (store.kitNotice(); as notice) {
          <li class="flex items-center gap-3 px-4 py-3.5">
            <bl-icon name="lifebuoy" class="text-warning" />
            <span class="min-w-0 flex-1">{{ i18n.t(notice) }}</span>
            <a class="btn" routerLink="/recovery-kit">{{ i18n.t('kit.open') }}</a>
          </li>
        }
        @for (person of store.waiting(); track person.id) {
          <li class="flex items-center gap-3 px-4 py-3.5">
            <bl-icon name="people" class="text-accent" />
            <span class="min-w-0 flex-1 break-words">{{
              i18n.t('notices.people', { email: person.email })
            }}</span>
            <a class="btn" routerLink="/people">{{ i18n.t('notices.people.open') }}</a>
          </li>
        }
        @if (!store.online()) {
          <li class="flex items-center gap-3 px-4 py-3.5">
            <bl-icon name="warning" class="text-muted" />{{ i18n.t('notices.offline') }}
          </li>
        }
        @if (store.toReview().size > 0) {
          <li class="flex items-center gap-3 px-4 py-3.5">
            <bl-icon name="select" class="text-warning" />
            <span class="flex-1">{{ i18n.t('notices.review', { n: store.toReview().size }) }}</span>
            <a class="btn" routerLink="/" [queryParams]="{ view: 'review' }">{{
              i18n.t('notices.review.open')
            }}</a>
          </li>
        }
      </ul>
      @if (nothing()) {
        <bl-empty icon="bell" [text]="i18n.t('notices.none')" />
      }
    </div>`,
})
export class Notifications {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected errorKey(code: FailReason) {
    return `error.${code}` as const;
  }
  protected nothing(): boolean {
    const { waiting, warnings, toReview, online, kitNotice } = this.store;
    return (
      kitNotice() === null &&
      online() &&
      waiting().length + warnings().length + toReview().size === 0
    );
  }
}
