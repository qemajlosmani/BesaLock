# Questions for the design review

For someone outside the team with cryptography experience. Read `threat-model.md`, `key-hierarchy.md` and `data-formats.md` first.

1. Is the sealed box sound: HKDF with the random nonce as salt, a commitment, then XChaCha20-Poly1305 with a derived key?
2. Is it safe to derive the Argon2id salt from the Secret Key instead of storing a random one?
3. Do the snapshot rule and the log position in each entry really stop a removed member who works with the server (A21)?
4. A wrapped vault key is authenticated only through the signed vault log. Is that enough?
5. Entries are written against an old log position when a device was offline. Do the rules handle this without opening a gap?
6. Is the invitation safe if the link leaks after it was used?
7. Should clients compare their newest log records with each other, to notice a server that holds data back?
8. Is anything here more complicated than it needs to be?
9. The vault name (box `06`) is encrypted but not signed. Someone with the vault key and the server could change it or bring back an old one. Is a signed record worth it?
10. A user who was revoked, but is still a manager of a vault, can sign records with an older `companySeq` together with the server until another manager removes them. Removing them from every vault at once limits this. Is that enough?
11. An invitation secret is derived from the root key and the invited email. Is that acceptable, compared with storing a random one for the owners?
12. The export file is protected by a passphrase alone. Is Argon2id with 64 MiB and 3 passes enough for a file that may lie around for years?
13. Signing in with a passkey uses a key derived from the PRF output instead of the passkey's own signature. Is it right that the server needs no WebAuthn check? The PRF output reaches the page, not only the worker, because browsers offer passkeys only there.
14. The icon in login fields runs a script on every website once it is switched on. Are the checks against clickjacking enough (browser-reported visibility, half a second without movement, topmost element)? They sit in `apps/extension/src/frame.ts` and `content.ts`. The same script notices logins (`attempt.ts`) and hands them to the background (`offers.ts`). Does it take anything a page could have made up?
15. The menu offers a login of another address of the same site, decided with the public suffix list in the `tldts` package. The list is as old as the installed release. Is a confirmation that shows both addresses enough against a hoster missing from the list?
16. Leaked passwords (`packages/client/src/leaks.ts`, `packages/crypto/src/leaks.ts`): is the validation of the answer strict enough, and does the mark of a password give anything away without the account key?
17. Signed releases (`apps/web/sw/sw.ts`, `packages/core/src/release.ts`): is the limit described in the threat model stated correctly, and is there a better way to stop a server from replacing the service worker?
18. The new recovery kit (`packages/client/src/kit.ts`, `confirmRecoveryKit` in `client.ts`): is the sealed note with a rising number enough against a server that shows an old recovery key, and is it right to leave the account key and the Secret Key as they are?
