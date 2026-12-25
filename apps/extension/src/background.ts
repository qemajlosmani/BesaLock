import {
  BesaClient,
  fail,
  ok,
  serveClient,
  type DeviceStorage,
  type Result,
} from '@besalock/client';
import { startIcons } from './icons.ts';
import { isOfferRequest, type OfferRequest } from './offer-rules.ts';
import { startOffers } from './offers.ts';
import { fillLogin, readLogin } from './page.ts';
import { fillableHost, isPageRequest, loginFor, type PageRequest } from './rules.ts';
import { run, topDocument } from './tab.ts';

/** Seconds without any input on this computer until the extension locks. */
const LOCK_AFTER = 10 * 60;

// Scripts inside websites, even our own, must never read these areas.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
void chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

const area = (storage: chrome.storage.StorageArea, key: string): DeviceStorage => ({
  read: async () => {
    const value: unknown = (await storage.get(key))[key];
    return typeof value === 'string' ? value : null;
  },
  write: (text) => storage.set({ [key]: text }),
  clear: () => storage.remove(key),
});

// Chrome stops this script when it is idle. The session area keeps it unlocked until the
// browser closes, and is never written to the disk.
const ready = BesaClient.start({
  storage: area(chrome.storage.local, 'device'),
  session: area(chrome.storage.session, 'accountKey'),
  fetch: fetch.bind(globalThis),
  now: () => Date.now(),
  deviceName: /Edg\//.test(navigator.userAgent) ? 'Edge extension' : 'Chrome extension',
  live: false,
  leakChecks: true,
});

chrome.idle.setDetectionInterval(LOCK_AFTER);
chrome.idle.onStateChanged.addListener((state) => {
  if (state !== 'active') void ready.then((client) => client.lock());
});

/** Only our own popup may talk to this script. */
const isPopup = (sender: chrome.runtime.MessageSender | undefined): boolean =>
  sender?.id === chrome.runtime.id &&
  sender.url?.startsWith(chrome.runtime.getURL('popup/')) === true;

chrome.runtime.onConnect.addListener((connection) => {
  if (!isPopup(connection.sender)) {
    connection.disconnect();
    return;
  }
  let receive: (message: unknown) => void = () => undefined;
  const early: unknown[] = [];
  let open = true;
  let stop: () => void = () => undefined;
  connection.onMessage.addListener((message) => {
    early.push(message);
    receive(message);
  });
  connection.onDisconnect.addListener(() => {
    open = false;
    stop();
  });
  void ready.then((client) => {
    if (!open) return;
    stop = serveClient(client, {
      post: (message) => {
        if (open) connection.postMessage(message);
      },
      listen: (listener) => {
        early.splice(0).forEach(listener);
        receive = listener;
      },
    });
    if (client.state().status !== 'new') void client.sync();
  });
});

/** The icon in the toolbar is grey while locked. After a start of the browser it is that at first. */
let toolbar = '';
const showToolbar = (status: string) => {
  const look = status === 'locked' ? 'locked-' : '';
  if (toolbar === look + 'shown') return;
  toolbar = look + 'shown';
  void chrome.action.setIcon({
    path: { 16: `/icons/${look}16.png`, 32: `/icons/${look}32.png` },
  });
};
void ready.then((client) => {
  showToolbar(client.state().status);
  client.subscribe(({ status }) => {
    showToolbar(status);
  });
});

const icons = startIcons(ready);
const offers = startOffers(ready, async (host) => {
  const { on, here } = await icons.read(host);
  return on && here;
});

async function answerOffer(request: OfferRequest): Promise<Result<unknown>> {
  if (request.page === 'save') return offers.save(request.save);
  if (request.look !== undefined) return ok(await offers.password(request.look));
  if (request.later !== undefined) return ok(await offers.later(request.later));
  if (request.never !== undefined) return ok(await offers.never(request.never));
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return ok(tab?.id === undefined ? null : await offers.current(tab.id));
}

async function answer(request: PageRequest): Promise<Result<unknown>> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.id === undefined) return ok(null);
  const page = await topDocument(tab.id);
  const host = page && fillableHost(page.origin);
  if (request.page === 'icons') {
    if (request.on !== undefined || request.here !== undefined) await icons.change(host, request);
    if (request.askAgain !== undefined) await offers.askAgain(request.askAgain);
    return ok({ ...(await icons.read(host)), never: await offers.neverAsk() });
  }
  if (page === null) return ok(null);
  if (request.page === 'host') return ok(host);
  const { target } = page;
  if (request.page === 'read') return ok(host && (await run(target, readLogin))?.result);

  const client = await ready;
  const entry = client.state().entries.find((e) => e.id === request.entryId);
  const login = loginFor(entry, page.origin);
  if (login === null) return fail('not_allowed');
  const filled = await run(target, fillLogin, login.username, login.password);
  return filled?.result.length ? ok(undefined) : fail('no_login_form');
}

chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
  if (!isPopup(sender)) return false;
  const work = isPageRequest(message)
    ? answer(message)
    : isOfferRequest(message)
      ? answerOffer(message)
      : null;
  if (work === null) return false;
  work.then(respond, () => {
    respond(fail('no_login_form'));
  });
  return true;
});
