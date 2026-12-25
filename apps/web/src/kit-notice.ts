import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, Icon } from '@besalock/ui';
import { Store } from './store.ts';

/** A line above everything, as long as something about the recovery kit needs attention. */
@Component({
  selector: 'bl-kit-notice',
  imports: [Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'contents' },
  template: `@if (store.kitNotice(); as notice) {
    <div
      class="flex flex-wrap items-center gap-3 border-b border-line bg-raised px-4 py-2"
      role="status"
    >
      <bl-icon name="lifebuoy" class="text-warning" />
      <p class="min-w-0 flex-1 basis-60">{{ i18n.t(notice) }}</p>
      <a class="btn" routerLink="/recovery-kit">{{ i18n.t('kit.open') }}</a>
      @if (store.kit().notice !== 'unsure') {
        <button type="button" class="btn btn-ghost" (click)="store.closeKitNotice()">
          {{ i18n.t('app.dismiss') }}
        </button>
      }
    </div>
  }`,
})
export class KitNotice {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
}
