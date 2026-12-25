import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon, type IconName } from './icon.ts';

/** Quiet picture and text for a place without content. Actions go inside the element. */
@Component({
  selector: 'bl-empty',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'empty', '[class.empty-compact]': 'compact()' },
  template: `<span class="empty-disc"
      ><bl-icon [name]="icon()" [size]="compact() ? 28 : 52"
    /></span>
    @if (heading()) {
      <p class="mb-1 text-[0.9375rem] font-semibold">{{ heading() }}</p>
    }
    <p class="max-w-[46ch] text-muted">{{ text() }}</p>
    <div class="empty-actions"><ng-content /></div>`,
})
export class Empty {
  readonly icon = input.required<IconName>();
  readonly heading = input('');
  readonly text = input.required<string>();
  readonly compact = input(false);
}
