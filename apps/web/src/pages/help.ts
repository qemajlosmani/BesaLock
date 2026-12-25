import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { I18n, PageHead, type TopicId } from '@besalock/ui';
import { Help, isTopic } from '@besalock/ui/help';

@Component({
  selector: 'bl-help-page',
  imports: [Help, PageHead],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page page-wide' },
  template: `<bl-page-head [heading]="i18n.t('nav.help')" [text]="i18n.t('help.subtitle')" />
    <div class="page-body">
      <bl-help [topic]="shown()" (chosen)="open($event)" />
    </div>`,
})
export class HelpPage {
  protected readonly i18n = inject(I18n);
  readonly #router = inject(Router);
  /** From the address, see app.routes.ts. */
  readonly topic = input<string>();
  protected readonly shown = computed(() => {
    const topic = this.topic();
    return isTopic(topic) ? topic : null;
  });

  protected async open(topic: TopicId | null): Promise<void> {
    await this.#router.navigate(['/help'], { queryParams: { topic } });
  }
}
