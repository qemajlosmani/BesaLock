import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { I18n, LeakCheck } from '@besalock/ui';
import { Store } from '../store.ts';

/** The check for leaked passwords, in the settings and on the security page. */
@Component({
  selector: 'bl-leaks',
  imports: [LeakCheck],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<bl-leak-check
    [check]="store.leakCheck()"
    [error]="failed() ? i18n.t('error.leak_check_failed') : ''"
    (switched)="switch($event)"
    (started)="start()"
  />`,
})
export class Leaks {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected readonly failed = signal(false);

  protected async switch(on: boolean): Promise<void> {
    this.failed.set(false);
    await this.store.client.setLeakCheck(on);
  }
  /** Beside everything else: nobody has to wait for it. */
  protected async start(): Promise<void> {
    this.failed.set(false);
    const checked = await this.store.client.checkLeaks();
    this.failed.set(!checked.ok && checked.reason === 'leak_check_failed');
  }
}
