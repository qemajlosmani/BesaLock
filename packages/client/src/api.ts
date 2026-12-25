import { API_VERSION, CLIENT_VERSION_HEADER, errorCode, type ErrorCode } from '@besalock/core';
import * as z from 'zod';
import { fail, ok, type FailReason, type Result } from './contract.ts';

const REASONS: Record<ErrorCode, FailReason> = {
  client_too_old: 'client_too_old',
  invalid_request: 'invalid_answer',
  invalid_setup_code: 'invalid_setup_code',
  email_taken: 'email_taken',
  not_signed_in: 'session_ended',
  wrong_credentials: 'wrong_credentials',
  too_many_attempts: 'too_many_attempts',
  not_allowed: 'not_allowed',
  not_a_member: 'not_allowed',
  not_found: 'not_found',
  version_conflict: 'conflict',
  too_large: 'invalid_answer',
  internal: 'unreachable',
};
export const nothing = z.strictObject({});
const refusal = z.object({ code: errorCode });

/** Talks to one server. Every answer is checked against its schema. */
export class Api {
  readonly server: string;
  readonly #fetch: typeof fetch;
  token: string | null = null;

  constructor(server: string, fetcher: typeof fetch) {
    this.server = server;
    this.#fetch = fetcher;
  }

  request(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
    const headers: Record<string, string> = { [CLIENT_VERSION_HEADER]: String(API_VERSION) };
    if (this.token !== null) headers['authorization'] = `Bearer ${this.token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const fetcher = this.#fetch;
    return fetcher(`${this.server}/v1${path}`, {
      method,
      headers,
      // The origin we sign is the one we really talk to, so nobody may send us elsewhere.
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(signal === undefined ? {} : { signal }),
    });
  }

  async call<T>(
    method: string,
    path: string,
    schema: z.ZodType<T>,
    body?: unknown,
  ): Promise<Result<T>> {
    let answer: unknown;
    let succeeded: boolean;
    try {
      const response = await this.request(method, path, body, AbortSignal.timeout(30_000));
      succeeded = response.ok;
      answer = await response.json();
    } catch {
      return fail('unreachable');
    }
    if (succeeded) {
      const parsed = schema.safeParse(answer);
      return parsed.success ? ok(parsed.data) : fail('invalid_answer');
    }
    const parsed = refusal.safeParse(answer);
    return fail(parsed.success ? REASONS[parsed.data.code] : 'unreachable');
  }
}
