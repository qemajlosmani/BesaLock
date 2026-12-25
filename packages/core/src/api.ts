import { fromBase64Url } from '@besalock/crypto';
import * as z from 'zod';

/**
 * The HTTP API under /v1. The server checks requests with these schemas and clients check the
 * answers. Bytes travel as Base64url. Nothing here can carry a passphrase, a Secret Key, an
 * unwrapped key or readable content.
 */

const base64 = z.string().regex(/^[A-Za-z0-9_-]*$/);
const bytes = (length: number) =>
  base64
    .length(Math.ceil((length * 4) / 3))
    .refine((text) => fromBase64Url(text)?.length === length);
const bytesUpTo = (limit: number) =>
  base64
    .min(1)
    .max(Math.ceil((limit * 4) / 3))
    .refine((text) => fromBase64Url(text) !== undefined);

/** Largest encrypted content of one entry. */
export const MAX_CONTENT = 1024 * 1024;
/** Most records the server takes or sends in one list. */
const MAX_LIST = 100_000;

export const apiId = bytes(16);
const hashBytes = bytes(32);
const version = z.int().min(1);
const epoch = z.int().min(1).max(0xffffffff);
const email = z.email().max(254);

export const apiSigned = z.strictObject({ record: bytesUpTo(4000), signature: bytes(64) });
export type ApiSigned = z.infer<typeof apiSigned>;

export const apiDevice = z.strictObject({ deviceId: apiId, name: z.string().min(1).max(100) });

export const authMethod = z.enum(['passphrase', 'recovery']);
export type AuthMethod = z.infer<typeof authMethod>;
export const apiMethod = z.strictObject({
  method: authMethod,
  methodId: apiId,
  /** Public key that checks sign-ins. */
  authKey: bytes(32),
  wrappedAccountKey: bytes(106),
});
export type ApiMethod = z.infer<typeof apiMethod>;

/** Most passkeys of one person. */
export const MAX_PASSKEYS = 8;
/** One more way to open the account key. The name is chosen by the person, like a device name. */
export const apiPasskey = z.strictObject({
  methodId: apiId,
  authKey: bytes(32),
  wrappedAccountKey: bytes(106),
  /** Tells the browser which passkey to ask for. */
  credentialId: bytesUpTo(1023),
  name: z.string().min(1).max(100),
  createdAt: z.int().min(0),
});
export type ApiPasskey = z.infer<typeof apiPasskey>;
export const signInMethod = z.enum([...authMethod.options, 'passkey']);
export type SignInMethod = z.infer<typeof signInMethod>;

export const apiAccountSetup = z.strictObject({
  accountId: apiId,
  secrets: bytes(138),
  passphrase: apiMethod.extend({ method: z.literal('passphrase') }),
  recovery: apiMethod.extend({ method: z.literal('recovery') }),
  device: apiDevice,
});
export type ApiAccountSetup = z.infer<typeof apiAccountSetup>;

const apiWrap = z.strictObject({ recipientId: apiId, wrapped: bytes(1226) });
export const apiSnapshot = z
  .array(z.strictObject({ entryId: apiId, version, hash: hashBytes }))
  .max(MAX_LIST);
export const apiVaultRecord = apiSigned.extend({
  wraps: z.array(apiWrap).max(1000),
  snapshot: apiSnapshot.nullable(),
});
export type ApiVaultRecord = z.infer<typeof apiVaultRecord>;

const apiVaultInfo = z.strictObject({ epoch, box: bytesUpTo(4096) });
export const apiVaultSetup = z.strictObject({
  vaultId: apiId,
  record: apiVaultRecord,
  info: apiVaultInfo,
});
export type ApiVaultSetup = z.infer<typeof apiVaultSetup>;

export const apiSession = z.strictObject({ token: bytes(32) });

export const createCompanyRequest = z.strictObject({
  serverCode: z.string().max(100),
  companyId: apiId,
  account: apiAccountSetup,
  record: apiSigned,
  /** Second record of the company log. Null for a company without a name. */
  name: apiSigned.nullable(),
  rootWrap: bytes(1226),
  vault: apiVaultSetup,
});
export type CreateCompanyRequest = z.infer<typeof createCompanyRequest>;

export const challengeRequest = z.strictObject({ accountId: apiId });
export const challengeResponse = z.strictObject({ challenge: bytes(32) });
export const signInRequest = z.strictObject({
  accountId: apiId,
  method: signInMethod,
  challenge: bytes(32),
  signature: bytes(64),
  device: apiDevice,
});
export const accountKeysResponse = z.strictObject({
  accountId: apiId,
  companyId: apiId,
  email,
  secrets: bytes(138),
  methods: z.array(apiMethod).max(10),
  /** Absent in what older clients stored. */
  passkeys: z.array(apiPasskey).max(MAX_PASSKEYS).default([]),
});
export type AccountKeys = z.infer<typeof accountKeysResponse>;
export const signInResponse = z.strictObject({ token: bytes(32), keys: accountKeysResponse });

/** A new passphrase has to be approved with a fresh signature by an existing method. */
export const replacePassphraseRequest = z.strictObject({
  approvedBy: authMethod,
  challenge: bytes(32),
  signature: bytes(64),
  passphrase: apiMethod.extend({ method: z.literal('passphrase') }),
});

/** Sealed with the account key, see "Recovery kit" in docs/data-formats.md. */
const kitNote = bytesUpTo(1000);
const recoveryMethod = apiMethod.extend({ method: z.literal('recovery') });
export const recoveryResponse = z.strictObject({
  recovery: recoveryMethod,
  /** Null until a person has confirmed the kit with this key. */
  note: kitNote.nullable(),
});
export type ApiRecovery = z.infer<typeof recoveryResponse>;
/** Only the passphrase may approve it. A passkey or the old kit is not enough. */
export const replaceRecoveryRequest = z.strictObject({
  approvedBy: z.literal('passphrase'),
  challenge: bytes(32),
  signature: bytes(64),
  /** The method it takes the place of, so that the slower one of two devices is refused. */
  replaces: apiId,
  recovery: recoveryMethod,
  note: kitNote,
});
export type ReplaceRecoveryRequest = z.infer<typeof replaceRecoveryRequest>;
export const kitNoteRequest = z.strictObject({ methodId: apiId, note: kitNote });

/** Needs a fresh signature: an open session alone must not add a new way in. */
export const addPasskeyRequest = z.strictObject({
  approvedBy: authMethod,
  challenge: bytes(32),
  signature: bytes(64),
  passkey: apiPasskey.omit({ createdAt: true }),
});

export const devicesResponse = z.strictObject({
  devices: z.array(
    z.strictObject({
      deviceId: apiId,
      name: z.string(),
      createdAt: z.int(),
      lastSeenAt: z.int(),
      current: z.boolean(),
    }),
  ),
});

export const createInvitationRequest = z.strictObject({ invitationId: apiId, email });
export const invitationAnswer = z.strictObject({
  userId: apiId,
  signingKey: bytes(32),
  sharingKey: bytes(1216),
  mac: bytes(32),
});
export const invitationsResponse = z.strictObject({
  invitations: z.array(
    z.strictObject({
      invitationId: apiId,
      email: z.string(),
      createdAt: z.int(),
      expiresAt: z.int(),
      answer: invitationAnswer.nullable(),
    }),
  ),
});
export const openInvitationResponse = z.strictObject({
  companyId: apiId,
  email,
  companyLog: z.array(apiSigned).max(MAX_LIST),
});
export const acceptInvitationRequest = z.strictObject({
  account: apiAccountSetup,
  signingKey: bytes(32),
  sharingKey: bytes(1216),
  mac: bytes(32),
});

export const appendCompanyRequest = z.strictObject({
  record: apiSigned,
  /** Set when the record adds an invited person. */
  invitationId: apiId.nullable(),
  /** Root key wrapped for owners: for the new owner, or for all after a change of the root key. */
  rootWraps: z.array(apiWrap).max(1000),
});
export type AppendCompanyRequest = z.infer<typeof appendCompanyRequest>;

export const appendVaultRequest = z.strictObject({
  record: apiVaultRecord,
  /** With a new vault key: every entry key again, and the name. */
  rekey: z
    .strictObject({
      entryKeys: z.array(z.strictObject({ entryId: apiId, wrappedKey: bytes(106) })).max(MAX_LIST),
      info: bytesUpTo(4096),
    })
    .nullable(),
});
export type AppendVaultRequest = z.infer<typeof appendVaultRequest>;
export const renameVaultRequest = apiVaultInfo;

export const apiEntry = apiSigned.extend({
  entryId: apiId,
  version,
  /** Number of the vault key that wraps the entry key now. */
  keyEpoch: epoch,
  wrappedKey: bytes(106).nullable(),
  content: bytesUpTo(MAX_CONTENT).nullable(),
});
export type ApiEntry = z.infer<typeof apiEntry>;

export const putEntryRequest = z.strictObject({
  baseVersion: z.int().min(0),
  record: apiSigned,
  keyEpoch: epoch,
  wrappedKey: bytes(106),
  content: bytesUpTo(MAX_CONTENT),
});
export type PutEntryRequest = z.infer<typeof putEntryRequest>;
export const deleteEntryRequest = z.strictObject({ baseVersion: version, record: apiSigned });

export const syncResponse = z.strictObject({
  cursor: z.int().min(0),
  /** False until an owner has added this person to the company log. */
  active: z.boolean(),
  /** New records only: those after the position the client named. */
  companyLog: z.array(apiSigned).max(MAX_LIST),
  rootWrap: bytes(1226).nullable(),
  vaults: z
    .array(
      z.strictObject({
        vaultId: apiId,
        info: apiVaultInfo,
        log: z.array(apiVaultRecord).max(MAX_LIST),
        /** Version of every entry, also the unchanged ones, so that a missing one is noticed. */
        versions: z.record(z.string(), version),
        /** Entries changed since the cursor. */
        entries: z.array(apiEntry).max(MAX_LIST),
      }),
    )
    .max(10_000),
  /** Vaults the person was removed from, with the signed record that did it. */
  ended: z
    .array(z.strictObject({ vaultId: apiId, log: z.array(apiVaultRecord).max(MAX_LIST) }))
    .max(10_000),
});
export type SyncResponse = z.infer<typeof syncResponse>;

export const activityResponse = z.strictObject({
  activity: z.array(
    z.strictObject({
      id: z.int(),
      at: z.int(),
      actorId: apiId.nullable(),
      action: z.string(),
      vaultId: apiId.nullable(),
      subjectId: apiId.nullable(),
    }),
  ),
});

export const errorCode = z.enum([
  'client_too_old',
  'invalid_request',
  'invalid_setup_code',
  'email_taken',
  'not_signed_in',
  'wrong_credentials',
  'too_many_attempts',
  'not_allowed',
  'not_a_member',
  'not_found',
  'version_conflict',
  'too_large',
  'internal',
]);
export type ErrorCode = z.infer<typeof errorCode>;
export const errorResponse = z.strictObject({ code: errorCode });
export const conflictResponse = z.strictObject({
  code: z.literal('version_conflict'),
  current: apiEntry.nullable(),
});

/** Header with the API version of the client. */
export const CLIENT_VERSION_HEADER = 'x-besalock-api';
