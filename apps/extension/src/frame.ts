import type { Result } from '@besalock/client';
import type { FrameRequest, IconState } from './rules.ts';

/**
 * The icon and the list. An extension page inside a frame, so the website around it can neither
 * read nor restyle it. It can still try to trick a person into clicking, see `mayAct`.
 */
const TEXTS = {
  en: {
    fill: 'Fill in login with BesaLock',
    locked: 'BesaLock is locked. Unlock',
    choose: 'Choose a login',
  },
  de: {
    fill: 'Login mit BesaLock ausfüllen',
    locked: 'BesaLock ist gesperrt. Entsperren',
    choose: 'Login auswählen',
  },
};
const language = navigator.language.startsWith('de') ? 'de' : 'en';
const text = TEXTS[language];
document.documentElement.lang = language;

const CLEAR_FOR = 500;
const [kind = '', token = ''] = location.hash.slice(1).split('.');
const main = document.querySelector('main') ?? document.body;

/** Since when the browser says that every part is visible: not covered, transparent or bent. */
let clearSince = Infinity;
new IntersectionObserver(
  (changes) => {
    const last = changes.at(-1) as
      (IntersectionObserverEntry & { isVisible?: boolean }) | undefined;
    const clear = last?.isVisible === true && last.intersectionRatio > 0.95;
    clearSince = clear ? performance.now() : Infinity;
  },
  { threshold: [0, 0.96], trackVisibility: true, delay: 100 } as IntersectionObserverInit,
).observe(main);

/** Clicks by scripts do not count, and neither do clicks on something nobody could see. */
const mayAct = (event: Event): boolean =>
  event.isTrusted && performance.now() - clearSince >= CLEAR_FOR;

const ask = <T>(request: Omit<FrameRequest, 'token'>) =>
  chrome.runtime.sendMessage<FrameRequest, T | null>({ ...request, token });

const logo = (): HTMLImageElement => {
  const image = document.createElement('img');
  image.src = 'logo.svg';
  image.alt = '';
  return image;
};

async function showIcon(): Promise<void> {
  const state = await ask<IconState>({ frame: 'look' });
  if (state !== 'match' && state !== 'locked') return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `icon ${state}`;
  button.title = state === 'locked' ? text.locked : text.fill;
  button.setAttribute('aria-label', button.title);
  button.append(logo());
  button.addEventListener('click', (event) => {
    if (mayAct(event)) void ask({ frame: 'use' });
  });
  main.append(button);
}

async function showList(): Promise<void> {
  const logins = await ask<Result<{ id: string; title: string; username: string }[]>>({
    frame: 'list',
  });
  if (!logins?.ok) return;
  const box = document.createElement('div');
  box.className = 'list';
  const title = document.createElement('h1');
  title.append(logo(), text.choose);
  const list = document.createElement('ul');
  for (const { id, title: name, username } of logins.value) {
    const button = document.createElement('button');
    button.type = 'button';
    for (const line of [name, username]) {
      const span = document.createElement('span');
      span.textContent = line;
      button.append(span);
    }
    button.addEventListener('click', (event) => {
      if (mayAct(event)) void ask({ frame: 'use', entryId: id });
    });
    const item = document.createElement('li');
    item.append(button);
    list.append(item);
  }
  box.append(title, list);
  main.append(box);
  list.querySelector('button')?.focus();
  document.addEventListener('keydown', ({ key }) => {
    const buttons = [...list.querySelectorAll('button')];
    const step = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
    if (step !== 0) {
      const at = buttons.findIndex((button) => button === document.activeElement);
      buttons.at((at + step) % buttons.length)?.focus();
    }
  });
  // Not on the key going down: this frame would be gone before the same key comes up again.
  document.addEventListener('keyup', ({ key }) => {
    if (key === 'Escape') void ask({ frame: 'close' });
  });
}

// Only directly inside the page itself. A frame of another site could sit in a foreign page.
if (location.ancestorOrigins.length === 1) void (kind === 'list' ? showList() : showIcon());
