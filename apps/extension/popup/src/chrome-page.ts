import type { Port, Result } from '@besalock/client';
import type { Offer } from '../../src/offer-rules.ts';
import type { CurrentPage, IconChoice } from './page.ts';

const ask = async <T>(request: object): Promise<Result<T>> =>
  chrome.runtime.sendMessage<object, Result<T>>(request);
const valueOf = <T>(result: Result<T | null>): T | null =>
  result.ok ? (result.value ?? null) : null;

export const chromePage: CurrentPage = {
  host: async () => valueOf(await ask<string | null>({ page: 'host' })),
  fill: (entryId) => ask({ page: 'fill', entryId }),
  typedLogin: async () =>
    valueOf(await ask<{ username: string; password: string } | null>({ page: 'read' })),
  icons: async (change = {}) =>
    valueOf(await ask<IconChoice>({ page: 'icons', ...change })) ?? {
      on: false,
      here: false,
      never: [],
    },
  offer: async () => valueOf(await ask<Offer | null>({ page: 'offer' })),
  offeredPassword: async (look) => valueOf(await ask<string | null>({ page: 'offer', look })) ?? '',
  saveOffer: (save) => ask({ page: 'save', save }),
  refuseOffer: async (id, how) => {
    await ask({ page: 'offer', [how]: id });
  },
  allowIcons: () =>
    chrome.permissions.request({
      origins: chrome.runtime.getManifest().optional_host_permissions ?? [],
    }),
  openWebsite: async (url) => {
    await chrome.tabs.create({ url, active: false });
  },
  openWebApp: async (server) => {
    await chrome.tabs.create({ url: server });
  },
  openSetup: async () => {
    await chrome.tabs.create({ url: chrome.runtime.getURL('popup/index.html#setup') });
  },
  isTab: () => location.hash === '#setup',
  allowServer: (server) => {
    const { protocol, hostname } = new URL(server);
    return chrome.permissions.request({ origins: [`${protocol}//${hostname}/*`] });
  },
};

export function connectToBackground(): Port {
  const connection = chrome.runtime.connect({ name: 'client' });
  return {
    post: (message) => {
      connection.postMessage(message);
    },
    listen: (receive) => {
      connection.onMessage.addListener((message: unknown) => {
        receive(message);
      });
      // Chrome stops the background script now and then. Start over with a fresh connection.
      connection.onDisconnect.addListener(() => {
        location.reload();
      });
    },
  };
}
