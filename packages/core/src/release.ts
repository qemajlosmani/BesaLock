import { fromBase64Url, utf8ToBytes, verify } from '@besalock/crypto';
import * as z from 'zod';
import { PRODUCT_NAME } from './meta.ts';

declare const BESALOCK_RELEASE_KEY: string | undefined;

/**
 * Public key that signs releases, put in by the build from release/public-key.txt. Empty in
 * development and as long as there is none: then nothing claims to be checked.
 */
export const RELEASE_KEY: string =
  typeof BESALOCK_RELEASE_KEY === 'string' ? BESALOCK_RELEASE_KEY : '';

/** False in development, where nothing was put together by release/build.ts. */
export const IS_RELEASE = typeof BESALOCK_RELEASE_KEY === 'string';

const version = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
const filePath = z
  .string()
  .max(300)
  .regex(/^[\w@+-][\w@+.-]*(\/[\w@+-][\w@+.-]*)*$/);

/** Every file of a release. See docs/data-formats.md, "Release list". */
export const releaseList = z.strictObject({
  format: z.literal(1),
  product: z.literal(PRODUCT_NAME),
  version,
  files: z
    .array(
      z.strictObject({
        path: filePath,
        size: z
          .int()
          .min(0)
          .max(64 * 1024 * 1024),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .min(1)
    .max(5000)
    .refine((files) => new Set(files.map(({ path }) => path)).size === files.length),
});
export type ReleaseList = z.infer<typeof releaseList>;

/** `list` stays the exact text that was signed. */
export const releaseFile = z.strictObject({
  list: z.string().max(4 * 1024 * 1024),
  signature: z
    .string()
    .regex(/^[\w-]{86}$/)
    .nullable(),
});

/** Undefined unless this very list was signed with this key. */
export function readRelease(text: string, publicKey: string): ReleaseList | undefined {
  try {
    const { list, signature } = releaseFile.parse(JSON.parse(text));
    if (signature === null || publicKey === '') return undefined;
    const [keyBytes, signed] = [fromBase64Url(publicKey), fromBase64Url(signature)];
    if (keyBytes === undefined || signed === undefined) return undefined;
    return verify('release', keyBytes, utf8ToBytes(list), signed)
      ? releaseList.parse(JSON.parse(list))
      : undefined;
  } catch {
    return undefined;
  }
}

/** Below 0 when `a` is older than `b`. */
export function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((text) => text.split('.').map(Number));
  for (let i = 0; i < 3; i++) {
    const difference = (left?.[i] ?? 0) - (right?.[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
