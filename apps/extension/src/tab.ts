import { readOrigin } from './page.ts';

/** Runs a function inside a page, in the extension's own isolated world. */
export async function run<T, A extends unknown[]>(
  target: chrome.scripting.InjectionTarget,
  func: (...args: A) => T,
  ...args: A
): Promise<{ result: T; documentId: string } | undefined> {
  const [frame] = await chrome.scripting.executeScript({ target, func, args });
  return frame && { result: frame.result as T, documentId: frame.documentId };
}

export interface TopDocument {
  origin: string;
  /** Exactly the document whose origin was checked. If the tab moves on, nothing is filled. */
  target: { tabId: number; documentIds: string[] };
}

/** Null for browser pages and the web store, which cannot be touched. */
export async function topDocument(tabId: number): Promise<TopDocument | null> {
  try {
    // Without a list of frames only the page itself is meant, never a frame inside it.
    const page = await run({ tabId }, readOrigin);
    if (page === undefined) return null;
    return { origin: page.result, target: { tabId, documentIds: [page.documentId] } };
  } catch {
    return null;
  }
}
