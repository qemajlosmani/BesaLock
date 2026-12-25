import { fail, fromBase64Url, ok, type PasskeyRequest, type Result } from '@besalock/client';

/** A passkey and the secret it gave. The secret opens the vaults, so it only goes to the client. */
export interface UsedPasskey {
  credentialId: string;
  prf: Uint8Array;
}

/** False when the browser says that it cannot, or when the address is not a name. */
export async function passkeysSupported(): Promise<boolean> {
  if (!('PublicKeyCredential' in globalThis) || !isSecureContext) return false;
  if (/^\[|^[\d.]+$/.test(location.hostname)) return false;
  // Older browsers do not answer this. Then the attempt itself shows whether it works.
  if (!('getClientCapabilities' in PublicKeyCredential)) return true;
  const can = await PublicKeyCredential.getClientCapabilities();
  return can['extension:prf'] !== false;
}

const reasonOf = (error: unknown) =>
  fail(
    error instanceof DOMException && error.name === 'InvalidStateError'
      ? 'passkey_exists'
      : 'passkey_cancelled',
  );

const allow = (credentialIds: string[]): PublicKeyCredentialDescriptor[] =>
  credentialIds.map((id) => ({ type: 'public-key', id: new Uint8Array(fromBase64Url(id) ?? []) }));

function secretOf(credential: PublicKeyCredential): Uint8Array | undefined {
  const first = credential.getClientExtensionResults().prf?.results?.first;
  if (first === undefined) return undefined;
  return ArrayBuffer.isView(first)
    ? new Uint8Array(first.buffer, first.byteOffset, first.byteLength).slice()
    : new Uint8Array(first);
}

/** The challenge is random and unused: signing in uses a key made from the secret instead. */
const challenge = () => crypto.getRandomValues(new Uint8Array(32));

export async function usePasskey(
  { prfInput }: PasskeyRequest,
  credentialIds: string[],
): Promise<Result<UsedPasskey>> {
  try {
    const credential = await navigator.credentials.get({
      publicKey: {
        challenge: challenge(),
        rpId: location.hostname,
        allowCredentials: allow(credentialIds),
        userVerification: 'required',
        extensions: { prf: { eval: { first: new Uint8Array(prfInput) } } },
      },
    });
    if (!(credential instanceof PublicKeyCredential)) return fail('passkey_cancelled');
    const prf = secretOf(credential);
    return prf === undefined
      ? fail('passkey_unsupported')
      : ok({ credentialId: credential.id, prf });
  } catch (error) {
    return reasonOf(error);
  }
}

/** Makes a passkey and proves that it can unlock. One that cannot is reported as useless. */
export async function createPasskey(
  request: PasskeyRequest,
  person: { email: string; appName: string },
  known: string[],
): Promise<Result<UsedPasskey>> {
  let credential: Credential | null;
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        challenge: challenge(),
        rp: { id: location.hostname, name: person.appName },
        user: {
          id: new Uint8Array(request.accountId),
          name: person.email,
          displayName: person.email,
        },
        // ES256, Ed25519 and RS256: whatever the authenticator has. We use only its secret.
        pubKeyCredParams: [-7, -8, -257].map((alg) => ({ type: 'public-key', alg })),
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        attestation: 'none',
        excludeCredentials: allow(known),
        extensions: { prf: { eval: { first: new Uint8Array(request.prfInput) } } },
      },
    });
  } catch (error) {
    return reasonOf(error);
  }
  if (!(credential instanceof PublicKeyCredential)) return fail('passkey_cancelled');
  const { id } = credential;
  const prf = secretOf(credential);
  if (prf !== undefined) return ok({ credentialId: id, prf });
  // Many authenticators give the secret only when the passkey is used, so it is used once.
  const enabled = credential.getClientExtensionResults().prf?.enabled === true;
  const used = enabled ? await usePasskey(request, [id]) : fail('passkey_unsupported');
  if (!used.ok) await forgetPasskey(id);
  return used;
}

/** Asks the browser to hide a passkey that opens nothing. Not every browser can. */
export async function forgetPasskey(credentialId: string): Promise<void> {
  if (!('PublicKeyCredential' in globalThis)) return;
  if (!('signalUnknownCredential' in PublicKeyCredential)) return;
  try {
    await PublicKeyCredential.signalUnknownCredential({ rpId: location.hostname, credentialId });
  } catch {
    // Only tidying up: the passkey stays in the browser and opens nothing.
  }
}
