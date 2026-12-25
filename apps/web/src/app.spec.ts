import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import type { ClientState } from '@besalock/client';
import { SampleClient } from '@besalock/client/testing';
import { I18n } from '@besalock/ui';
import { App } from './app.ts';
import { routes } from './app.routes.ts';
import { VAULT_CLIENT } from './store.ts';

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

async function open(status: ClientState['status']) {
  const client = new SampleClient(status);
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes, withComponentInputBinding()),
      { provide: VAULT_CLIENT, useValue: client },
    ],
  });
  TestBed.inject(I18n).choose('en');
  const fixture = TestBed.createComponent(App);
  TestBed.inject(Router).initialNavigation();
  await fixture.whenStable();
  const page = fixture.nativeElement as HTMLElement;
  return {
    client,
    page,
    async click(text: string) {
      const button = [...page.querySelectorAll<HTMLElement>('button, a')].find((b) =>
        (b.getAttribute('aria-label') ?? b.textContent).includes(text),
      );
      if (button === undefined) throw new Error(`No button "${text}"`);
      button.click();
      await fixture.whenStable();
    },
    async type(selector: string, value: string) {
      const field = page.querySelector<HTMLInputElement>(selector);
      if (field === null) throw new Error(`No field ${selector}`);
      field.value = value;
      field.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    },
  };
}

test('the settings name the version and the missing review', async () => {
  const { page, click } = await open('unlocked');
  await click('Settings');
  await click('About');
  expect(page.textContent).toContain('Version 1.6.1');
  expect(page.textContent).toContain('have not been reviewed by an outside expert yet');
});

test.each(['Set up a company', 'Accept an invitation'])(
  '%s: the recovery kit is shown, even when the news arrives long before the kit',
  async (way) => {
    const { client, page, click, type } = await open('new');
    // In the browser both come from the worker, as two messages.
    const late = async <T>(result: Promise<T>): Promise<T> => {
      const value = await result;
      await new Promise((resolve) => setTimeout(resolve, 100));
      return value;
    };
    const [create, join] = [client.createCompany.bind(client), client.join.bind(client)];
    client.createCompany = () => late(create());
    client.join = () => late(join());
    await click(way);
    if (way === 'Set up a company') {
      await type('[name=companyName]', 'Muster GmbH');
      await type('[name=serverCode]', 'made-up');
      await click('Continue');
      await type('[name=email]', 'anna@example.com');
    } else await type('[name=link]', 'https://vault.example/#invite=made-up');
    await type('#bl-new-passphrase', 'gravel-Tulip-made-up');
    await type('#bl-repeat-passphrase', 'gravel-Tulip-made-up');
    await click('Continue');
    await vi.waitFor(() => {
      expect(page.querySelector('h1')?.textContent).toBe('Save your recovery kit');
    });
  },
);

test('unlock shows the entries, lock removes them from the page', async () => {
  const { page, type, click } = await open('locked');
  expect(page.textContent).not.toContain('Hosting');
  await type('#bl-passphrase', 'made up');
  await click('Unlock');
  expect(page.textContent).toContain('Hosting');
  await click('Lock');
  expect(page.textContent).not.toContain('Hosting');
});

test('a wrong passphrase is explained', async () => {
  const { page, type, click } = await open('locked');
  await type('#bl-passphrase', 'wrong');
  await click('Unlock');
  expect(page.querySelector('[role=alert]')?.textContent).toContain('did not work');
  expect(page.textContent).toContain('Muster GmbH');
  expect(page.textContent).toContain('anna@example.com');
});

test('a password stays hidden until asked for', async () => {
  const { page, click } = await open('unlocked');
  await click('Hosting');
  expect(page.textContent).not.toContain('hK3-wQz8');
  await click('Show Password');
  expect(page.textContent).toContain('hK3-wQz8');
});

test('creates an entry and refuses one without a title', async () => {
  const { page, client, click, type } = await open('unlocked');
  await click('New entry');
  await click('Save');
  expect(page.textContent).toContain('Enter a title.');
  await type('#bl-title', 'Print shop');
  await click('Save');
  expect(client.state().entries.some((e) => e.content.title === 'Print shop')).toBe(true);
});

test('entries of a read-only vault cannot be edited', async () => {
  const { page, click } = await open('unlocked');
  await click('Accounting');
  expect(page.textContent).toContain('You can read this entry, but not change it.');
});

test('German texts are complete and used', async () => {
  const { page } = await open('unlocked');
  TestBed.inject(I18n).choose('de');
  await TestBed.inject(I18n);
  TestBed.tick();
  expect(page.textContent).toContain('Alle Einträge');
});
