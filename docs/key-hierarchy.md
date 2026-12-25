# Key hierarchy (draft for review)

```text
passphrase + Secret Key ─┐
passkey (PRF) ───────────┼─► account key ─► user's private keys ─┐
recovery key ────────────┘                                       │
                                                                 ▼
company root key ─signs─► company log ─names─► public keys ◄─ wraps ─ vault key ─► entry key ─► entry
                                                    │
                                                 sign vault log and entries
```

| Key                       | Made by                      | Lives                                                                 | Changes when                       |
| ------------------------- | ---------------------------- | --------------------------------------------------------------------- | ---------------------------------- |
| Secret Key, 128 bit       | First device                 | Recovery kit; each device after setup                                 | User replaces it                   |
| Account key, 256 bit      | First device                 | Memory only; wrapped on the server                                    | Suspected theft of a device or kit |
| Signing key, Ed25519      | First device                 | Memory only; wrapped on the server                                    | With the account key               |
| Sharing key, X-Wing       | First device                 | Memory only; wrapped on the server                                    | With the account key               |
| Vault key, 256 bit        | Vault creator, then managers | Memory only; wrapped for each member                                  | A member is removed, or on demand  |
| Entry key, 256 bit        | Author of a version          | Memory only; wrapped by the vault key                                 | Every write                        |
| Company root key, Ed25519 | First owner                  | Memory only, while used; wrapped for each owner                       | An owner leaves                    |
| Release key, Ed25519      | Whoever publishes BesaLock   | Key file with a passphrase, never on the server or in the source code | It is lost or stolen               |

## What each event does

- **Change the passphrase:** the account key is wrapped again. Entries are untouched. An old copy of the server's database can still be opened with the old passphrase and Secret Key.
- **Add or remove a passkey:** one more wrapped copy of the account key is stored, or deleted. A device that was offline since then still opens with a removed passkey until it reaches the server.
- **Make a new recovery kit:** the account key is wrapped with a new recovery key, and the old wrapped copy is deleted. The account key and the Secret Key stay the same. So the old kit still opens an old copy of the server's database, and with the account key from it also newer data, if somebody gets that too.
- **Remove a person from a vault:** new vault key for everyone who stays, entry keys wrapped again. The person keeps whatever they already read, so the interface offers to list passwords worth changing.
- **Remove a person from the company:** revoked in the company log, then removed from every vault.
- **An owner leaves:** also a new root key, signed by the old one.
- **Lose a device:** end its session. If it was unlocked, or its passphrase is known, also replace the account key and vault keys.
- **Lose passphrase, passkey and kit:** private entries are gone for good, unless company recovery is agreed on, see below.

- **Lose the release key:** make a new one. Browsers that know the old key refuse releases signed with the new one, until the person deletes the website data and adds the device again with the recovery kit.

## Where keys may be

Unlocked keys stay in memory: a web worker in the web app, `chrome.storage.session` in the extension, the process in the CLI. The Secret Key is stored on the device in readable form. It protects against a stolen server database, not against a stolen device; that is the passphrase's job.
On disk clients keep only sealed boxes, signed records and the highest versions seen.

## Open: company recovery

An owner can help someone who lost everything only if a copy of that person's account key is wrapped for the owners. Owners could then open that person's private vault too. Options:

1. Recovery covers shared vaults only; private vaults depend on the kit. **Proposed.**
2. Recovery covers everything, and each person sees this clearly when joining.

With option 1 the owner issues a new account for the same person, and managers add it to the vaults again. That needs no extra keys.
