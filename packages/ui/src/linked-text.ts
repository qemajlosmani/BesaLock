import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { splitLinks } from '@besalock/core';
import { I18n } from './i18n.ts';

/** Plain text in which only http and https addresses can be clicked. Never read as HTML. */
@Component({
  selector: 'bl-linked-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block break-words' },
  template: `@for (part of parts(); track $index) {
    @if (part.href) {
      <a
        class="whitespace-pre-wrap text-accent underline"
        target="_blank"
        rel="noopener noreferrer"
        [href]="part.href"
        >{{ part.text }}<span class="sr-only"> ({{ i18n.t('note.link') }})</span></a
      >
    } @else {
      <span class="whitespace-pre-wrap">{{ part.text }}</span>
    }
  }`,
})
export class LinkedText {
  protected readonly i18n = inject(I18n);
  readonly text = input.required<string>();
  protected readonly parts = computed(() => splitLinks(this.text()));
}
