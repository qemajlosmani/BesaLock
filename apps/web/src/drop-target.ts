import { computed, Directive, inject, input, type OnDestroy, signal } from '@angular/core';
import { Tree, type Target } from './tree.ts';

const OPEN_AFTER = 700;

/** A vault or group in the overview that takes entries and groups dragged onto it. */
@Directive({
  selector: '[blDrop]',
  host: {
    '[class.drop]': 'over() && allowed()',
    '(dragenter)': 'enter($event)',
    '(dragover)': 'enter($event)',
    '(dragleave)': 'leave($event)',
    '(drop)': 'drop($event)',
  },
})
export class DropTarget implements OnDestroy {
  readonly #tree = inject(Tree);
  readonly target = input.required<Target>({ alias: 'blDrop' });
  protected readonly over = signal(false);
  protected readonly allowed = computed(() => this.#tree.accepts(this.target()));
  #waiting: ReturnType<typeof setTimeout> | undefined;

  protected enter(event: Event): void {
    if (this.#tree.dragged() === null) return;
    if (this.allowed()) event.preventDefault();
    if (this.over()) return;
    this.over.set(true);
    // Staying on a closed group opens it.
    this.#waiting = setTimeout(() => {
      this.#tree.setOpen(this.target(), true);
    }, OPEN_AFTER);
  }
  protected leave(event: Event): void {
    const { currentTarget, relatedTarget } = event as DragEvent;
    if (relatedTarget instanceof Node && (currentTarget as Node).contains(relatedTarget)) return;
    this.#end();
  }
  protected async drop(event: Event): Promise<void> {
    if (!this.allowed()) return;
    event.preventDefault();
    this.#end();
    await this.#tree.drop(this.target());
  }
  #end(): void {
    this.over.set(false);
    clearTimeout(this.#waiting);
  }
  ngOnDestroy(): void {
    this.#end();
  }
}
