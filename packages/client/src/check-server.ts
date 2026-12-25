import { API_VERSION, metaResponse } from '@besalock/core';

export type ServerCheck =
  | { ok: true }
  | { ok: false; reason: 'unreachable' | 'invalid_answer' | 'client_too_old' | 'server_too_old' };

/** Asks a server whether this client may talk to it. Network access is passed in for tests. */
export async function checkServer(baseUrl: string, fetcher: typeof fetch): Promise<ServerCheck> {
  let body: unknown;
  try {
    const response = await fetcher(new URL('/v1/meta', baseUrl));
    if (!response.ok) return { ok: false, reason: 'unreachable' };
    body = await response.json();
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
  const meta = metaResponse.safeParse(body);
  if (!meta.success) return { ok: false, reason: 'invalid_answer' };
  if (meta.data.oldestClientApiVersion > API_VERSION)
    return { ok: false, reason: 'client_too_old' };
  if (meta.data.apiVersion < API_VERSION) return { ok: false, reason: 'server_too_old' };
  return { ok: true };
}
