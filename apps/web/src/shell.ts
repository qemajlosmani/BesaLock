import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { I18n, Icon, Logo, type IconName, type MessageKey } from '@besalock/ui';
import { AutoLock } from './auto-lock.ts';
import { Layout } from './layout.ts';
import { Preferences } from './preferences.ts';
import { Sidebar } from './sidebar.ts';
import { Store } from './store.ts';
import { Tree } from './tree.ts';

interface Area {
  icon: IconName;
  label: MessageKey;
  /** Null: opens and closes the column with the vaults. */
  path: string | null;
  view?: string;
  count?: () => number;
  /** Worth a look, but nothing is wrong. */
  mild?: true;
  /** Has a place of its own in the bar of a phone. The others are behind "More". */
  first?: true;
}
/** Pages that belong to the settings. */
const SETTINGS = ['/settings', '/devices', '/transfer', '/recovery-kit', '/about'];

/** Frame around every page once unlocked: the bar with the areas, the vaults, and the page. */
@Component({
  selector: 'bl-shell',
  imports: [Icon, Logo, RouterLink, RouterOutlet, Sidebar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-h-0 flex-1' },
  styleUrl: './shell.scss',
  template: `
    <a
      href="#bl-page"
      class="btn sr-only focus:not-sr-only focus:absolute focus:z-20"
      (click)="skip($event, page)"
      >{{ i18n.t('app.skip') }}</a
    >
    <div class="frame" [class.overview]="layout.narrow() && vaultsShown()">
      <nav class="bar" [attr.aria-label]="i18n.t('nav.main')">
        <bl-logo class="sign" [size]="36" />
        <ul class="areas">
          @for (area of inBar(); track area.label) {
            <li>
              @if (area.path === null) {
                <button
                  type="button"
                  class="tool"
                  [class.active]="isActive(area)"
                  [attr.aria-expanded]="vaultsShown()"
                  (click)="turnVaults()"
                >
                  <bl-icon [name]="area.icon" [size]="20" />
                  <span class="name">{{ i18n.t(area.label) }}</span>
                </button>
              } @else {
                <a
                  class="tool"
                  [routerLink]="area.path"
                  [queryParams]="area.view ? { view: area.view } : {}"
                  [class.active]="isActive(area)"
                  [attr.aria-current]="isActive(area) ? 'page' : null"
                  (click)="layout.overview.set(false)"
                >
                  <bl-icon [name]="area.icon" [size]="20" />
                  <span class="name">{{ i18n.t(area.label) }}</span>
                  @if (area.count?.(); as n) {
                    <span class="count" [class.mild]="area.mild">{{ n }}</span>
                  }
                </a>
              }
            </li>
          }
          @if (layout.narrow()) {
            <li>
              <button
                type="button"
                class="tool"
                popovertarget="bl-more"
                [class.active]="moreIsActive()"
              >
                <bl-icon name="more" [size]="20" />
                <span class="name">{{ i18n.t('nav.more') }}</span>
                @if (notices(); as n) {
                  <span class="count">{{ n }}</span>
                }
              </button>
            </li>
          }
        </ul>
        @if (!layout.narrow()) {
          <ul class="always">
            <li>
              <button type="button" class="tool" (click)="store.client.lock()">
                <bl-icon name="lock" [size]="20" />
                <span class="name">{{ i18n.t('app.lock') }}</span>
              </button>
            </li>
            <li>
              <button type="button" class="tool" popovertarget="bl-account">
                <span class="person" aria-hidden="true">{{ initials() }}</span>
                <span class="name">{{ i18n.t('nav.account') }}</span>
              </button>
            </li>
          </ul>
        }
      </nav>
      @if (layout.narrow()) {
        <div #more id="bl-more" popover class="window menu">
          <div class="mb-2 border-b border-line px-3 pt-1 pb-3">
            <p class="text-sm text-muted">{{ store.account()?.company }}</p>
            <p class="font-semibold break-words">{{ store.account()?.email }}</p>
            <p class="text-sm text-muted">{{ role() }}, {{ store.account()?.server }}</p>
          </div>
          <ul>
            @for (area of behindMore; track area.label) {
              <li>
                <a
                  class="menu-item"
                  [routerLink]="area.path"
                  [queryParams]="area.view ? { view: area.view } : {}"
                  [class.active]="isActive(area)"
                  [attr.aria-current]="isActive(area) ? 'page' : null"
                  (click)="layout.overview.set(false); more.hidePopover()"
                >
                  <bl-icon [name]="area.icon" />{{ i18n.t(area.label) }}
                  @if (area.count?.(); as n) {
                    <span class="count" [class.mild]="area.mild">{{ n }}</span>
                  }
                </a>
              </li>
            }
            <li>
              <button type="button" class="menu-item" (click)="store.client.lock()">
                <bl-icon name="lock" />{{ i18n.t('app.lock') }}
              </button>
            </li>
          </ul>
        </div>
      } @else {
        <div #account id="bl-account" popover class="window menu p-4">
          <p class="text-sm text-muted">{{ store.account()?.company }}</p>
          <p class="font-semibold break-words">{{ store.account()?.email }}</p>
          <p class="mb-3 text-sm text-muted">{{ role() }}, {{ store.account()?.server }}</p>
          <a class="btn w-full" routerLink="/settings" (click)="account.hidePopover()">{{
            i18n.t('nav.settings')
          }}</a>
        </div>
      }
      @if (vaultsShown()) {
        <bl-sidebar class="vaults" />
      } @else if (!layout.narrow()) {
        <span></span>
      }
      <main #page id="bl-page" tabindex="-1" class="min-h-0 overflow-y-auto outline-none">
        <router-outlet />
      </main>
    </div>
  `,
})
export class Shell {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  protected readonly layout = inject(Layout);
  readonly #preferences = inject(Preferences);
  readonly #router = inject(Router);
  readonly #place = inject(Tree).place;

  protected readonly initials = computed(() =>
    (this.store.account()?.email ?? '').slice(0, 2).toUpperCase(),
  );
  protected readonly role = computed(() =>
    this.i18n.t(this.store.isOwner() ? 'people.role.owner' : 'people.role.member'),
  );
  protected readonly notices = computed(
    () =>
      this.store.waiting().length +
      this.store.warnings().length +
      (this.store.kitNotice() === null ? 0 : 1),
  );
  readonly #areas: Area[] = [
    { icon: 'key', label: 'nav.entries', path: '/', first: true },
    { icon: 'star', label: 'nav.favourites', path: '/', view: 'favourites', first: true },
    { icon: 'note', label: 'nav.notes', path: '/', view: 'notes', first: true },
    {
      icon: 'select',
      label: 'nav.review.short',
      path: '/',
      view: 'review',
      count: () => this.store.toReview().size,
      mild: true,
    },
    { icon: 'shield', label: 'nav.security.short', path: '/security' },
    { icon: 'vault', label: 'nav.vaults', path: null, first: true },
    { icon: 'dice', label: 'nav.generator.short', path: '/generator' },
    { icon: 'people', label: 'nav.people.short', path: '/people' },
    { icon: 'bell', label: 'nav.notifications', path: '/notifications', count: this.notices },
    { icon: 'settings', label: 'nav.settings', path: '/settings' },
    { icon: 'help', label: 'nav.help', path: '/help' },
  ];
  protected readonly behindMore = this.#areas.filter(({ first }) => first !== true);
  protected readonly inBar = computed(() =>
    this.layout.narrow() ? this.#areas.filter(({ first }) => first === true) : this.#areas,
  );
  protected readonly moreIsActive = computed(() =>
    this.behindMore.some((area) => this.isActive(area)),
  );
  /** The vaults belong to the entries. Other pages have the space for themselves. */
  readonly #besideEntries = computed(() => ['/', '/security'].includes(this.#place().path));
  protected readonly vaultsShown = computed(
    () =>
      this.#besideEntries() &&
      (this.layout.narrow() ? this.layout.overview() : this.#preferences.vaults()),
  );

  constructor() {
    inject(AutoLock);
    void this.store.lookForWaiting();
    this.#router.events.subscribe((event) => {
      // Not on every change of the state: asking changes the state itself.
      if (event instanceof NavigationEnd) void this.store.lookForWaiting();
    });
  }
  protected isActive({ path, view }: Area): boolean {
    // On a phone the vaults cover the page.
    if (this.layout.narrow() && this.vaultsShown()) return path === null;
    const place = this.#place();
    if (path === null) return place.vault !== null;
    if (path === '/settings') return SETTINGS.includes(place.path);
    if (path !== '/') return place.path === path;
    return place.path === '/' && place.vault === null && place.view === (view ?? null);
  }
  protected turnVaults(): void {
    const open = !this.vaultsShown();
    if (this.layout.narrow()) this.layout.overview.set(open);
    else this.#preferences.setVaults(open);
    if (open && !this.#besideEntries()) void this.#router.navigate(['/']);
  }
  protected skip(event: Event, page: HTMLElement): void {
    event.preventDefault();
    page.focus();
  }
}
