# Attack list

The tests replay each of these; the number stands in the name of the test. In every case the client must refuse, keep its data and tell the user. A feature is finished only when its attacks are covered.

| No. | The server or attacker…                                             | What stops it                                                                   | Phase |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----- |
| A01 | Changes one byte of a sealed box                                    | Authentication tag                                                              | 1     |
| A02 | Returns entry A when B was asked for                                | IDs in context and signed header                                                | 1     |
| A03 | Returns an entry from another vault                                 | Vault ID in context and signed header                                           | 1     |
| A04 | Returns an older version                                            | Highest version seen                                                            | 1     |
| A05 | Returns two different entries as the same version                   | Record hash per version                                                         | 1     |
| A06 | Brings back a deleted entry                                         | Signed deletion                                                                 | 1     |
| A07 | Drops an entry the client knows                                     | Local list of known entries                                                     | 1     |
| A08 | Uses an unknown or older format number                              | Fixed list of accepted formats                                                  | 1     |
| A09 | Sends weaker Argon2id values                                        | Values are fixed in the format                                                  | 1     |
| A10 | Builds a box that opens under two keys                              | Key commitment                                                                  | 1     |
| A11 | Passes on a sign-in challenge from another server                   | Origin in the signed data                                                       | 1     |
| A12 | Replays a sign-in signature                                         | One-time challenge                                                              | 1     |
| A13 | Uses a signature from one kind of record for another                | Signature labels                                                                | 1     |
| A14 | Adds a user the owner never approved                                | Company log signed by the root key                                              | 2     |
| A15 | Swaps a public key during an invitation                             | Secret in the link                                                              | 2     |
| A16 | Swaps the company root key for a new user                           | Root key hash in the link                                                       | 2     |
| A17 | Adds a member to a vault                                            | Vault log signed by a manager                                                   | 2     |
| A18 | Shortens, forks or reorders a log                                   | Sequence numbers, hash chain, newest record seen                                | 2     |
| A19 | Hands out a vault key of its own                                    | Wrapped keys are covered by the signed record                                   | 2     |
| A20 | Keeps using the old vault key after a removal                       | Epoch in the vault log                                                          | 2     |
| A21 | Adds an entry by a removed member with an old date                  | Snapshot at the key change                                                      | 2     |
| A22 | Lets a reader write                                                 | Role checked at the entry's log position                                        | 2     |
| A23 | Hides that a user was revoked from a vault manager                  | Company log position in the vault record                                        | 2     |
| A24 | A website asks the extension for another host's login               | Exact host, taken from the browser and not the page                             | 3     |
| A25 | A hidden or foreign frame receives a login                          | No filling into other sites' frames                                             | 3     |
| A26 | A page script clicks "Fill" itself                                  | Menu runs in an extension page; only real clicks count                          | 3     |
| A27 | A manipulated import file                                           | Strict parsing and size limits                                                  | 3     |
| A28 | A changed web app release                                           | Signed release list, checked by the service worker                              | 4     |
| A29 | Swaps a passkey's box or plants a passkey of its own                | Method ID in the context, box opens only with the PRF                           | 3     |
| A30 | Asks the passkey for another secret                                 | PRF input is computed by the client, unknown fields                             | 3     |
| A31 | Adds a passkey with a stolen session                                | Fresh signature with the passphrase                                             | 3     |
| A32 | Accepts a passkey that was removed                                  | List is fetched at unlock, sign-in key is deleted                               | 3     |
| A33 | A page hides, covers or moves the icon to get a click               | Browser reports full visibility, half a second still                            | 3     |
| A34 | A page script clicks or reads the icon or the list                  | Extension page in a closed frame, only real clicks                              | 3     |
| A35 | A page asks which logins exist                                      | One word before a click, only for its own exact host                            | 3     |
| A36 | A look-alike asks for the login of a similar address                | Public suffix list, both addresses shown, then a click                          | 3     |
| A37 | Shows another name for the company                                  | Name is a signed record in the company log                                      | 2     |
| A38 | A group tree with loops, gaps or endless depth                      | Every client repairs the picture, limits on import                              | 3     |
| A39 | A page fakes logins to flood the person with questions              | Only real clicks and typing count, few windows                                  | 4     |
| A40 | A page tries to overwrite a saved password                          | Nothing without an answer, old password in the history                          | 4     |
| A41 | A page tricks the person into clicking "Save"                       | Window of the browser, nothing counts at once                                   | 4     |
| A42 | A redirect makes a login look like another host's                   | Host taken from the browser when it was typed                                   | 4     |
| A43 | The leak service hides a hit or invents one                         | Only a result changes, never an entry; "not found" is not called safe           | 4     |
| A44 | The leak service sends far too much, or nonsense                    | At most 512 kB, one bad line spoils the answer: "not checked"                   | 4     |
| A45 | A colleague puts HTML or a script into a note                       | It is shown as text, letter by letter                                           | 2     |
| A46 | A note holds a `javascript:` link or an address that hides its host | Only plain http and https addresses can be clicked, without access to the app   | 2     |
| A47 | A note is far too long                                              | Refused by every client; the server refuses boxes over 1 MiB                    | 2     |
| A48 | An older or slower device brings back a deleted earlier value       | Deleted wins when changes are joined; clients that do not know this are refused | 2     |
| A49 | A stolen session replaces the recovery kit                          | Fresh signature made with the passphrase; passkey and old kit are refused       | 4     |
| A50 | Keeps or brings back the old recovery key, or invents "confirmed"   | Sealed note with the hash of the key's box and a number that only grows         | 4     |
| A51 | Two devices replace the kit at the same time                        | Each names the key it replaces; the slower one is refused and told              | 4     |

A28 has limits: it needs a signed release, the first visit is trusted, and a server can replace the checking script itself. The threat model explains this.

A32 cannot be stopped without a connection, or when the server hides the removal. Then only the passkey itself protects the account.

A33 has a limit: a page on the exact host may still talk a person into clicking the visible icon, for example through injected code. It then gets the login for this host, as it would after any filling. A35 has one too: the page can see that an icon was added.

A40 has a limit: a page can change its own field between the typing and the click. BesaLock then asks about the wrong password, for this host only. The person can look at it before answering.

A43 has a limit: a hidden hit cannot be noticed, because the service signs nothing. The next honest answer corrects it.

A50 has a limit: a device that never saw the newer kit cannot know that the server shows an old one, and a server that simply does not answer leaves the last known state on the screen.

A07 and A18 only protect devices that have seen the newer state before. The threat model lists this limit.
