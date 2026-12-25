import type { ErrorCode } from '@besalock/core';

const STATUS = {
  client_too_old: 426,
  invalid_request: 400,
  invalid_setup_code: 403,
  email_taken: 409,
  not_signed_in: 401,
  wrong_credentials: 401,
  too_many_attempts: 429,
  not_allowed: 403,
  not_a_member: 403,
  not_found: 404,
  version_conflict: 409,
  too_large: 413,
  internal: 500,
} as const satisfies Record<ErrorCode, number>;

/**
 * An expected "no". Thrown, because a refusal inside a transaction must undo everything before
 * it. Carries a code only, never data from the request.
 */
export class Refusal extends Error {
  readonly code: ErrorCode;
  /** Extra part of the answer, only for version conflicts. */
  readonly details: object;
  constructor(code: ErrorCode, details: object = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
  get status() {
    return STATUS[this.code];
  }
}
