import {
  ChangeDetectionStrategy,
  Component,
  type ElementRef,
  input,
  viewChild,
} from '@angular/core';
import { Icon } from './icon.ts';
import { Tip } from './tip.ts';

let nextId = 0;

/** Puts an open menu below its button, or above it, and always inside the window. */
export function placeMenu(menu: HTMLElement, button: HTMLElement, side: 'left' | 'right'): void {
  const at = button.getBoundingClientRect();
  const { width, height } = menu.getBoundingClientRect();
  const left = side === 'left' ? at.left : at.right - width;
  menu.style.left = `${Math.max(4, Math.min(left, innerWidth - width - 4))}px`;
  const below = at.bottom + 4 + height <= innerHeight;
  menu.style.top = `${below ? at.bottom + 4 : Math.max(4, at.top - height - 4)}px`;
}

/** Arrow keys go through a menu and start again at its end. */
export function stepMenu(menu: HTMLElement, event: Event, by: number): void {
  event.preventDefault();
  const items = [...menu.querySelectorAll<HTMLElement>('button:enabled')];
  const at = items.indexOf(document.activeElement as HTMLElement);
  items.at(at < 0 ? (by > 0 ? 0 : -1) : (at + by) % items.length)?.focus();
}

/** A button with three dots, and behind it what is needed less often. */
@Component({
  selector: 'bl-menu-button',
  imports: [Icon, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex' },
  styles: `
    .menu {
      position: fixed;
      inset: auto;
      margin: 0;
    }
  `,
  template: `<button
      #button
      type="button"
      class="btn px-2.5"
      [attr.popovertarget]="id"
      [blTip]="label()"
      [attr.aria-label]="label()"
    >
      <bl-icon name="more" />
    </button>
    <div
      #menu
      popover
      tabindex="-1"
      class="menu"
      [id]="id"
      (toggle)="opened($event)"
      (click)="menu.hidePopover()"
      (keydown.arrowdown)="step($event, 1)"
      (keydown.arrowup)="step($event, -1)"
    >
      <ng-content />
    </div>`,
})
export class MenuButton {
  readonly label = input.required<string>();
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');
  private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');
  protected readonly id = `bl-menu-${nextId++}`;

  protected opened(event: Event): void {
    if ((event as ToggleEvent).newState !== 'open') return;
    const menu = this.menu().nativeElement;
    placeMenu(menu, this.button().nativeElement, 'right');
    menu.querySelector<HTMLElement>('button:enabled')?.focus();
  }
  protected step(event: Event, by: number): void {
    stepMenu(this.menu().nativeElement, event, by);
  }
}
