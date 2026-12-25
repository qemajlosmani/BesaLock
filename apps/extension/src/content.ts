import { watchAttempts } from './attempt.ts';
import { canBeSeen, findLogins, isSecret, type LoginFields } from './fields.ts';
import { fillLogin } from './page.ts';

/**
 * Runs in every page once the icons are switched on. It finds login fields and puts a frame with
 * the icon into them. It never knows how many logins there are, or what they are called. It also
 * tells the extension when a person logs in, so that it can offer to save the login.
 */
interface OwnHooks {
  refresh(): void;
  /** Our own frame, visible, and at the same place for long enough to be seen. */
  steady(token: string): boolean;
  /** Is there still a field for a password that a person can see? */
  asksForPassword(): boolean;
  isList(token: string): boolean;
  showList(token: string): void;
  /** What the page shows, so that the extension can put the matching login first. */
  shownText(): string;
  fill(token: string, username: string, password: string): boolean;
}
/** Lives in the extension's isolated world. Scripts of the page cannot see it. */
export type Hooks = typeof globalThis & { besalock?: OwnHooks };

interface Spot {
  kind: 'icon' | 'list';
  token: string;
  field: HTMLInputElement;
  login: LoginFields;
  host: HTMLElement;
  /** Where it is on the screen, and since when. */
  at: string;
  since: number;
  nextLook: number;
  shift: number;
}

const STEADY_FOR = 500;
const LOOK_EVERY = 300;
const LIST = { width: 280, height: 208 };
const MAX_ICONS = 6;
/** Edge draws its own eye at the end of password fields. */
const EYE = /Edg\//.test(navigator.userAgent) ? 30 : 0;

function start(): OwnHooks {
  let state = '';
  let asked = false;
  let waiting = false;
  let moving = false;
  let removedByPage = 0;
  let spots: Spot[] = [];

  const drop = (gone: (spot: Spot) => boolean) => {
    for (const spot of spots) if (gone(spot)) spot.host.remove();
    spots = spots.filter((spot) => !gone(spot));
  };

  function stop(): void {
    drop(() => true);
    observer.disconnect();
    stopWatching();
    for (const name of ['focusin', 'transitionend', 'pageshow'])
      document.removeEventListener(name, later, true);
  }

  async function ask(): Promise<void> {
    asked = true;
    let next: unknown;
    try {
      next = await chrome.runtime.sendMessage('state');
    } catch {
      // The extension was updated or removed. Its next version starts a script of its own.
      stop();
      return;
    }
    if (next !== state) {
      state = String(next);
      drop(() => true);
    }
    scan();
  }

  function later(): void {
    if (waiting) return;
    waiting = true;
    setTimeout(() => {
      waiting = false;
      scan();
    }, 150);
  }

  function scan(): void {
    const found = state === 'off' ? new Map<HTMLInputElement, LoginFields>() : findLogins();
    if (!asked && found.size > 0) {
      void ask();
      return;
    }
    if (state === '') return;
    if (spots.some((spot) => !spot.host.isConnected)) removedByPage++;
    drop(({ host, field }) => !host.isConnected || !found.has(field));
    // A page that keeps throwing the icons out does not want them.
    if (removedByPage > 5) return;
    for (const [field, login] of [...found].slice(0, MAX_ICONS)) {
      const spot = spots.find((s) => s.field === field && s.kind === 'icon');
      if (spot === undefined) show('icon', field, login);
      else spot.login = login;
    }
  }

  function show(kind: Spot['kind'], field: HTMLInputElement, login: LoginFields): void {
    const token = crypto.randomUUID();
    const host = document.createElement('div');
    host.popover = 'manual';
    const frame = document.createElement('iframe');
    frame.src = chrome.runtime.getURL(`frame/index.html#${kind}.${token}`);
    frame.title = 'BesaLock';
    frame.style.cssText =
      'all:initial;display:block;width:100%;height:100%;border:0;color-scheme:light';
    const shadow = host.attachShadow({ mode: 'closed' });
    // The browser puts an invisible sheet behind it, which would count as covering older icons.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(':host::backdrop { display: none }');
    shadow.adoptedStyleSheets = [sheet];
    shadow.append(frame);
    host.style.cssText = [
      'all:initial',
      'display:block',
      'position:fixed',
      'inset:auto',
      'margin:0',
      'padding:0',
      'border:0',
      'background:none',
      'visibility:hidden',
    ]
      .map((rule) => `${rule}!important`)
      .join(';');
    // A modal dialog makes everything outside of it unusable.
    (field.closest('dialog') ?? document.documentElement).append(host);
    // With the field as its source, the Tab key reaches the icon right after the field.
    (host.showPopover as (options: { source: HTMLElement }) => void)({ source: field });
    const now = performance.now();
    spots.push({ kind, token, field, login, host, at: '', since: now, nextLook: 0, shift: 0 });
    if (!moving) {
      moving = true;
      requestAnimationFrame(move);
    }
  }

  /** Follows the fields through scrolling, zooming and animations. */
  function move(now: number): void {
    if (spots.length === 0) {
      moving = false;
      return;
    }
    for (const spot of spots) if (spot.host.isConnected) place(spot, now);
    requestAnimationFrame(move);
  }

  function place(spot: Spot, now: number): void {
    const { field, host, kind } = spot;
    const box = field.getBoundingClientRect();
    const size = Math.min(24, Math.floor(box.height) - 2);
    const width = kind === 'icon' ? size : LIST.width;
    const height = kind === 'icon' ? size : LIST.height;
    const top = box.top + (box.height - size) / 2;
    const leftFor = (shift: number) => box.right - size - 5 - shift;
    if (now >= spot.nextLook) {
      spot.nextLook = now + LOOK_EVERY;
      const eye = field.type === 'password' ? EYE : 0;
      // Next to other icons in the field. If none of these places shows the field, it is covered.
      spot.shift =
        [0, 28, 56, 84]
          .map((step) => step + eye)
          .find((shift) => shows(field, leftFor(shift) + size / 2, top + size / 2)) ?? -1;
    }
    const visible = size >= 12 && box.width >= 80 && spot.shift >= 0;
    const below = box.bottom + 4;
    const left =
      kind === 'icon'
        ? leftFor(spot.shift)
        : Math.max(4, Math.min(box.right - width, innerWidth - width - 4));
    const y =
      kind === 'icon'
        ? top
        : below + height <= innerHeight || box.top < height + 4
          ? below
          : box.top - height - 4;
    const style: Record<string, string> = {
      left: `${Math.round(left)}px`,
      top: `${Math.round(y)}px`,
      width: `${width}px`,
      height: `${height}px`,
      visibility: visible ? 'visible' : 'hidden',
    };
    for (const [name, value] of Object.entries(style))
      host.style.setProperty(name, value, 'important');
    const at = position(spot);
    if (at !== spot.at) {
      spot.at = at;
      spot.since = now;
    }
  }

  const position = ({ host }: Spot): string => {
    const { x, y, width, height } = host.getBoundingClientRect();
    return [x, y, width, height, host.style.visibility].join();
  };

  const isOurs = (element: Element) => spots.some(({ host }) => host === element);
  function shows(field: HTMLInputElement, x: number, y: number): boolean {
    const top = document.elementsFromPoint(x, y).find((element) => !isOurs(element));
    return top === field;
  }

  const byToken = (token: string) => spots.find((spot) => spot.token === token);
  const observer = new MutationObserver((changes) => {
    if (changes.some(({ target }) => !isOurs(target as Element))) later();
  });
  observer.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['type', 'style', 'class', 'hidden', 'disabled', 'readonly', 'open'],
  });
  for (const name of ['focusin', 'transitionend', 'pageshow'])
    document.addEventListener(name, later, true);
  document.addEventListener(
    'pointerdown',
    ({ target }) => {
      if (!isOurs(target as Element)) drop(({ kind }) => kind === 'list');
    },
    true,
  );
  chrome.runtime.onMessage.addListener((message: unknown) => {
    if (message === 'changed' && asked) void ask();
    if (message === 'close') {
      const list = spots.find(({ kind }) => kind === 'list');
      drop(({ kind }) => kind === 'list');
      // The keyboard was in the list. Without this it would be nowhere.
      list?.field.focus();
    }
  });
  const stopWatching = watchAttempts((attempt) => {
    // The page often goes away right after this, so nobody waits for an answer.
    try {
      chrome.runtime.sendMessage({ attempt }).catch(() => undefined);
    } catch {
      stop();
    }
  });
  later();

  return {
    refresh: () => void ask(),
    steady: (token) => {
      const spot = byToken(token);
      if (spot === undefined || document.visibilityState !== 'visible') return false;
      const { host, at, since } = spot;
      const { x, y, width, height } = host.getBoundingClientRect();
      return (
        position(spot) === at &&
        performance.now() - since >= STEADY_FOR &&
        document.elementFromPoint(x + width / 2, y + height / 2) === host
      );
    },
    asksForPassword: () =>
      [...document.querySelectorAll('input')].some((input) => isSecret(input) && canBeSeen(input)),
    isList: (token) => byToken(token)?.kind === 'list',
    showList: (token) => {
      const spot = byToken(token);
      const open = spots.some(({ kind, field }) => kind === 'list' && field === spot?.field);
      drop(({ kind }) => kind === 'list');
      if (spot !== undefined && !open) show('list', spot.field, spot.login);
    },
    shownText: () =>
      [
        ...[...document.querySelectorAll('input')]
          .filter(({ type }) => ['text', 'email', 'tel', 'hidden'].includes(type))
          .map(({ value }) => value),
        document.body.innerText,
      ]
        .join('\n')
        .slice(0, 20_000),
    fill: (token, username, password) => {
      const spot = byToken(token);
      if (spot === undefined) return false;
      drop(({ kind }) => kind === 'list');
      return fillLogin(username, password, spot.login).length > 0;
    },
  };
}

const world = globalThis as Hooks;
if (world.besalock === undefined) world.besalock = start();
else world.besalock.refresh();
