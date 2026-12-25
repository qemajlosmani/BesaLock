import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18n } from './i18n.ts';
import { Icon, type IconName } from './icon.ts';

/** The square in front of an entry with the first letter of its name. Only for the eyes. */
@Component({
  selector: 'bl-tile',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tile', '[class.tile-large]': 'large()', 'aria-hidden': 'true' },
  template: `@if (icon() ?? (letter() ? null : without()); as name) {
      <bl-icon [name]="name" [size]="large() ? 20 : 16" />
    } @else {
      {{ letter() }}
    }`,
})
export class Tile {
  readonly #i18n = inject(I18n);
  readonly name = input('');
  /** Shown instead of the letter. */
  readonly icon = input<IconName | null>(null);
  /** Shown as long as there is no name. */
  readonly without = input<IconName>('key');
  readonly large = input(false);
  protected readonly letter = computed(() =>
    ([...this.name().trim()][0] ?? '').toLocaleUpperCase(this.#i18n.locale()),
  );
}
