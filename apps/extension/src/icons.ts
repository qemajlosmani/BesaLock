import { fail, ok, type BesaClient, type Result } from '@besalock/client';
import type { Hooks } from './content.ts';
import {
  iconState,
  isFrameRequest,
  loginFor,
  loginsFor,
  shownFirst,
  type FrameRequest,
} from './rules.ts';
import { run, topDocument } from './tab.ts';

/** Same list as in the manifest. The person grants it when switching the icons on. */
const SITES = ['https://*/*', 'http://localhost/*', 'http://127.0.0.1/*'];
const SCRIPT = 'icons';
const SYNC_EVERY = 60_000;

interface IconSettings {
  on: boolean;
  /** Hosts where the person does not want icons. */
  off: string[];
}
export interface IconChange {
  on?: boolean;
  here?: boolean;
}

async function readSettings(): Promise<IconSettings> {
  const stored = (await chrome.storage.local.get(SCRIPT))[SCRIPT] as
    Partial<IconSettings> | undefined;
  return { on: stored?.on === true, off: Array.isArray(stored?.off) ? stored.off : [] };
}

/** Icons in login fields. Websites get no list, no names and no counts from here. */
export function startIcons(ready: Promise<BesaClient>) {
  let lastSync = 0;
  let queue: Promise<unknown> = Promise.resolve();
  let announcing: ReturnType<typeof setTimeout> | undefined;

  /** Tells open pages to ask again. The message itself says nothing. */
  const announce = () => {
    clearTimeout(announcing);
    announcing = setTimeout(() => {
      void chrome.tabs.query({}).then((tabs) => {
        for (const { id } of tabs)
          if (id !== undefined)
            chrome.tabs.sendMessage(id, 'changed', { frameId: 0 }).catch(() => undefined);
      });
    }, 100);
  };

  const active = async (): Promise<boolean> =>
    (await readSettings()).on && (await chrome.permissions.contains({ origins: SITES }));

  /** Makes the browser run the script in pages, or stop doing so. One change at a time. */
  const apply = () => {
    queue = queue
      .then(async () => {
        const wanted = await active();
        const known = await chrome.scripting.getRegisteredContentScripts({ ids: [SCRIPT] });
        if (wanted === known.length > 0) return;
        if (!wanted) {
          await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT] });
          return;
        }
        const files = ['content.js'];
        await chrome.scripting.registerContentScripts([
          { id: SCRIPT, matches: SITES, js: files, runAt: 'document_idle' },
        ]);
        // Pages that are open already. Browser pages refuse, which is fine.
        for (const { id } of await chrome.tabs.query({}))
          if (id !== undefined)
            chrome.scripting.executeScript({ target: { tabId: id }, files }).catch(() => undefined);
      })
      .catch(() => undefined);
    return queue;
  };

  void apply();
  chrome.permissions.onAdded.addListener(() => void apply().then(announce));
  chrome.permissions.onRemoved.addListener(() => void apply().then(announce));
  void ready.then((client) => client.subscribe(announce));

  const stateFor = async (origin: string) => {
    const [client, { off }, on] = await Promise.all([ready, readSettings(), active()]);
    const state = on ? iconState(client.state(), origin, off) : 'off';
    if (on && client.state().status === 'unlocked' && Date.now() - lastSync > SYNC_EVERY) {
      lastSync = Date.now();
      void client.sync();
    }
    return state;
  };

  /** A person clicked the icon or a line of the list. */
  const use = async (tabId: number, request: FrameRequest): Promise<Result<unknown>> => {
    const page = await topDocument(tabId);
    if (page === null) return fail('not_allowed');
    const { target, origin } = page;
    // The script in the page knows whether this is its own frame, and has not just moved.
    const steady = await run(
      target,
      (token: string) => (globalThis as Hooks).besalock?.steady(token) ?? false,
      request.token,
    );
    if (steady?.result !== true) return fail('not_allowed');
    const state = await stateFor(origin);
    if (state === 'off') return fail('not_allowed');
    if (state === 'locked') {
      await openPopup();
      return ok(undefined);
    }
    const { entries } = (await ready).state();
    const matches = loginsFor(entries, origin);
    const chosen =
      request.entryId === undefined
        ? matches.length === 1
          ? matches[0]
          : undefined
        : matches.find((entry) => entry.id === request.entryId);
    if (chosen === undefined && request.entryId === undefined) {
      await run(
        target,
        (token: string) => (globalThis as Hooks).besalock?.showList(token),
        request.token,
      );
      return ok(undefined);
    }
    const login = loginFor(chosen, origin);
    if (login === null) return fail('not_allowed');
    const filled = await run(
      target,
      (token: string, name: string, password: string) =>
        (globalThis as Hooks).besalock?.fill(token, name, password) ?? false,
      request.token,
      login.username,
      login.password,
    );
    return filled?.result === true ? ok(undefined) : fail('no_login_form');
  };

  /** Only for the list the person has opened with a click, never for a frame made by the page. */
  const list = async (tabId: number, token: string): Promise<Result<unknown>> => {
    const page = await topDocument(tabId);
    if (page === null || (await stateFor(page.origin)) !== 'match') return fail('not_allowed');
    const own = await run(
      page.target,
      (value: string) => (globalThis as Hooks).besalock?.isList(value) ?? false,
      token,
    );
    if (own?.result !== true) return fail('not_allowed');
    const shown = await run(page.target, () => (globalThis as Hooks).besalock?.shownText() ?? '');
    const logins = loginsFor((await ready).state().entries, page.origin).map((entry) => ({
      id: entry.id,
      title: entry.content.title,
      username: loginFor(entry, page.origin)?.username ?? '',
    }));
    return ok(shownFirst(logins, shown?.result ?? ''));
  };

  chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
    const tabId = sender.tab?.id;
    if (sender.id !== chrome.runtime.id || tabId === undefined) return false;
    let answer: Promise<unknown>;
    if (isFrame(sender)) {
      if (!isFrameRequest(message)) return false;
      answer =
        message.frame === 'look'
          ? topDocument(tabId).then((page) => (page === null ? 'off' : stateFor(page.origin)))
          : message.frame === 'list'
            ? list(tabId, message.token)
            : message.frame === 'close'
              ? chrome.tabs.sendMessage(tabId, 'close', { frameId: 0 })
              : use(tabId, message);
    } else if (message === 'state' && sender.frameId === 0 && sender.origin !== undefined) {
      // The page's own address, as the browser reports it.
      answer = stateFor(sender.origin);
    } else return false;
    answer.then(respond, () => {
      respond(null);
    });
    return true;
  });

  return {
    async read(host: string | null) {
      return {
        on: await active(),
        here: host !== null && !(await readSettings()).off.includes(host),
      };
    },
    async change(host: string | null, change: IconChange): Promise<void> {
      const settings = await readSettings();
      if (change.on !== undefined) settings.on = change.on;
      if (change.here !== undefined && host !== null) {
        settings.off = settings.off.filter((other) => other !== host);
        if (!change.here) settings.off.push(host);
      }
      await chrome.storage.local.set({ [SCRIPT]: settings });
      await apply();
      announce();
    },
  };
}

/** The address can carry a changing name instead of the extension's own, see the manifest. */
function isFrame(sender: chrome.runtime.MessageSender): boolean {
  const url = URL.parse(sender.url ?? '');
  return url?.protocol === 'chrome-extension:' && url.pathname === '/frame/index.html';
}

async function openPopup(): Promise<void> {
  try {
    await chrome.action.openPopup();
  } catch {
    // Older browsers, or a window without a toolbar.
    await chrome.tabs.create({ url: chrome.runtime.getURL('popup/index.html') });
  }
}
