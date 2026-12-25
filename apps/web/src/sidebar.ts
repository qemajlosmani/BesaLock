import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PRODUCT_NAME } from '@besalock/client';
import { I18n, Icon, Tip } from '@besalock/ui';
import { DropTarget } from './drop-target.ts';
import { GroupActions } from './group-actions.ts';
import { GroupTree } from './group-tree.ts';
import { Layout } from './layout.ts';
import { Store } from './store.ts';
import { Tree } from './tree.ts';

/** The column beside the bar: the vaults with their groups. */
@Component({
  selector: 'bl-sidebar',
  imports: [DropTarget, GroupActions, GroupTree, Icon, RouterLink, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex min-h-0 flex-col' },
  styleUrl: './sidebar.scss',
  template: `
    <header class="px-4 pt-4 pb-3">
      <p class="truncate font-bold">{{ store.account()?.company || name }}</p>
      <p class="truncate text-xs text-muted">{{ host() }}</p>
    </header>
    <nav
      id="bl-menu"
      class="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
      [attr.aria-label]="i18n.t('nav.vaults')"
    >
      <h2 class="mt-1 mb-1 px-2.5 text-xs font-semibold text-muted">{{ i18n.t('nav.vaults') }}</h2>
      <ul>
        @for (vault of store.vaults(); track vault.id) {
          @let here = { vaultId: vault.id, groupId: null };
          @let active = place().vault === vault.id && place().group === null;
          @let grouped = tree.children(vault.id, null).length > 0;
          <li>
            <div class="item row" [class.active]="active" [blDrop]="here">
              @if (grouped) {
                <button
                  type="button"
                  class="turn"
                  [attr.aria-expanded]="tree.isOpen(here)"
                  [attr.aria-label]="i18n.t('group.inside', { name: vault.name })"
                  (click)="tree.setOpen(here, !tree.isOpen(here))"
                >
                  <bl-icon [name]="tree.isOpen(here) ? 'down' : 'right'" [size]="14" />
                </button>
              } @else if (store.groups().length > 0) {
                <span class="turn"></span>
              }
              <a
                class="target"
                (click)="layout.overview.set(false)"
                routerLink="/"
                [queryParams]="{ vault: vault.id }"
                [attr.aria-current]="active ? 'page' : null"
              >
                <bl-icon name="vault" [size]="18" />
                <span class="flex-1 truncate">{{ vault.name }}</span>
                <span
                  class="flex items-center gap-1 text-xs text-muted"
                  [blTip]="i18n.t('nav.members', { n: vault.members.length })"
                >
                  <bl-icon name="people" [size]="14" /><span aria-hidden="true">{{
                    vault.members.length
                  }}</span>
                  <span class="sr-only">{{
                    i18n.t('nav.members', { n: vault.members.length })
                  }}</span>
                </span>
              </a>
              @if (tree.mayChange(vault.id)) {
                <button
                  type="button"
                  class="more"
                  [blTip]="i18n.t('group.new')"
                  [attr.aria-label]="i18n.t('group.new.in', { name: vault.name })"
                  (click)="actions.open({ kind: 'create', vaultId: vault.id, parent: null })"
                >
                  <bl-icon name="folder-plus" [size]="16" />
                </button>
              }
            </div>
            @if (grouped && tree.isOpen(here)) {
              <bl-group-tree [vaultId]="vault.id" />
            }
          </li>
        }
        <li>
          <a class="item" routerLink="/people" fragment="vaults">
            <bl-icon name="all" [size]="18" /><span class="truncate">{{
              i18n.t('nav.all-vaults')
            }}</span>
          </a>
        </li>
      </ul>
    </nav>
    <p class="sr-only" role="status">{{ tree.said() }}</p>
    <bl-group-actions #actions />
    <p class="flex items-start gap-2 border-t border-line px-4 py-3 text-xs text-muted">
      <bl-icon name="shield" [size]="16" class="text-success" />{{ i18n.t('nav.encrypted') }}
    </p>
  `,
})
export class Sidebar {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected readonly layout = inject(Layout);
  protected readonly tree = inject(Tree);
  protected readonly place = this.tree.place;
  protected readonly name = PRODUCT_NAME;
  protected readonly host = computed(
    () => URL.parse(this.store.account()?.server ?? '')?.host ?? '',
  );
}
