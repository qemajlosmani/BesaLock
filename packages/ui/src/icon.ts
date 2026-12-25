import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { PATHS } from './icon-paths.ts';

export type IconName = keyof typeof PATHS;

@Component({
  selector: 'bl-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex flex-none', 'aria-hidden': 'true' },
  template: `<svg
    [attr.width]="size()"
    [attr.height]="size()"
    viewBox="0 0 24 24"
    [attr.fill]="name() === 'starred' ? 'currentColor' : 'none'"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path [attr.d]="path()" />
  </svg>`,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly size = input(17.6);
  protected readonly path = computed(() => PATHS[this.name()]);
}
