import { BesaClient, serveClient, type DeviceStorage } from '@besalock/client';
import { deviceName } from './device-name.ts';

/** The keys live only in this worker. The page gets what it shows and nothing else. */
class IndexedDbStorage implements DeviceStorage {
  async #use<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('besalock', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('device');
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(request.error ?? new Error('IndexedDB'));
      };
    });
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction('device', mode, { durability: 'strict' });
        const request = work(transaction.objectStore('device'));
        transaction.oncomplete = () => {
          resolve(request.result);
        };
        transaction.onabort = () => {
          reject(transaction.error ?? new Error('IndexedDB'));
        };
      });
    } finally {
      db.close();
    }
  }
  async read(): Promise<string | null> {
    const text: unknown = await this.#use('readonly', (store) => store.get('state'));
    return typeof text === 'string' ? text : null;
  }
  async write(text: string): Promise<void> {
    await this.#use('readwrite', (store) => store.put(text, 'state'));
  }
  async clear(): Promise<void> {
    await this.#use('readwrite', (store) => store.clear());
  }
}

const client = await BesaClient.start({
  storage: new IndexedDbStorage(),
  fetch: fetch.bind(globalThis),
  now: () => Date.now(),
  deviceName: deviceName(navigator.userAgent),
  live: true,
  leakChecks: true,
});
const page = globalThis as unknown as MessagePort;
serveClient(client, {
  post: (message) => {
    page.postMessage(message);
  },
  listen: (receive) => {
    page.onmessage = ({ data }) => {
      receive(data);
    };
  },
});
