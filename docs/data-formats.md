# Data formats, version 1 (draft for review)

Every format here can be rebuilt byte by byte from this page. It has not been reviewed by an outside expert yet, and the review can still change it.
Fixed test vectors for the formats are in `packages/crypto/src/testing/vectors.json`.

## Conventions

- `a || b` joins bytes. Integers are unsigned and big-endian (`u8`, `u32`, `u64`). Text is UTF-8.
- `lp(x)` is `u32(length of x) || x`.
- IDs are 16 random bytes, made by the client. Random bytes come from the platform generator.
- `H` is SHA-256. `HKDF(key, salt, info)` is HKDF-SHA-256 with 32 bytes of output unless stated.
- A reader refuses unknown format numbers, unknown types, wrong lengths and left-over bytes.
- Fields marked _checked_ are compared with what the client asked for, never just accepted.

## Sealed box

The only way anything is encrypted. `key` is 32 bytes, `context` is fixed per type.

| Field      | Bytes  | Content                                             |
| ---------- | ------ | --------------------------------------------------- |
| format     | 1      | `0x01`                                              |
| type       | 1      | see table below                                     |
| nonce      | 24     | random                                              |
| commitment | 32     | `HKDF(key, nonce, "besalock/v1/commit/" \|\| type)` |
| ciphertext | n + 16 | XChaCha20-Poly1305 with tag                         |

- Encryption key: `HKDF(key, nonce, "besalock/v1/seal/" || type)`. In both labels the type is two lower-case hex digits.
- Associated data: `format || type || commitment || context`.
- Overhead: 74 bytes.
- To open: check format and type, recompute and compare the commitment, then decrypt. Any failure gives the same error.

The commitment is needed because XChaCha20-Poly1305 alone allows a ciphertext that opens under two different keys.

| Type | Contains              | Key         | Context                                                                        |
| ---- | --------------------- | ----------- | ------------------------------------------------------------------------------ |
| `01` | Account key (32)      | Unlock key  | `accountId \|\| u8(method) \|\| methodId`                                      |
| `02` | User secrets (64)     | Account key | `accountId`                                                                    |
| `03` | Vault key (32)        | From X-Wing | `vaultId \|\| u32(epoch) \|\| recipientId \|\| H(recipient X-Wing public key)` |
| `04` | Entry key (32)        | Vault key   | `vaultId \|\| entryId \|\| u64(version) \|\| u32(epoch)`                       |
| `05` | Entry content         | Entry key   | `vaultId \|\| entryId \|\| u64(version)`                                       |
| `06` | Vault name            | Vault key   | `vaultId \|\| u32(epoch)`                                                      |
| `07` | Company root key (32) | From X-Wing | `companyId \|\| ownerId \|\| H(owner X-Wing public key)`                       |
| `08` | Export file           | See below   | the 25 bytes before the box                                                    |
| `09` | Notes of a device     | Account key | `accountId`                                                                    |
| `0a` | Note about the kit    | Account key | `accountId`                                                                    |

`method` is 1 for passphrase, 2 for passkey, 3 for recovery key. `methodId` is 16 random bytes made when the method is added.

### Notes of a device

Box `09` stays on the device and is never sent. It holds the answers of Have I Been Pwned, padded like an entry:

`{ schema: 1, on, failedAt, results: [[mark, count, time], …] }`

A mark recognises a password without storing it: `HKDF(accountKey, password, "besalock/v1/password-mark")`, first 16 bytes, Base64url. The SHA-1 hash the service needs is computed for each question and never stored. A box that does not open is dropped, and every password counts as not checked.

## Unlocking

**Passphrase and Secret Key** (Secret Key: 16 random bytes)

```text
salt    = HKDF(secretKey, accountId, "besalock/v1/argon-salt"), first 16 bytes
stretch = Argon2id(NFKC(passphrase), salt, 64 MiB, 3 passes, 1 lane), 32 bytes
unlock  = HKDF(stretch || secretKey, accountId, "besalock/v1/unlock")
auth    = HKDF(stretch || secretKey, accountId, "besalock/v1/auth")
```

`unlock` opens box `01`. `auth` is the seed of an Ed25519 key used only for signing in.
The salt is derived, so the client needs nothing from the server before it has proved who it is.
The Argon2id values belong to format 1. A change means a new format number, never a value sent by the server.

**Passkey:** `unlock = HKDF(prfOutput, accountId, "besalock/v1/unlock-passkey")`. The PRF input is `H("besalock/v1/prf" || accountId)`. `auth = HKDF(prfOutput, accountId, "besalock/v1/auth-passkey")` signs in the same way as with a passphrase.

- The PRF output is 32 bytes. The client always computes the PRF input itself and never takes one from the server.
- The passkey has to check the person (user verification). Its address (RP ID) is the host of the web app, so it works at no other address.
- An authenticator without PRF is refused, because its passkey could sign in but not open anything.
- The server keeps, for each passkey: `methodId`, public sign-in key, box `01`, credential ID, name, and when it was added. At most 8 per person.
- Adding one needs a fresh signature made with the passphrase. A device must already be set up with the Secret Key and the company pin, so a passkey never replaces the setup code.
- The server does not check the passkey's own signature. That check would need a WebAuthn parser and, for some authenticators, RSA on the server, and it would protect nothing more: whoever has the PRF output can open the account key anyway.

**Recovery key** (32 random bytes): `unlock` and `auth` are `HKDF(recoveryKey, accountId, "besalock/v1/unlock-recovery")` and `".../auth-recovery"`.

**Setup code** for a new device, written in Crockford Base32 in groups of five:

`u8(1) || u8(length) || server origin || accountId || Secret Key || company pin (16) || check (4)`

The **company pin** is the first 16 bytes of `H(first root public key)`. It never changes, because later root keys are signed by earlier ones. With it a new device recognises the real company log. Without it, a hostile server could show a new device an invented company. The check is the first 4 bytes of `H` over everything before it and only catches typing mistakes.

**Recovery kit** (printed): the setup code and the recovery key, which is written as `u8(1) || key (32) || check (4)` in the same way. The kit alone opens the account, and the page must say so.

**A new kit** takes the place of the old one in this order:

1. The person types the passphrase. A passkey or the old kit does not approve it. The client makes a new recovery key and a new method 3 with a new `methodId` and a box `01`, and shows the kit. All of it is in memory only, and the old kit stays valid.
2. The person types the last four characters. Only now the client sends `PUT /v1/account/recovery`: a fresh signature made with the passphrase, the `methodId` that is replaced, the new method, and the note below. The server changes all of it at once. If another device was faster, `replaces` is no longer right and the server answers with a conflict.
3. The client asks for the method (`GET /v1/account/recovery`) and compares. The word of the server alone does not count.

Before step 2 the client writes the new `methodId` to the device as not certain. If the connection or the device fails, it tells the person to keep both kits until the server has shown which one counts.

The setup code does not change, because the Secret Key does not.

**Note about the kit** in box `0a`, padded like an entry: `{ schema: 1, methodId, mark, count, confirmedAt }`

- `mark` is `H(sign-in key || box 01)` of the recovery method, Base64url. `count` is one higher with every kit. The time is only shown and decides nothing.
- The server stores the note but cannot write one. A note counts only for exactly the method it names. Without one the kit counts as not confirmed, and the clients remind the person.
- Each device remembers the newest method and note it has seen. It takes another method only with a note that has a higher `count`. Anything else it reports.
- The kit of the setup gets its note with `PUT /v1/account/recovery/note`, after its last four characters were typed.

**User secrets** in box `02`: `Ed25519 seed (32) || X-Wing seed (32)`.

## Wrapped vault key

`X-Wing ciphertext (1120) || box 03`, together 1226 bytes.
The box key is `HKDF(sharedSecret, H(X-Wing ciphertext), "besalock/v1/vault-wrap")`. Company root keys (box `07`) use the label `"besalock/v1/root-wrap"`.

A wrapped key does not prove who made it. The client accepts it only if its hash is part of a valid membership record.

## Signatures

Ed25519 over `label || record`. Labels stop a signature from being reused elsewhere:

- `besalock/v1/sig/auth`
- `besalock/v1/sig/company-log`
- `besalock/v1/sig/vault-log`
- `besalock/v1/sig/entry`
- `besalock/v1/sig/release`

No label is the beginning of another. A record's **hash** is `H(label || record || signature)`.

## Signing in

The server sends 32 random bytes, valid once and for 60 seconds. The client signs:

`lp(server origin) || accountId || deviceId || challenge`

The client fills in the origin it really connected to, so a signature obtained by a fake server is useless at the real one. The session token is 32 random bytes; the server stores only its hash.

## Company log

The list of who belongs to the company. Signed by the root key, each record contains the hash of the one before.

| Field        | Bytes | Notes                                                                                     |
| ------------ | ----- | ----------------------------------------------------------------------------------------- |
| format       | 1     | `0x01`                                                                                    |
| companyId    | 16    | _checked_                                                                                 |
| seq          | 8     | starts at 1, no gaps                                                                      |
| prevHash     | 32    | zeros for the first record                                                                |
| action       | 1     | 1 found, 2 add user, 3 revoke user, 4 change role, 5 replace root key, 6 name the company |
| userId       | 16    | who it is about                                                                           |
| role         | 1     | 1 member, 2 owner                                                                         |
| signing key  | 32    | zeros when not used                                                                       |
| X-Wing key   | 1216  | zeros when not used                                                                       |
| new root key | 32    | for actions 1 and 5, else zeros                                                           |
| time         | 8     | milliseconds, for display only                                                            |
| email        | lp    | for display only; the company name for action 6                                           |

Record 1 adds the founder as an owner, with their public keys. It is signed by the root key it introduces. Action 5 is signed by the old root key.

**Company name:** the newest action 6 counts. A new company gets it as record 2, together with record 1. Companies from before API version 2 have no such record: clients then show the server address, and an owner can add a name. The name is public to the server, like the emails. Each device keeps the checked name in readable form for the lock screen.

Rules a client applies to every record:

1. `seq` rises by 1 and `prevHash` fits. The signature fits the root key valid before the record.
2. A user ID is added once. A revoked user never comes back under the same ID.
3. Actions 3 and 4 need a user who is not revoked. The last owner cannot be revoked or demoted.
4. Fields an action does not use are zeros: `userId` for actions 5 and 6, `role` for actions 3, 5 and 6, both keys except for actions 1 and 2.
5. A company name has 1 to 100 characters (UTF-16 units), no space at either end, and no control, format or line-break characters.

**Safety code:** 24 digits, each group of four being `u32 mod 10000` over the first 24 bytes of `H("besalock/v1/safety-code" || userId || signing key || X-Wing key)`. Two people can compare it by phone.

**Invitation:** the link carries, after `#`, `u8(1) || invitationId || secret (16) || companyId || H(current root public key)`. The secret is the first 16 bytes of `HKDF(root key, H(invitationId || lower-case email), "besalock/v1/invite-secret")`, so a server cannot swap the emails of two invitations, any owner can check the answer and nobody has to store it. The new user sends their public keys with `HMAC-SHA-256(HKDF(secret, invitationId, "besalock/v1/invite"), userId || signing key || X-Wing key)`. The owner's client checks this before it signs action 2. The new user's client checks the root key against the link and keeps the company pin.

## Vault log

Who may use a vault. Signed by a manager of that vault.

| Field        | Bytes | Notes                                                     |
| ------------ | ----- | --------------------------------------------------------- |
| format       | 1     | `0x01`                                                    |
| vaultId      | 16    | _checked_                                                 |
| companyId    | 16    | _checked_                                                 |
| seq          | 8     | starts at 1, no gaps                                      |
| prevHash     | 32    | zeros for the first record                                |
| action       | 1     | 1 create, 2 add, 3 remove, 4 change role, 5 new vault key |
| subjectId    | 16    | who it is about, zeros for action 5                       |
| role         | 1     | 0 none, 1 reader, 2 editor, 3 manager                     |
| epoch        | 4     | number of the vault key valid after this record           |
| wrapsHash    | 32    | hash of the new wrapped keys, zeros if none               |
| snapshotHash | 32    | hash of the vault's state, zeros if epoch unchanged       |
| companySeq   | 8     | newest company record the author had seen                 |
| companyHash  | 32    | its hash                                                  |
| actorId      | 16    | who signs                                                 |
| time         | 8     | for display only                                          |

Rules a client applies to every record:

1. The actor was a manager before this record. For action 1 the actor is the subject, with role 3 and epoch 1.
2. Actions 3 and 5 raise the epoch by exactly 1 and bring a wrapped key for every remaining member. So does action 4 when an editor or manager becomes a reader: otherwise that person could still write with an old log position, together with the server. All other changes keep the epoch. Action 2 brings one wrapped key for the new member, action 1 one for the creator.
3. Removing or demoting the last manager is refused. Action 2 needs someone who is not a member yet, actions 3 and 4 need a member.
4. Actors, and the subjects of actions 1, 2 and 4, hold a valid, unrevoked entry in the company log at `companySeq`. The subject of action 3 may already be revoked, because that person still has to be removed. `companyHash` fits, and `companySeq` never decreases.

`wrapsHash = H(for each recipient, sorted by ID: recipientId || lp(wrapped key))`.
`snapshotHash = H(for each entry, sorted by ID: entryId || u64(version) || entry record hash)`. Deleted entries are included. The server keeps the list itself and sends it with the record.

## Entry record

| Field       | Bytes | Notes                                             |
| ----------- | ----- | ------------------------------------------------- |
| format      | 1     | `0x01`                                            |
| kind        | 1     | 1 content, 2 deleted                              |
| vaultId     | 16    | _checked_                                         |
| entryId     | 16    | _checked_                                         |
| version     | 8     | starts at 1, rises by 1                           |
| epoch       | 4     | vault key in use when written                     |
| authorId    | 16    |                                                   |
| logSeq      | 8     | newest vault record the author had seen           |
| logHash     | 32    | its hash                                          |
| prevHash    | 32    | hash of the previous version, zeros for version 1 |
| contentHash | 32    | `H(box 05)`, zeros when deleted                   |

166 bytes, followed by the signature (64). Beside it, and not signed, the server stores box `04` (106 bytes) and box `05`.

- Every write makes a new entry key.
- After a member is removed, box `04` is made again under the new vault key. Box `05` and the signature stay as they are. A client opens box `04` with the epoch it was wrapped for, which the server sends beside it.
- A deleted entry has no boxes. It cannot come back under the same ID.

Rules a client applies to every record:

1. The signature fits the author's key in the company log, and the author was editor or manager at `logSeq`.
2. `epoch` equals the epoch at `logSeq`, and `logHash` matches.
3. `version` is not lower than the highest one seen. The same version must have the same hash. For the next version, `prevHash` must match.
4. If `epoch` is older than the current one, the record must be in the snapshot of the key change that ended that epoch. This stops a removed member from adding old-looking entries together with the server.

## Entry content

Box `05` holds one of three things, told apart by `type`: an entry (`login`, `note`, `card`), a `group` or a list of `favourites`. All three are encrypted, padded, signed, versioned, re-keyed and deleted in exactly the same way, so the server cannot tell them apart. It sees only how many there are.

Inside box `05`: `u32(length) || JSON || zeros`, filled up to a multiple of 256 bytes. The smallest entry box is 330 bytes. Content is never compressed, because compressed size reveals content.

```json
{
  "schema": 2,
  "type": "login",
  "title": "Hosting",
  "fields": [
    { "id": "username", "kind": "text", "value": "admin@example.com", "changedAt": 1798000000000 },
    { "id": "password", "kind": "secret", "value": "...", "changedAt": 1798000000000 }
  ],
  "urls": ["https://hosting.example"],
  "notes": "",
  "tags": [],
  "history": [{ "fieldId": "password", "value": "...", "replacedAt": 1797000000000 }],
  "groupId": null
}
```

Fields the user added have a random ID and a `label`. The history also uses the field IDs `title`, `notes` and `group`, for values that lost in a merge. A replaced `notes` is kept there after every change.

The history holds at most 1000 values and about 400 kB. The oldest ones are left out first, but never one that was replaced by the change being saved.

Editors and managers can delete values from the history, one or all. The client writes the entry without them, as a normal new version. When two changes are joined, a value that was in the common base and is missing on one side stays deleted. A value that the other side added meanwhile stays. API version 3 exists for this rule: a client that only knows version 2 would bring the value back, so the server refuses it. The deletion cannot reach backups, exported files, or a hostile server that kept the older encrypted version.

A text such as `notes` or a field holds at most 100,000 characters (UTF-16 units). A box holds at most 1 MiB, which the server enforces, because it cannot see the text.

A note may have the field `hidden` (kind `text`, value `yes`). Clients then show its text only after a click and do not search it. The field is left out or empty otherwise.

`groupId` is the ID of a group in the same vault, or null. An ID that names no existing group counts as null. **Schema 1** is the same without `groupId`. Clients read it as null and write schema 2 at the next change.

The vault name in box `06` is padded in the same way and holds `{ "schema": 1, "name": "Office" }`.

Types: `login`, `note`, `card`. Field kinds: `text`, `secret`, `totp`, `date`. A client that does not know a higher `schema` shows the entry read-only and never saves it, so no field is lost.

### Groups

```json
{ "schema": 2, "type": "group", "name": "Social sites", "parentId": null, "history": [] }
```

The ID of the record is the ID of the group. A group only sorts entries inside one vault. It gives nobody access to anything.

- Name: 1 to 100 characters. Depth: at most 8 levels. A client refuses to move a group into itself or below the limit.
- Two changes at once are merged per field. A name or parent that loses goes into `history` (`fieldId` is `name` or `parentId`).
- Two devices can together make something that is no tree, for example A moved into B while B is moved into A. The versions of both records are fine, so nobody refuses it. Every client repairs the picture in the same way and writes nothing:
  1. The parent does not exist: the group is shown at the top.
  2. A loop: the group with the smallest ID in the loop is shown at the top.
  3. Deeper than 8 levels: the group is shown beside its parent.
- Deleting a group moves its entries and subgroups to its parent first, then leaves a signed marker. Something another device puts into it meanwhile is shown directly in the vault.

### Folders of other programs

| File                     | Becomes the group                                                              |
| ------------------------ | ------------------------------------------------------------------------------ |
| KeePass XML              | Groups, without the outermost one and the recycle bin                          |
| KeePassXC table          | Column "Group" without its first name, which is the database                   |
| Bitwarden, file or table | Folder, split at `/`, else the first collection. Other collections become tags |
| LastPass table           | Column "grouping", split at `\`                                                |
| 1Password table          | The first tag, because this file has neither folders nor vaults. Tags are kept |

What lies deeper than 8 levels is written into the name of the last group. Empty folders are left out. A file with more than 1000 different folders is refused.

### Favourites

```json
{ "schema": 2, "type": "favourites", "ownerId": "...", "entryIds": ["..."] }
```

Favourites belong to a person, not to an entry, so they are kept in a vault that only this person uses. Two lists of the same person count as one. Lists with another `ownerId` are ignored.

### Moving to another vault

The client writes the whole content, with its history, as a new entry into the target vault, and only then marks the old one as deleted. If somebody changed the old entry meanwhile, it stays and the copy is deleted again. An interruption can leave the entry in both vaults, never in none.

## Export file

`"BESALOCK" || u8(1) || salt (16) || box 08`

- Key: `HKDF(Argon2id(NFKC(passphrase), salt), salt, "besalock/v1/export")`, with the same Argon2id values as above.
- Content: JSON `{ "schema": 2, "createdAt": ..., "vaults": [{ "name": "Office", "groups": [{ "id", "name", "parentId" }], "entries": [entry content] }] }`. Entries name their group with `groupId`.
- Schema 1 is from before there were groups. It has no `groups` and is still read.
- On import the groups pass the same repairs as in a vault. A group with the same names from the top down is used again, so that importing twice changes nothing.
- The passphrase is the only protection, without a Secret Key, because the file has to open even when the account is lost. Clients ask for a strong one.

## Release list

`web/release.json` holds `{ "list": text, "signature": base64url or null }`. The signature uses the label `besalock/v1/sig/release` over the UTF-8 bytes of `list`, exactly as they are. `null` means not signed.

`list` is JSON: `{ "format": 1, "product": "BesaLock", "version": "1.0.0", "files": [{ "path": "web/index.html", "size": 1234, "sha256": hex }] }`.

- It names every file of the release folder except itself, sorted by path. Paths have no empty, hidden or `..` parts.
- Versions are three numbers and are compared as numbers.
- The public key (32 bytes, base64url) is in `release/public-key.txt` and built into the web app's service worker and the command line.
- The service worker takes a list only with a valid signature and a higher version than the one it has, and only if every file under `web/` fits. Otherwise it keeps the release it has.
- The key file is an export file (see above) whose content is the 32-byte Ed25519 seed.

## Not specified yet

One-time links, attachments, company recovery. Each gets its own section and review before it is built.
