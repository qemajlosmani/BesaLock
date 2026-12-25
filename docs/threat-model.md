# Threat model (draft for review)

**Promise:** someone who steals the database, or controls the server, cannot read entries and cannot quietly give anyone access.

## What we protect

1. Entry contents, including titles and web addresses
2. Who may read and change a vault
3. That entries are current and unchanged
4. Access to the account itself

## Who attacks

| Attacker                  | Can                                                               | Must not be able to                                               |
| ------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------- |
| Database thief            | Read everything stored on the server, including backups           | Read entries, or guess passphrases without the Secret Key         |
| Hostile server            | Send, hold back, reorder and mix any stored data; invent accounts | Read entries, add members, change or bring back entries unnoticed |
| Network attacker          | Watch and change traffic                                          | Learn more than size and timing                                   |
| Malicious website         | Run code in the page the extension fills                          | Get a login for another host, or any login without a click        |
| Removed member            | Keep all keys they had, and cooperate with the server             | Read or write anything newer than their removal                   |
| Curious member            | Use a normal client and their own keys                            | Read vaults they are not in, or act above their role              |
| Finder of a locked device | Read its disk                                                     | Read entries without the passphrase                               |

## What we do not protect against

- **Malware on an unlocked device.** It can read what the user can read.
- **A hostile server that changes the web app itself.** Whoever delivers the page's code can steal the passphrase. Signed releases reduce this after the first visit; they do not remove it, see below. The extension and the CLI do not load code from the server and are the safer clients.
- **Holding data back.** A server can hide the newest changes from a device. Clients notice when something they have already seen goes missing, not when something new is kept from them.
- **A malicious owner or manager** within their own rights. Owners hold the root key and could register a false user; the company log then shows it.
- **Copies already made.** Removing someone cannot take back what they have read.
- **Future quantum computers forging signatures.** Sharing is protected by X-Wing, signatures are not.
- **An invitation link in the wrong hands** before it is used. Send it over a channel other than this server.
- **Loss of availability.** The server can delete everything. Backups are the answer.

## What a website can see

Only after the person has switched on the icon in login fields:

- A page with a login form can notice that an icon was added, so it knows that BesaLock is installed.
- While BesaLock is unlocked, it can also conclude that a login is saved for its own host. It never learns how many, for whom, or anything about other hosts. While BesaLock is locked, every login page gets the same grey icon.
- The username and password reach the page only after a click on the icon, and only one login.

- When the person logs in, the extension reads the name and password that were just typed, at that moment only. They stay in the memory of the browser (`chrome.storage.session`) for at most five minutes, and go away on an answer, on locking or when the tab closes.
- The question whether to save opens in a window of the browser, not in the page. The page can notice that it lost the focus after a login. From that it can guess that this login was not saved yet. It needs a real login by the person for every such guess.
- The websites under "Never ask on" are stored on this device in readable form, like the websites without an icon. Someone who can read the browser's profile sees them there.

The icon needs access to all websites. A mistake in the extension would then matter on every page, not only where the person opens the menu. That is why it is off at first, and why the script in the page holds no keys and no list of logins.

## What the server can see

Email addresses, who is in which company and vault, roles, number of entries, their size in steps of 256 bytes, times of change, IP addresses and devices. The operator should know this. README.md tells the users.

Backups hold the same as the database, nothing more. Whoever gets one can read as much as a database thief.

## What signed releases can and cannot do

They work only once a release key exists and the release is signed with it. Until then nothing of this applies, and BesaLock does not claim it.

- After the first visit, the web app comes from the device. A changed file, an older release or a list without the right signature is refused, and the page shows a warning.
- **The first visit is trusted.** A browser that has never seen the server cannot know better.
- **The checking script itself comes from the server.** Browsers ask for `sw.js` again and replace it when it was changed; a website cannot forbid that. A server that swaps this script in a targeted way gets around the check. So the signature stops changed or outdated files, a broken update and a careless attacker, but not a determined one with full control of the server.
- `besalock verify <address>` compares from outside what the server delivers. A server could answer it differently from a browser.
- Who needs protection from the server itself uses the extension from the release folder or the command line.

## What a new recovery kit can and cannot do

- **It stops the old recovery key** at the server. From then on nobody signs in with it.
- **It does not change the setup code**, because that contains the Secret Key. The old kit still has it.
- **An old copy of the database stays open to the old kit.** The copy holds the old wrapped account key. With it, somebody can read that copy and, because the account key and the person's private keys stay the same, probably newer copies too. The page says so. Only a new account gets rid of this.
- **The state shown in the settings.** The server cannot make a client say "confirmed": the note is sealed with the account key. It cannot hide the reminder for a kit that was never confirmed either: no note, a wrong note and no answer all count as not known.
- **What a server can still do:** delete the recovery key, or keep the old one while it says that it was replaced. The client asks again after each change and at every sync, and warns when the key is another one. A server that shows the right key and refuses it later, when it is needed, cannot be noticed before. A device set up anew has nothing to compare with, so it can be shown an older kit with its genuine note. And the web app itself comes from the server, see above.
- **A backup that is restored** brings back the old recovery key. Devices then say that the newest kit may not work.

## The installed web app

Installing changes how BesaLock is opened, not what protects it. It is the same page with the same policy, the same storage and the same lock.

- The policy got one more word: `manifest-src 'self'`. The browser may load the file with the name and icons, from the own server only. A test pins the whole policy.
- That file and the icons are part of the signed list of a release, like every other file.
- As long as there is no release key, the service worker keeps and checks nothing. It only shows a page when the server does not answer. That page has no script.
- The address is not visible in an own window. So a person sees less well where they are. The window can only be opened by an app that was installed from the right address before.

## Assumptions

- The release key is kept away from the server, and the computer that builds a release is clean.
- Browser, operating system and hardware work as intended, and the random generator is good.
- XChaCha20-Poly1305, SHA-256, Argon2id and Ed25519 hold; for X-Wing at least one of its two parts holds.
- The `@noble` packages are correct. `@noble/post-quantum` has no independent audit yet, so it belongs in ours.
- TLS is set up in front of the server. Contents stay protected without it, sessions do not.

## What Have I Been Pwned can learn

The check for leaked passwords is off until the person agrees, on every device anew. Then the client itself asks `api.pwnedpasswords.com`, never through our server. This is the only host besides the server that a client contacts.

- **It sees** for each different password the first five characters of its SHA-1 hash, the IP address, the time and what a browser always tells. From the web app that includes the address of the BesaLock server (`Origin` header), from the extension its ID.
- **It cannot tell** which password it was: about 2000 known passwords share the same five characters, and every unknown one could be meant too. It can count how many different passwords a person has, and see that one was probably changed when a single question comes.
- **It never sees** a password, a full hash, a title, a username or an address of an entry. Passwords are asked in random order. Card numbers, PIN codes, notes, one-time codes and custom fields are never asked.
- **It can lie.** A hidden hit looks like "not found". So the interface says that "not found" does not mean strong. An invented hit costs a needless change of a password.
- **Our server** learns nothing from the results. They are stored on the device in a sealed box. The server delivers the web app, and could deliver a changed one; that risk is not new.
