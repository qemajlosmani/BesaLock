<img src="docs/logo.svg" alt="" width="72" height="72" />

# BesaLock

Self-hosted, end-to-end encrypted password manager for small teams: one server, with a web app, a browser extension and a command line. The server stores only encrypted entries and never receives a passphrase.

**The design and the code have not been reviewed by an outside expert yet.** Until that has happened, there may be mistakes nobody has noticed. The project's own rule is to keep real passwords out until the review is done and serious findings are fixed.

- [Start on this computer](#start-on-this-computer)
- [For users](#for-users)
- [For the operator](#for-the-operator): data, backups, restore, updates, a server for the team, signing
- [Work on the code](#work-on-the-code)

## Start on this computer

You need Node.js 24.19 or newer and the folder `node_modules` (see [Work on the code](#work-on-the-code)).

**In Visual Studio Code:** open this folder and press `Ctrl+Shift+B`. Or type in the terminal:

```powershell
node besalock.ts
```

1. The first start builds the program, which takes about half a minute.
2. The terminal shows where the data and the backups are, and `Setup code: XXXXX-XXXXX-XXXXX-XXXXX`. The code is for founding the company. Every start shows a new one until a company exists.
3. Open <http://localhost:8686>, choose "Set up a company" and type a company name, the code, your email and a long passphrase.
4. **Print or save the recovery kit.** Without passphrase and kit nobody can open your entries again, not even the operator.
5. `Ctrl+C` in the terminal stops BesaLock.

Only this computer can reach it. For a team, see [A server for the team](#a-server-for-the-team).

## For users

**The app explains itself:** choose **Help** in the bar, before unlocking, or in the browser extension. It is in German and English, can be searched and works without a connection. This part of the README holds the same in more detail.

### The browser extension

1. Open `edge://extensions` (Chrome: `chrome://extensions`) and switch on "Developer mode".
2. Choose "Load unpacked" and select the folder `dist/extension`. The start shows its path. If you received the file `besalock-extension-<version>.zip`, unpack it into a folder that stays, and select that one.
3. Click the BesaLock icon, then "Add this device". A tab opens.
4. In the web app, open **Settings**, choose "Show code" under **Set up another device** and copy it into that tab, together with your passphrase.
5. The browser asks whether the extension may read and change data on your server's address. Allow it.
6. Open a login page, click the icon and choose "Fill". It works on https pages and on `localhost`, and only on the exact host you saved.

After an update, click the reload arrow of the extension on the extensions page. The folder `dist/extension` stays the same, so the device stays added. An extension loaded from another folder counts as a different one.

### The icon in login fields

Click the BesaLock icon in the toolbar, then the settings button at the top, and switch on **Show the icon and offer to save**. The browser asks whether BesaLock may read and change data on all websites: it needs this to find login fields.

- With one saved login, a click on the icon fills it in. With several, a list opens.
- A grey icon means that BesaLock is locked. Click it to unlock.
- It appears only on the exact host you saved, and never submits the form.
- If a login is saved for another address of the same site, such as `google.com` on `accounts.google.com`, the menu offers to add this address. It shows both addresses first and fills in nothing by itself.
- After you log in somewhere, BesaLock can offer to save or update the login. Nothing is saved without your answer.
- The same settings page switches it off for the website you are on.
- It does not work inside frames, on http pages other than `localhost`, or on fields that a website hides in its own components (shadow DOM). There, use **Fill** in the menu, or copy the password.

### Notes

**Notes** in the bar holds texts such as a door code or instructions. A note is an entry like a login: it is encrypted, belongs to a vault and a group, can be moved and shared, and can be read without a connection.

- A note is plain text with up to 100,000 characters. Web addresses that start with `https://` or `http://` can be clicked and open in a new tab.
- "Hide the text until I click it" protects against a look over your shoulder. The search then finds the note only by its title and tags. It is no extra encryption.
- Every earlier text stays under **Earlier values** until the note is deleted, but at most about 400 kB, the oldest ones go first. So a secret you delete from a note can still be found there.
- Whoever may edit an entry can delete one earlier value or all of them, also those of logins. They disappear on every device as soon as it is online. Backups of the server and files exported before still contain them.
- If two devices change the same note, the later text is shown, the other one is under **Earlier values**, and BesaLock tells whoever saved last.
- The extension finds, shows and copies notes. It never fills them in.
- In an import, KeePass entries that have nothing but a text become notes.

### Password review

**Review** in the bar lists the entries whose password you should change, each with its reason: weak, used more than once, or compromised, which means found in a data leak. **Security** shows only the numbers and the switch for the check with Have I Been Pwned. Notes and cards are never part of either.

### Unlock with a passkey

In the web app, open **Settings** and go to **Passkeys**. Type your passphrase and choose **Add passkey**. After that, the lock screen also offers **Unlock with a passkey**.

- Your passphrase always keeps working. A new device still needs the setup code.
- The browser and the device must support a function called PRF. If they do not, the app says so and adds nothing to your account.
- Passkeys work at the address where they were made. They need a name such as `localhost` or your domain, not an IP address.
- The browser extension and the command line unlock with the passphrase only.
- A removed passkey stops working on a device as soon as that device reaches the server.

### Install it as an app

BesaLock can have its own icon and its own window. It is still the web app of your server, and it still needs that server.

| Where                    | How                                                                          |
| ------------------------ | ---------------------------------------------------------------------------- |
| Edge or Chrome, computer | **Settings**, **Install app**, or the icon for installing in the address bar |
| Chrome, Android          | **Settings**, **Install app**, or "Add to home screen" in the menu of Chrome |
| Safari, iPhone and iPad  | The share button, then "Add to Home Screen"                                  |

- Installing works over HTTPS, or on the computer itself with `localhost`.
- **A phone needs a server it can reach over HTTPS**, see "A server for the team". It cannot use the BesaLock that runs on your laptop.
- On your computer the app works only while `node besalock.ts` is running. Otherwise a page says so.
- After an update, close the window and open it again.

### Recovery kit

The kit from the setup opens your account if you forget your passphrase. Is it lost, was it never saved, or did somebody else see it? Open **Settings**, **Recovery kit** and make a new one with your passphrase. The old kit stays valid until you have confirmed the new one. The setup code on it does not change, so destroy the old kit afterwards.

### The command line

`cli/besalock.mjs` in the release folder is one file and needs only Node.js 24.19 or newer.

```powershell
node dist/besalock-1.6.1/cli/besalock.mjs --help
```

Start with `setup` and the setup code from the web app's settings. It asks for the passphrase at every command and stores no readable password. In a script, the answers are read line by line from the input. `add <title> --note <file>` saves the text of a file as a note, and `get <title>` shows it.

### What the operator can see

Email addresses, who is in which company and vault, roles, how many entries there are and roughly how large, times of change, IP addresses and devices. Never titles, web addresses, usernames, passwords or notes.

## For the operator

### Where the data is

| What              | On this computer                                               | With Docker      |
| ----------------- | -------------------------------------------------------------- | ---------------- |
| Database          | `BesaLock/besalock.db` in your user folder (`C:\Users\<name>`) | volume `data`    |
| Automatic backups | `BesaLock/backups` in your user folder                         | volume `backups` |
| Program           | `dist/besalock-<version>` in this folder                       | inside the image |

The data lies outside the source code, so an update or a cleaned folder does not touch it. No command deletes it.

### Backups

BesaLock writes a backup when the newest one is a day old, checks that it can be read, and keeps the newest 14. If a backup fails, the terminal shows `THE BACKUP FAILED` with the reason, and BesaLock tries again every hour.

**They lie on the same disk.** Copy them regularly to another device. They contain only what the server knows, so entries in them stay encrypted.

```powershell
node besalock.ts backup
```

```powershell
node besalock.ts backups
```

The first command writes one more backup, also while BesaLock is running. The second lists all of them.

### Go back to a backup

Stop BesaLock with `Ctrl+C`, then name the file:

```powershell
node besalock.ts restore "$HOME\BesaLock\backups\besalock-2027-01-31T08-00-00-000Z.db"
```

BesaLock checks the file first. It moves the present data to `before-restore-<time>.db` in the data folder and never deletes it. If the file is damaged or BesaLock is still running, nothing changes.

What people notice afterwards:

- Everything saved after the backup is missing on the server. If a device still shows such entries, export them there **before** you restore.
- Devices that have seen newer data warn and refuse the older state, because they cannot tell a restored backup from an attack. On each of them choose "Use another account on this device" and add the device again with the setup code from the recovery kit.
- Passkeys, devices and people that were removed after the backup are back. Remove them again.
- A recovery kit made after the backup does not work any more, the one before it does. BesaLock says so on devices that know the newer one. Make a new kit.

### When it does not start

| Message                     | What to do                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------------- |
| `Port 8686 is taken`        | BesaLock is probably running in another window. Otherwise set another port: `$env:BESALOCK_PORT=8687` |
| `written by a newer server` | The database belongs to a newer version. Start that version, or restore an older backup               |
| `THE BACKUP FAILED`         | Read the reason behind it: usually no space, or no right to write to the folder                       |

Another port is another address for the browser. Devices and passkeys have to be added again there.

### Update

Get the new source code and make a backup. Then:

```powershell
node besalock.ts update
```

This builds the program anew. If BesaLock is running, the new version waits in a folder beside it and nothing changes yet. Stop BesaLock with Ctrl+C and start it as usual: it then takes over the new version. Reload the extension and the open pages afterwards.

Version 1.5.0 adds a column to the database at its first start. Versions before it then refuse this database. To go back to one, restore a backup from before the update.

A build never writes into a folder BesaLock is running from, on any port. It says so and stops.

### A server for the team

You need Docker with Compose, a domain that points to the server, and open ports 80 and 443. Build the release with `node release/build.ts`, copy the folder `dist/besalock-<version>` to the server, and run there:

```sh
export BESALOCK_DOMAIN=vault.example.com
docker compose -f deploy/compose.yaml up -d --build
docker compose -f deploy/compose.yaml logs server   # shows the setup code
```

Caddy gets the certificate by itself. The server is not reachable directly, does not run as root and has no way to the internet.

Backups work as above. Look at the log now and then for `THE BACKUP FAILED`, and copy them to another machine:

```sh
docker compose -f deploy/compose.yaml exec server node server.mjs backup
docker compose -f deploy/compose.yaml exec server node server.mjs backups
docker compose -f deploy/compose.yaml cp server:/backups ./besalock-backups
```

Go back to a backup:

```sh
docker compose -f deploy/compose.yaml stop server
docker compose -f deploy/compose.yaml run --rm --no-deps server node server.mjs restore /backups/<file>
docker compose -f deploy/compose.yaml start server
```

### Settings

`besalock.ts` and Docker set what they need. Anyone who starts `server.mjs` directly can use these environment variables:

| Variable               | Meaning                                              | Without it                        |
| ---------------------- | ---------------------------------------------------- | --------------------------------- |
| `BESALOCK_DATA`        | Folder for database and backups                      | `BesaLock` in the user folder     |
| `BESALOCK_PORT`        | Port                                                 | `8787`, with `besalock.ts` `8686` |
| `BESALOCK_ORIGIN`      | Address people type into the browser                 | `http://localhost:<port>`         |
| `BESALOCK_HOST`        | Network address to listen on                         | `127.0.0.1`                       |
| `BESALOCK_DATABASE`    | Database file, if not in the data folder             | `besalock.db` in the data folder  |
| `BESALOCK_BACKUPS`     | Backup folder; empty switches the backups off        | `backups` beside the database     |
| `BESALOCK_WEB`         | Folder with the web app                              | `web` beside `server.mjs`         |
| `BESALOCK_TRUST_PROXY` | `1` behind your own proxy, to see the real addresses | off                               |

### Sign a release

Optional. A signed release lets browsers refuse a changed or older web app after the first visit. It does not stop a determined attacker who fully controls the server; the [threat model](docs/threat-model.md) says why. **There is no key yet, so releases are not signed.**

Once, on a computer you trust, with an empty USB stick as `E:`:

```powershell
node release/sign.ts --new-key E:\besalock-release.key
```

It asks for a new passphrase of at least 16 characters and writes two files:

| File                      | What it is     | Where it belongs                                                                                                    |
| ------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `E:\besalock-release.key` | The secret key | Only on the USB stick, with a second copy in another safe place. Never on the server, in Git, or in BesaLock itself |
| `release/public-key.txt`  | The public key | In Git                                                                                                              |

Keep the passphrase away from the stick. Then, for every release:

1. Raise `VERSION` in `packages/core/src/meta.ts`, and the version in `package.json` and `apps/extension/manifest.json`.
2. `node release/build.ts`
3. `node release/sign.ts dist/besalock-<version> E:\besalock-release.key`
4. After it is in use: `node dist/besalock-<version>/cli/besalock.mjs verify <address>`

Know this before you start:

- Browsers that have seen a signed release accept only signed ones with a higher version from then on. There is no way back to unsigned releases.
- If the key is lost, everyone has to delete the website data in the browser and add the device again with the recovery kit.
- The same source code always gives the same files. A second person can build the release and compare `web/release.json`.

## Work on the code

You need Node.js 26.15 and pnpm 12.

```sh
pnpm install
pnpm check        # format, lint, types, unit and attack tests, builds
pnpm e2e          # tests in a real Edge, after pnpm build
pnpm release      # the finished program in dist/
```

To try a change by hand, start the program with a port and a data folder of its own. Your real data in `BesaLock` in the user folder is not touched:

```powershell
$env:BESALOCK_PORT = 8687; $env:BESALOCK_DATA = "$HOME\besalock-try"
node besalock.ts update
node besalock.ts
```

Close that terminal afterwards, or the settings stay active in it. Delete the folder `besalock-try` when you no longer need it.

### Folders

| Folder              | What is in it                                                                    |
| ------------------- | -------------------------------------------------------------------------------- |
| `apps/server`       | The server: Hono, SQLite, sign-in, backups                                       |
| `apps/web`          | The web app: Angular. `sw/` checks signed releases                               |
| `apps/extension`    | The browser extension: scripts in `src/`, the menu in `popup/`                   |
| `apps/cli`          | The command line                                                                 |
| `packages/crypto`   | The only place with cryptography                                                 |
| `packages/core`     | Formats and rules everybody shares: entries, groups, merging, import, versions   |
| `packages/client`   | What every client does: encrypt, check, sync                                     |
| `packages/ui`       | Shared elements, texts in both languages, the help in `src/help/`                |
| `release`, `deploy` | Building and signing a release, Docker and Caddy                                 |
| `tests`             | Attack tests with a lying server, client, command line, and Edge in `tests/e2e/` |
| `docs`              | Design documents                                                                 |
| `dist`              | Finished releases and the extension to load. Can be built anew                   |

### Tests

- Unit tests lie beside the code as `*.test.ts` and `*.spec.ts`. Helpers and made-up data for them lie only in folders called `testing` and in `tests`. A test makes sure that nothing else uses them and that none of it gets into a release.
- [tests/README.md](tests/README.md) says which test covers which attack.
- `packages/crypto/src/testing/vectors.json` holds the fixed test vectors. If one changes, existing data can no longer be read.

### Texts and help

- Every text is in `packages/ui/src/messages.ts`, in English and German with the same keys.
- The help is in `packages/ui/src/help/texts-en.ts` and `texts-de.ts`; `parse.ts` explains the few signs it uses. Names of buttons are written as `[[key]]` and come from `messages.ts`. Tests refuse a name no screen shows, and a topic that differs between the languages.

### Who may import what

ESLint fails when a package breaks this table.

| Package                       | May import        |
| ----------------------------- | ----------------- |
| `packages/crypto`             | `@noble` packages |
| `packages/core`               | `crypto`          |
| `packages/client`             | `core`, `crypto`  |
| `packages/ui`                 | `core`            |
| `apps/server`                 | `core`, `crypto`  |
| `apps/web`, extension popup   | `client`, `ui`    |
| extension scripts, `apps/cli` | `client`          |

### Design documents

- [Threat model](docs/threat-model.md)
- [Attack list](docs/attack-list.md)
- [Key hierarchy](docs/key-hierarchy.md)
- [Data formats](docs/data-formats.md)
- [Questions for the review](docs/review-questions.md)
- [Decisions](docs/decisions/)

Software and fonts by others are listed in `licences.txt` in every release.
