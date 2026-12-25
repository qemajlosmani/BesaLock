import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, Icon, Tip, type TopicId } from '@besalock/ui';

/** The question mark beside a heading. It opens the matching topic of the help. */
@Component({
  selector: 'bl-help-link',
  imports: [Icon, RouterLink, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex flex-none align-middle' },
  template: `<a
    class="btn-icon"
    routerLink="/help"
    [queryParams]="{ topic: topic() }"
    [blTip]="name()"
    [attr.aria-label]="name()"
    ><bl-icon name="help" [size]="18"
  /></a>`,
})
export class HelpLink {
  readonly topic = input.required<TopicId>();
  readonly #i18n = inject(I18n);
  protected readonly name = computed(() =>
    this.#i18n.t('help.about', { name: this.#i18n.t(`help.${this.topic()}`) }),
  );
}
