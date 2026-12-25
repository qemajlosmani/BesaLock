import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { GroupView } from '@besalock/client';
import { I18n, Icon, startDrag, Tip } from '@besalock/ui';
import { DropTarget } from './drop-target.ts';
import { Layout } from './layout.ts';
import { Tree } from './tree.ts';

/** The groups below a vault or another group. Calls itself for every open group. */
@Component({
  selector: 'bl-group-tree',
  imports: [DropTarget, Icon, RouterLink, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  styleUrl: './sidebar.scss',
  template: `<ul>
    @for (group of tree.children(vaultId(), parentId()); track group.id) {
      @let inner = tree.children(vaultId(), group.id);
      @let here = { vaultId: vaultId(), groupId: group.id };
      @let active = tree.place().group === group.id;
      <li>
        <div
          class="item row"
          [style.--depth]="group.depth"
          [class.active]="active"
          [class.moving]="lifted() === group.id"
          [attr.draggable]="tree.mayChange(vaultId()) ? 'true' : null"
          [blDrop]="here"
          (dragstart)="lift($event, group)"
          (dragend)="put()"
        >
          @if (inner.length > 0) {
            <button
              type="button"
              class="turn"
              [attr.aria-expanded]="tree.isOpen(here)"
              [attr.aria-label]="i18n.t('group.inside', { name: group.name })"
              (click)="tree.setOpen(here, !tree.isOpen(here))"
            >
              <bl-icon [name]="tree.isOpen(here) ? 'down' : 'right'" [size]="14" />
            </button>
          } @else {
            <span class="turn"></span>
          }
          <a
            class="target"
            draggable="false"
            routerLink="/"
            [queryParams]="{ vault: vaultId(), group: group.id }"
            [attr.aria-current]="active ? 'page' : null"
            (click)="layout.overview.set(false)"
          >
            <bl-icon
              [name]="inner.length > 0 && tree.isOpen(here) ? 'folder-open' : 'folder'"
              [size]="18"
            />
            <span class="flex-1 truncate">{{ group.name }}</span>
            <span class="count" aria-hidden="true">{{ tree.counts().get(group.id) }}</span>
            <span class="sr-only">{{
              i18n.t('entries.count', { n: tree.counts().get(group.id) ?? 0 })
            }}</span>
          </a>
          @if (tree.mayChange(vaultId())) {
            <button
              type="button"
              class="more"
              popovertarget="bl-group-menu"
              [blTip]="i18n.t('group.actions.short')"
              [attr.aria-label]="i18n.t('group.actions', { name: group.name })"
              (click)="tree.openMenu(group, $event)"
            >
              <bl-icon name="more" [size]="16" />
            </button>
          }
        </div>
        @if (inner.length > 0 && tree.isOpen(here)) {
          <bl-group-tree [vaultId]="vaultId()" [parentId]="group.id" />
        }
      </li>
    }
  </ul>`,
})
export class GroupTree {
  protected readonly i18n = inject(I18n);
  protected readonly tree = inject(Tree);
  protected readonly layout = inject(Layout);
  readonly vaultId = input.required<string>();
  readonly parentId = input<string | null>(null);
  protected readonly lifted = signal<string | null>(null);

  protected lift(event: DragEvent, group: GroupView): void {
    startDrag(event);
    this.lifted.set(group.id);
    this.tree.dragged.set({ kind: 'group', group });
  }
  protected put(): void {
    this.lifted.set(null);
    this.tree.dragged.set(null);
  }
}
