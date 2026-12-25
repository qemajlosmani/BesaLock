import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import type { PersonView, VaultRole, VaultView } from '@besalock/client';
import { Card, Clipboard, Confirm, Dropdown, I18n, Icon, PageHead, Tip } from '@besalock/ui';
import { HelpLink } from '../help-link.ts';
import { Store } from '../store.ts';

const ROLES: readonly VaultRole[] = ['reader', 'editor', 'manager'];

@Component({
  selector: 'bl-people',
  imports: [Card, HelpLink, Dropdown, Icon, PageHead, Tip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'page' },
  template: `<bl-page-head [heading]="i18n.t('nav.people')" [text]="i18n.t('people.subtitle')">
      <bl-help-link topic="people" />
    </bl-page-head>
    <div class="page-body">
      @if (store.error()) {
        <p class="notice notice-danger" role="alert">{{ store.error() }}</p>
      }

      <bl-card [heading]="i18n.t('people.title')" [flush]="true">
        <ul class="divide-y divide-line">
          @for (person of store.people(); track person.id) {
            <li class="row-pad flex flex-wrap items-center gap-3 py-3 pr-4!">
              <span class="min-w-48 flex-1">
                <span class="block font-semibold break-all" [class.line-through]="person.revoked">{{
                  person.email
                }}</span>
                <span class="text-sm text-muted">
                  {{ i18n.t(person.role === 'owner' ? 'people.role.owner' : 'people.role.member') }}
                  @if (person.id === store.account()?.id) {
                    ({{ i18n.t('people.you') }})
                  }
                  @if (person.revoked) {
                    ({{ i18n.t('people.revoked') }})
                  }
                </span>
              </span>
              <span>
                <span class="block text-xs font-semibold text-muted">{{
                  i18n.t('people.code')
                }}</span>
                <span class="font-mono">{{ person.safetyCode }}</span>
              </span>
              @if (store.isOwner() && !person.revoked && person.id !== store.account()?.id) {
                <span class="flex gap-2">
                  <button
                    type="button"
                    class="btn"
                    [disabled]="store.busy()"
                    [attr.aria-label]="i18n.t(ownerKey(person)) + ': ' + person.email"
                    (click)="toggleOwner(person)"
                  >
                    {{ i18n.t(ownerKey(person)) }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger"
                    [attr.aria-label]="i18n.t('people.revoke') + ': ' + person.email"
                    (click)="revoke(person.id, person.email)"
                  >
                    {{ i18n.t('people.revoke') }}
                  </button>
                </span>
              }
            </li>
          }
        </ul>
        <p class="row-pad border-t border-line py-3 pr-4! text-sm text-muted">
          {{ i18n.t('people.code.hint') }}
        </p>
      </bl-card>
      @if (store.isOwner()) {
        <bl-card [heading]="i18n.t('people.invitations')" [flush]="true">
          @if (invitations.value()?.length) {
            <ul class="divide-y divide-line">
              @for (invitation of invitations.value(); track invitation.id) {
                <li class="row-pad flex items-center gap-3 py-2.5 pr-4!">
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-semibold">{{ invitation.email }}</span>
                    <span class="text-sm text-muted">{{
                      i18n.t(invitation.answered ? 'people.answered' : 'people.unanswered')
                    }}</span>
                  </span>
                  @if (invitation.answered) {
                    <button
                      type="button"
                      class="btn btn-primary"
                      [attr.aria-label]="i18n.t('people.confirm') + ': ' + invitation.email"
                      (click)="confirmInvitation(invitation.id)"
                    >
                      {{ i18n.t('people.confirm') }}
                    </button>
                  }
                </li>
              }
            </ul>
          } @else {
            <p class="row-pad py-4 text-muted">{{ i18n.t('people.invitations.none') }}</p>
          }
        </bl-card>
      }

      @if (store.isOwner()) {
        <bl-card [heading]="i18n.t('people.invite.title')">
          <form class="flex flex-wrap items-end gap-2" (submit)="invite($event, email)">
            <div class="min-w-60 flex-1">
              <label class="field-label" for="bl-invite">{{ i18n.t('form.email') }}</label>
              <input #email id="bl-invite" type="email" class="input" required autocomplete="off" />
            </div>
            <button type="submit" class="btn btn-primary" [disabled]="store.busy()">
              {{ i18n.t('people.invite') }}
            </button>
          </form>
          @if (link()) {
            <div class="mt-4 border-t border-line pt-4" role="status">
              <label class="field-label" for="bl-link">{{ i18n.t('people.invite.link') }}</label>
              <div class="flex gap-1">
                <input id="bl-link" class="input font-mono" readonly [value]="link()" />
                <button
                  type="button"
                  class="btn-icon"
                  [attr.aria-label]="i18n.t('entry.copy', { name: i18n.t('people.invite.link') })"
                  (click)="clipboard.copy(link())"
                >
                  <bl-icon name="copy" />
                </button>
              </div>
              <p class="mt-2 text-sm text-muted">{{ i18n.t('people.invite.hint') }}</p>
            </div>
          }
        </bl-card>
      }
      <bl-card [heading]="i18n.t('company.title')">
        @if (store.isOwner()) {
          <form class="flex flex-wrap items-end gap-2" (submit)="nameCompany($event, company)">
            <div class="min-w-60 flex-1">
              <label class="field-label" for="bl-company">{{ i18n.t('company.name') }}</label>
              <input
                #company
                id="bl-company"
                class="input"
                required
                maxlength="100"
                autocomplete="organization"
                (input)="named.set(false)"
                [value]="store.account()?.company ?? ''"
              />
            </div>
            <button type="submit" class="btn" [disabled]="store.busy()">
              {{ i18n.t('app.save') }}
            </button>
          </form>
          <p class="field-hint" role="status">
            {{
              i18n.t(
                named()
                  ? 'company.name.saved'
                  : store.account()?.company
                    ? 'company.name.hint'
                    : 'company.name.none'
              )
            }}
          </p>
        } @else {
          <p class="field-label">{{ i18n.t('company.name') }}</p>
          <p class="font-semibold">{{ store.account()?.company || store.account()?.server }}</p>
        }
      </bl-card>

      <div class="mt-4 flex items-center gap-1">
        <h2 id="vaults" class="scroll-mt-20 text-lg font-bold">{{ i18n.t('nav.vaults') }}</h2>
        <bl-help-link topic="vaults" />
      </div>

      @for (vault of store.vaults(); track vault.id) {
        <bl-card [level]="3" [asWritten]="true" [heading]="vault.name" [flush]="true">
          @if (vault.role === 'manager') {
            <button
              action
              type="button"
              class="btn-text px-2"
              [attr.aria-label]="i18n.t('vault.rename') + ': ' + vault.name"
              (click)="renaming.set(vault.id)"
            >
              <bl-icon name="edit" [size]="16" />{{ i18n.t('vault.rename') }}
            </button>
          }
          @if (renaming() === vault.id) {
            <form
              class="row-pad flex items-end gap-2 border-b border-line py-4 pr-4!"
              (submit)="rename($event, vault, name)"
            >
              <div class="flex-1">
                <label class="field-label" [for]="'bl-name-' + vault.id">{{
                  i18n.t('vault.name')
                }}</label>
                <input
                  #name
                  class="input"
                  required
                  [id]="'bl-name-' + vault.id"
                  [value]="vault.name"
                />
              </div>
              <button type="submit" class="btn btn-primary">{{ i18n.t('app.save') }}</button>
            </form>
          }
          <ul class="divide-y divide-line">
            @for (member of vault.members; track member.userId) {
              <li class="row-pad flex flex-wrap items-center gap-2 py-2">
                <span class="min-w-40 flex-1 break-all">{{ store.personName(member.userId) }}</span>
                @if (vault.role === 'manager') {
                  <bl-dropdown
                    #field
                    class="w-44"
                    [label]="i18n.t('vault.role') + ': ' + store.personName(member.userId)"
                    [choices]="roles()"
                    [value]="member.role"
                    (changed)="setRole(vault, member.userId, $event, field)"
                  />
                  <button
                    type="button"
                    class="btn-icon"
                    [blTip]="i18n.t('vault.remove', { name: store.personName(member.userId) })"
                    [attr.aria-label]="
                      i18n.t('vault.remove', { name: store.personName(member.userId) })
                    "
                    (click)="remove(vault, member.userId)"
                  >
                    <bl-icon name="close" />
                  </button>
                } @else {
                  <span class="text-muted">{{ i18n.t(roleKey(member.role)) }}</span>
                }
              </li>
            }
          </ul>
          @if (vault.role === 'manager' && addable(vault).length > 0) {
            <form
              class="row-pad flex flex-wrap items-end gap-2 border-t border-line py-4 pr-4!"
              (submit)="add($event, vault)"
            >
              <div class="min-w-48 flex-1">
                <label class="field-label" [for]="'bl-add-' + vault.id">{{
                  i18n.t('vault.person')
                }}</label>
                <bl-dropdown
                  [fieldId]="'bl-add-' + vault.id"
                  [choices]="addable(vault)"
                  [value]="newMember(vault).person"
                  (changed)="adding.set({ ...newMember(vault), person: $event })"
                />
              </div>
              <div>
                <label class="field-label" [for]="'bl-role-' + vault.id">{{
                  i18n.t('vault.role')
                }}</label>
                <bl-dropdown
                  class="w-44"
                  [fieldId]="'bl-role-' + vault.id"
                  [choices]="roles()"
                  [value]="newMember(vault).role"
                  (changed)="adding.set({ ...newMember(vault), role: $event })"
                />
              </div>
              <button type="submit" class="btn" [disabled]="store.busy()">
                <bl-icon name="plus" />{{ i18n.t('vault.add') }}
              </button>
            </form>
          }
        </bl-card>
      }

      <bl-card [level]="3" [heading]="i18n.t('nav.new-vault')">
        <p class="mb-3 text-muted">{{ i18n.t('vault.new.text') }}</p>
        <form class="flex items-end gap-2" (submit)="createVault($event, newVault)">
          <div class="flex-1">
            <label class="field-label" for="bl-new-vault">{{ i18n.t('vault.name') }}</label>
            <input #newVault id="bl-new-vault" class="input" required autocomplete="off" />
          </div>
          <button type="submit" class="btn" [disabled]="store.busy()">
            <bl-icon name="plus" />{{ i18n.t('nav.new-vault') }}
          </button>
        </form>
      </bl-card>
    </div>`,
})
export class People {
  protected readonly i18n = inject(I18n);
  protected readonly store = inject(Store);
  constructor() {
    afterNextRender(() => {
      if (location.hash === '#vaults') document.getElementById('vaults')?.scrollIntoView();
    });
  }
  protected readonly clipboard = inject(Clipboard);
  readonly #confirm = inject(Confirm);
  protected readonly roles = computed(() =>
    ROLES.map((value) => ({ value, label: this.i18n.t(this.roleKey(value)) })),
  );
  protected readonly adding = signal({ vault: '', person: '', role: 'editor' });
  protected readonly link = signal('');
  protected readonly named = signal(false);
  protected readonly renaming = signal<string | null>(null);
  protected readonly invitations = resource({
    loader: async () => {
      if (!this.store.isOwner()) return [];
      const result = await this.store.client.invitations();
      return result.ok ? result.value : [];
    },
  });

  protected roleKey(role: VaultRole) {
    return `vault.role.${role}` as const;
  }
  protected ownerKey(person: PersonView) {
    return person.role === 'owner' ? 'people.make-member' : 'people.make-owner';
  }
  protected async toggleOwner(person: PersonView): Promise<void> {
    const role = person.role === 'owner' ? 'member' : 'owner';
    const question = this.i18n.t('people.make-owner.confirm', { name: person.email });
    const action = this.i18n.t(this.ownerKey(person));
    if (role === 'member' || (await this.#confirm.ask(question, action)))
      await this.store.run((c) => c.setUserRole(person.id, role));
  }
  protected addable(vault: VaultView) {
    return this.store
      .people()
      .filter((p) => !p.revoked && !vault.members.some((m) => m.userId === p.id))
      .map(({ id, email }) => ({ value: id, label: email }));
  }
  /** What is chosen in the form of this vault. The first person is preset. */
  protected newMember(vault: VaultView) {
    const adding = this.adding();
    return adding.vault === vault.id
      ? adding
      : { vault: vault.id, person: this.addable(vault)[0]?.value ?? '', role: 'editor' };
  }
  protected async nameCompany(event: Event, field: HTMLInputElement): Promise<void> {
    event.preventDefault();
    if ((await this.store.run((c) => c.renameCompany(field.value))) === null) return;
    field.value = this.store.account()?.company ?? '';
    this.named.set(true);
  }
  protected async invite(event: Event, field: HTMLInputElement): Promise<void> {
    event.preventDefault();
    const result = await this.store.run((c) => c.invite(field.value.trim()));
    if (result === null) return;
    this.link.set(result.value);
    field.value = '';
    this.invitations.reload();
  }
  protected async confirmInvitation(id: string): Promise<void> {
    await this.store.run((c) => c.confirmInvitation(id));
    this.invitations.reload();
  }
  protected async revoke(id: string, name: string): Promise<void> {
    const question = this.i18n.t('people.revoke.confirm', { name });
    if (await this.#confirm.ask(question, this.i18n.t('people.revoke')))
      await this.store.run((c) => c.revokeUser(id));
  }
  protected async add(event: Event, vault: VaultView): Promise<void> {
    event.preventDefault();
    const { person, role } = this.newMember(vault);
    await this.store.run((c) => c.setMember(vault.id, person, role as VaultRole));
    this.adding.set({ vault: '', person: '', role: 'editor' });
  }
  protected async setRole(vault: VaultView, userId: string, role: string, field: Dropdown) {
    if (!(await this.store.run((c) => c.setMember(vault.id, userId, role as VaultRole))))
      field.reset();
  }
  protected async remove(vault: VaultView, userId: string): Promise<void> {
    const question = this.i18n.t('vault.remove.confirm', { name: this.store.personName(userId) });
    if (await this.#confirm.ask(question, this.i18n.t('vault.remove', { name: '' }).trim()))
      await this.store.run((c) => c.removeMember(vault.id, userId));
  }
  protected async rename(event: Event, vault: VaultView, field: HTMLInputElement) {
    event.preventDefault();
    if (await this.store.run((c) => c.renameVault(vault.id, field.value.trim())))
      this.renaming.set(null);
  }
  protected async createVault(event: Event, field: HTMLInputElement): Promise<void> {
    event.preventDefault();
    if (await this.store.run((c) => c.createVault(field.value.trim()))) field.value = '';
  }
}
