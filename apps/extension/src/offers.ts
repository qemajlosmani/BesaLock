import { emptyContent, fail, ok, type BesaClient, type Result } from '@besalock/client';
import type { Hooks } from './content.ts';
import {
  attemptIn,
  judge,
  KEEP_FOR,
  mayOpen,
  stillCounts,
  type Asked,
  type Attempt,
  type Offer,
  type SaveChoice,
} from './offer-rules.ts';
import { fillableHost, loginsFor } from './rules.ts';
import { run, topDocument } from './tab.ts';

const NEVER = 'never';
const MEMORY = 'offers';
/** When to look whether the login went through. */
const LOOKS = [1200, 2000, 4000];

interface Kept extends Attempt {
  id: string;
  /** Where it was typed, as the browser reported it at that moment. */
  origin: string;
  at: number;
  opened: boolean;
}
interface Memory {
  /** By tab. */
  offers: Record<string, Kept>;
  /** Names from the first of two steps, by tab. */
  names: Record<string, { origin: string; username: string; at: number }>;
  asked: Asked[];
}

/**
 * Offers to save a login that was typed on a website. It waits in the session area of the browser,
 * which is never written to the disk, until it is answered, five minutes have passed, BesaLock is
 * locked or the tab is closed.
 */
export function startOffers(
  ready: Promise<BesaClient>,
  /** The switch, permission and exceptions of the icon in login fields. */
  allowed: (host: string) => Promise<boolean>,
) {
  let queue: Promise<unknown> = Promise.resolve();

  /** One change after the other. What has expired is dropped on the way. */
  const change = <T>(action: (memory: Memory) => T): Promise<T> => {
    const next = queue.then(async () => {
      const stored = (await chrome.storage.session.get(MEMORY))[MEMORY] as Memory | undefined;
      const memory = stored ?? { offers: {}, names: {}, asked: [] };
      const now = Date.now();
      const fresh = <V extends { at: number }>(all: Record<string, V>) =>
        Object.fromEntries(Object.entries(all).filter(([, { at }]) => now - at < KEEP_FOR));
      memory.offers = fresh(memory.offers);
      memory.names = fresh(memory.names);
      memory.asked = memory.asked.filter((one) => stillCounts(one, now));
      const result = action(memory);
      const { offers, names, asked } = memory;
      if (Object.keys({ ...offers, ...names }).length + asked.length > 0)
        await chrome.storage.session.set({ [MEMORY]: memory });
      else if (stored !== undefined) await chrome.storage.session.remove(MEMORY);
      if (Object.keys({ ...offers, ...names }).length === 0) await chrome.alarms.clear(MEMORY);
      // The browser may stop this script meanwhile. The alarm starts it again.
      else if ((await chrome.alarms.get(MEMORY)) === undefined)
        await chrome.alarms.create(MEMORY, { periodInMinutes: 1 });
      return result;
    });
    queue = next.catch(() => undefined);
    return next;
  };
  const offerOf = (tabId: number) => change(({ offers }) => offers[tabId]);

  const mark = async (tabId: number, on: boolean) => {
    try {
      await chrome.action.setBadgeBackgroundColor({ color: '#2869d0' });
      await chrome.action.setBadgeText({ tabId, text: on ? '1' : '' });
    } catch {
      // The tab is gone.
    }
  };
  const drop = async (tabId: number) => {
    await change(({ offers, names }) => {
      Reflect.deleteProperty(offers, tabId);
      Reflect.deleteProperty(names, tabId);
    });
    await mark(tabId, false);
  };
  const dropAll = async () => {
    const tabs = await change((memory) => {
      const known = Object.keys(memory.offers);
      memory.offers = {};
      memory.names = {};
      return known;
    });
    for (const tabId of tabs) await mark(Number(tabId), false);
  };

  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name !== MEMORY) return;
    void change(({ offers }) => Object.keys(offers)).then(async (waiting) => {
      for (const { id } of await chrome.tabs.query({}))
        if (id !== undefined && !waiting.includes(String(id))) await mark(id, false);
    });
  });
  chrome.tabs.onRemoved.addListener((tabId) => void drop(tabId));
  // A new page takes the number off the icon.
  chrome.tabs.onUpdated.addListener((tabId, { status }) => {
    if (status !== 'complete') return;
    void offerOf(tabId).then(async (offer) => {
      if (offer === undefined) return;
      await mark(tabId, true);
      await look(tabId, offer.id);
    });
  });
  void ready.then((client) => {
    let before = client.state().status;
    client.subscribe(({ status }) => {
      if (before === 'unlocked' && status !== 'unlocked') void dropAll();
      before = status;
    });
  });

  const neverAsk = async (): Promise<string[]> => {
    const stored: unknown = (await chrome.storage.local.get(NEVER))[NEVER];
    return Array.isArray(stored) ? stored.filter((host) => typeof host === 'string') : [];
  };

  async function take(tabId: number, origin: string, attempt: Attempt): Promise<void> {
    const host = fillableHost(origin);
    if (host === null || !(await allowed(host)) || (await neverAsk()).includes(host)) return;
    const client = await ready;
    const { status, entries, vaults } = client.state();
    if (status !== 'unlocked' && status !== 'locked') return;
    const now = Date.now();
    if (attempt.password === '') {
      await change(({ names }) => {
        names[tabId] = { origin, username: attempt.username, at: now };
      });
      return;
    }
    const known = await change(({ names }) => names[tabId]);
    const username = attempt.username || (known?.origin === origin ? known.username : '');
    const whole = { username, password: attempt.password };
    if (status === 'unlocked') {
      const useless = vaults.every((vault) => vault.role === 'reader');
      if (useless || judge(whole, origin, entries).kind === 'saved') {
        await drop(tabId);
        return;
      }
    }
    const id = crypto.randomUUID();
    await change(({ offers }) => {
      // One question per tab. The newest login is the one that counts.
      offers[tabId] = { ...whole, id, origin, at: now, opened: false };
    });
    await mark(tabId, true);
    for (const wait of LOOKS) {
      await new Promise((done) => setTimeout(done, wait));
      if (await look(tabId, id)) return;
    }
  }

  /** True when there is nothing left to wait for. */
  async function look(tabId: number, id: string): Promise<boolean> {
    const offer = await offerOf(tabId);
    if (offer?.id !== id || offer.opened) return true;
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (tab === undefined) return true;
    if (tab.status === 'loading') return false;
    // The page still asks for a password: most likely the one typed was wrong.
    const page = await topDocument(tabId);
    const asks =
      page && (await run(page.target, () => (globalThis as Hooks).besalock?.asksForPassword()));
    if (asks?.result === true) return false;
    const host = fillableHost(offer.origin) ?? '';
    const locked = (await ready).state().status === 'locked';
    const { focused } = await chrome.windows.get(tab.windowId);
    if (!tab.active || !focused) return false;
    const open = await change(({ offers, asked }) => {
      const kept = offers[tabId];
      if (kept?.id !== id || kept.opened) return false;
      kept.opened = true;
      const now = Date.now();
      if (!mayOpen(asked, host, locked, now)) return false;
      asked.push({ host, at: now, how: locked ? 'locked' : 'opened' });
      return true;
    });
    // Without a popup the number on the icon stays.
    if (open) await chrome.action.openPopup({ windowId: tab.windowId }).catch(() => undefined);
    return true;
  }

  chrome.runtime.onMessage.addListener((message: unknown, sender) => {
    const { tab, frameId, origin, id } = sender;
    if (id !== chrome.runtime.id || frameId !== 0 || tab?.id === undefined) return false;
    // The address comes from the browser. A page that says something else is not heard.
    if (origin === undefined || origin.startsWith('chrome-extension:')) return false;
    const attempt = attemptIn(message);
    if (attempt !== null) void take(tab.id, origin, attempt);
    return false;
  });

  const byId = async (id: string): Promise<{ tabId: number; offer: Kept } | undefined> => {
    const all = await change(({ offers }) => Object.entries(offers));
    const found = all.find(([, offer]) => offer.id === id);
    return found && { tabId: Number(found[0]), offer: found[1] };
  };

  return {
    /** Never with the password: that is only shown when the person asks for it. */
    async current(tabId: number): Promise<Offer | null> {
      const offer = await offerOf(tabId);
      if (offer === undefined) return null;
      const { status, entries } = (await ready).state();
      const { id, origin, username } = offer;
      const host = fillableHost(origin) ?? '';
      const shown = { id, origin, host, username, entryId: null };
      if (status === 'locked') return { ...shown, locked: true };
      const verdict = judge(offer, origin, entries);
      if (status !== 'unlocked' || verdict.kind === 'saved') {
        await drop(tabId);
        return null;
      }
      const entryId = verdict.kind === 'update' ? verdict.entryId : null;
      return { ...shown, locked: false, entryId };
    },
    async password(id: string): Promise<string | null> {
      const { status } = (await ready).state();
      return status === 'unlocked' ? ((await byId(id))?.offer.password ?? null) : null;
    },
    async later(id: string): Promise<void> {
      const found = await byId(id);
      if (found === undefined) return;
      const host = fillableHost(found.offer.origin) ?? '';
      await change(({ asked }) => asked.push({ host, at: Date.now(), how: 'later' }));
      await drop(found.tabId);
    },
    async never(id: string): Promise<void> {
      const found = await byId(id);
      const host = found && fillableHost(found.offer.origin);
      if (!found || !host) return;
      const hosts = [...new Set([...(await neverAsk()), host])].sort();
      await chrome.storage.local.set({ [NEVER]: hosts });
      await drop(found.tabId);
    },
    neverAsk,
    async askAgain(host: string): Promise<void> {
      const hosts = (await neverAsk()).filter((other) => other !== host);
      await chrome.storage.local.set({ [NEVER]: hosts });
    },
    async save({ id, entryId, ...choice }: SaveChoice): Promise<Result<unknown>> {
      const found = await byId(id);
      if (found === undefined) return fail('not_found');
      const { offer, tabId } = found;
      const client = await ready;
      const now = Date.now();
      let saved: Result<unknown>;
      if (entryId === null) {
        const typed: Record<string, string> = {
          username: choice.username.trim(),
          password: offer.password,
        };
        const content = emptyContent('login', now);
        saved = await client.saveEntry(choice.vaultId, null, {
          ...content,
          title: choice.title.trim(),
          urls: [choice.url.trim()].filter(Boolean),
          groupId: choice.groupId,
          fields: content.fields.map((f) => ({ ...f, value: typed[f.id] ?? '' })),
        });
      } else {
        // Only a login of the host where the password was typed.
        const entry = loginsFor(client.state().entries, offer.origin).find((e) => e.id === entryId);
        if (entry === undefined) return fail('not_allowed');
        const { content: base, vaultId } = entry;
        const fields = base.fields.map((f) =>
          f.id === 'password' ? { ...f, value: offer.password } : f,
        );
        if (!fields.some((f) => f.id === 'password')) return fail('not_allowed');
        // The client keeps the old password in the history.
        saved = await client.saveEntry(vaultId, { id: entryId, base }, { ...base, fields });
      }
      if (saved.ok) await drop(tabId);
      return saved.ok ? ok(undefined) : saved;
    },
  };
}
