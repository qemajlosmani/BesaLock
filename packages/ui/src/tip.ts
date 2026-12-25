import { Directive, ElementRef, inject, input, type OnDestroy } from '@angular/core';

/**
 * Short name of an icon button, shown on hover and keyboard focus. Only for the eyes: the button
 * carries the same text as its aria-label.
 */
@Directive({
  selector: '[blTip]',
  host: {
    '(mouseenter)': 'show()',
    '(mouseleave)': 'hide()',
    '(focus)': 'focused()',
    '(blur)': 'hide()',
    '(click)': 'hide()',
    '(document:keydown.escape)': 'hide()',
  },
})
export class Tip implements OnDestroy {
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly text = input.required<string>({ alias: 'blTip' });
  #tip: HTMLElement | null = null;

  protected show(): void {
    if (this.#tip !== null || this.text() === '') return;
    const tip = document.createElement('div');
    tip.className = 'bl-tip';
    tip.popover = 'manual';
    tip.ariaHidden = 'true';
    tip.textContent = this.text();
    document.body.append(tip);
    tip.showPopover?.();
    this.#tip = tip;
    const host = this.#host.getBoundingClientRect();
    const { width, height } = tip.getBoundingClientRect();
    const left = host.left + (host.width - width) / 2;
    const below = host.bottom + 6 + height <= innerHeight;
    tip.style.left = `${Math.max(4, Math.min(left, innerWidth - width - 4))}px`;
    tip.style.top = `${below ? host.bottom + 6 : host.top - height - 6}px`;
  }
  protected focused(): void {
    // A closing menu gives the focus back while the browser is still busy with it, and then no
    // tip may open. Afterwards the focus can be somewhere else already.
    setTimeout(() => {
      if (this.#host.matches(':focus-visible')) this.show();
    });
  }
  protected hide(): void {
    this.#tip?.remove();
    this.#tip = null;
  }
  ngOnDestroy(): void {
    this.hide();
  }
}
