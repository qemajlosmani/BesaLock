import type { HelpTexts } from './topics.ts';

/** The signs are explained in parse.ts. Every topic has the same blocks as in German. */
export const en: HelpTexts = {
  start: `
    BesaLock keeps passwords, cards and notes for a company. Everything is encrypted on your device before it goes to the server.
    ## If you were invited
    1. Open the link you were sent.
    1. Choose a passphrase. Several unrelated words work well, with at least 12 characters in total.
    1. Save your recovery kit. The page is shown only once.
    1. Wait until an owner confirms you. [[waiting.check]] shows whether it has happened.
    ## If you are the first person
    1. Choose [[welcome.create]].
    1. Type the name of your company and the [[form.server-code]]. The program that runs the server shows this code when it starts.
    1. Choose your email address and a passphrase.
    1. Save your recovery kit.
    ## After that
    - Create your first entry with [[entries.new.short]], or bring everything along from another program under [[nav.settings]], [[nav.transfer]].
    - Add the browser extension. It fills in your logins.
    - On a phone, the web app shows further areas under [[nav.more]].
    ! No outside expert has reviewed BesaLock yet. Until that has happened, keep real passwords out of it.
  `,
  kit: `
    The recovery kit is one page with your email address, the server address, your [[form.setup-code]] and your [[form.recovery-key]]. Print it and keep it away from your computer, for example in a safe.
    ! Whoever has the kit can open your account without your passphrase.
    ## What each code is for
    - The [[form.setup-code]] adds another device, together with your passphrase.
    - The [[form.recovery-key]] replaces a forgotten passphrase, together with the setup code.
    ## You forgot your passphrase
    1. On the lock screen choose [[unlock.other]]. On a new device this is not needed.
    1. Choose [[welcome.recover]].
    1. Type both codes from the kit and choose a new passphrase.
    The kit stays valid afterwards.
    ## You lost the kit, or never saved one
    As long as you know your passphrase, make a new one:
    1. Open [[nav.settings]], [[nav.kit]].
    1. Type your passphrase and choose [[kit.new]]. A passkey is not enough.
    1. Print the page and type the last 4 characters of the recovery key.
    Your old kit stays valid until that last step. After it the old recovery key no longer works. If the connection breaks in between, BesaLock tells you which kit counts. Until it does, keep both.
    The same page shows whether a kit was confirmed, and when.
    ## Passphrase and kit are both gone
    - Then nobody can open your account, not even the person who runs the server.
    - An owner can invite you again with another email address. You get the shared vaults back that way. What was only in your private vault is lost.
    ## Somebody else may have the kit
    1. Make a new kit, as described above. The old recovery key stops working.
    1. Look for a device you do not know under [[nav.settings]], [[nav.devices]], and sign it out.
    ! The setup code stays the same, because it contains your Secret Key. Somebody who has the old kit and also an old copy of the server’s database could still open your vaults.
    If that is possible, ask an owner to remove your account and to invite you with another address. Move your private entries before that, with an export.
  `,
  entries: `
    An entry is a login, a note or a card. It belongs to one vault, and everyone in that vault can see it.
    ## Create and change
    1. Choose [[entries.new.short]], then [[entry.type.login]], [[entry.type.note]] or [[entry.type.card]].
    1. Fill in the fields. [[entry.generate]] makes a new password. If you start with the website, BesaLock suggests the title.
    1. Type the address of the website. The extension fills a login only on exactly this address.
    1. Choose [[app.save]].
    Under [[entry.section.more]], [[entry.field.add]] is for anything else, such as a customer number. With [[entry.field.secret]] it is shown as dots.
    ## Find
    - The search looks at titles, usernames, websites, tags and notes. It never looks at passwords or other hidden fields.
    - [[nav.favourites]] holds the entries you marked with the star. Only you see your favourites.
    ## Several at once
    [[entries.select]] lets you pick entries, then move them, delete them or add them to the favourites.
    ## Earlier values
    When you change a password or a note, the old one stays under [[entry.history]]. Whoever may edit the entry can delete one earlier value or all of them. Backups of the server and files exported before still contain them.
    ## One-time codes
    Open [[entry.section.codes]] and put the key a website gives you into [[field.totp.key]]. The entry then shows the current code.
    ## Move and delete
    The button with three dots beside [[entry.edit]] holds [[entry.move]] and [[entry.delete]].
    ! Deleting an entry deletes it for everyone in the vault.
  `,
  notes: `
    [[nav.notes]] holds texts such as a door code or instructions. A note is encrypted like a password and can be shared through its vault.
    1. Open [[nav.notes]] and choose [[entries.new.short]].
    1. Type a title and the text.
    1. Choose the vault, and [[app.save]].
    - A note is plain text with up to 100,000 characters. Web addresses that start with |https://| can be clicked.
    - [[note.hide]] protects against a look over your shoulder. The search then finds the note only by its title and tags. It is no extra encryption.
    - Earlier texts stay under [[entry.history]]. A secret you remove from a note can still be found there until you delete it there as well.
    - If two people change the same note at the same time, nothing is lost: the later text is shown, the other one is under [[entry.history]].
  `,
  vaults: `
    ## The difference
    - A vault decides who can read something. Every vault has its own list of people.
    - A group only brings order into one vault, like a folder. Everyone in the vault sees all of its groups.
    So use a vault for people who should see the same, and groups for topics.
    ## Vaults
    1. Open [[nav.people]].
    1. In the card [[nav.new-vault]], type a name.
    1. Choose a person and their rights, then [[vault.add]].
    - [[vault.role.reader]]: sees everything in the vault, passwords included, and changes nothing.
    - [[vault.role.editor]]: also creates, changes and deletes entries and groups.
    - [[vault.role.manager]]: also decides who is in the vault.
    You start with a vault that only you can read. Favourites are saved there.
    ## Groups
    - The folder with a plus beside a vault creates a group. Groups can lie in groups, up to 8 levels.
    - The button beside a group renames, moves or deletes it. With a mouse you can also drag groups and entries.
    - [[group.subgroups]] decides whether a group also lists what lies in its subgroups.
    ## Move to another vault
    Open an entry and its button with three dots. [[entry.move]] and then [[move.to-vault]] shows first who will be able to read the entry and who no longer can.
    ! Whoever could read a password may still know it. Change it if they should no longer use it.
  `,
  generator: `
    [[nav.generator]] makes passwords nobody can guess. It is under [[nav.generator.short]], in every entry beside the password, and in the extension.
    - [[generator.characters]] is the best choice when the extension or copying does the typing.
    - [[generator.syllables]] makes groups of syllables, for a password you have to type yourself.
    - If a website refuses a password, switch off [[generator.symbols]] or make it shorter.
    - [[generator.again]] makes the next one.
    A new password for a website has to be changed there too. BesaLock cannot do that for you.
  `,
  review: `
    ## Review
    [[nav.review.short]] lists the entries whose password you should change, each with its reason.
    - [[security.weak]]: easy to guess.
    - [[security.reused]]: if one website loses it, the others are open too.
    - [[security.leaked]]: known from a data leak. Change these first.
    [[nav.security.short]] shows the same in numbers. Notes and cards are not part of it. All of this is worked out on your device.
    ## Check for leaks
    This check is off until you turn on [[leaks.on]], on every device anew. It asks the service Have I Been Pwned.
    - Sent are the first five characters of a SHA-1 hash of each password. About 2,000 known passwords share the same five characters.
    - The service also sees your IP address, the time and the address of this app.
    - It never gets a password, a username or a title.
    “Not found” does not mean that a password is strong.
    ## Change a password
    1. Choose [[leaks.change]] in the entry. The website opens.
    1. Change the password there.
    1. Save the new one in the entry, or let the extension update it.
  `,
  extension: `
    The extension fills in logins and offers to save new ones. It works in Edge and Chrome on a computer.
    ## Install
    1. Open |edge://extensions| or |chrome://extensions| and switch on the developer mode.
    1. Load the unpacked extension from the folder |dist/extension|. If you were sent a zip file, unpack it into a folder that stays, and choose that one.
    1. Pin BesaLock to the toolbar, so that you can see it.
    ## Connect it to your account
    1. In the web app open [[nav.settings]], [[settings.setup-code]] and choose [[settings.setup-code.show]].
    1. Click the BesaLock icon in the toolbar and choose [[welcome.device]]. A tab opens.
    1. Type the code and your passphrase there.
    1. The browser asks whether the extension may reach your server. Allow it.
    ## Use it
    - Open a login page and click the icon in the toolbar. BesaLock lists what is saved for this website, and one click fills it in.
    - You can also search and copy there, and make a password with [[nav.generator]].
    After an update, click the reload arrow of BesaLock on the page with the extensions. You do not have to connect it again.
  `,
  fill: `
    ## Turn the icon on
    1. Click BesaLock in the toolbar and open [[nav.settings]] at the top.
    1. Switch on [[popup.icons.on]].
    1. The browser asks whether BesaLock may read and change data on all websites. It needs this to find login fields.
    ## What the icon does
    - It appears in the fields for username and password. One click fills in your login. With several logins, a list opens.
    - A grey icon means that BesaLock is locked. Click it to unlock.
    - It never sends the form. You always do that yourself.
    ## Save logins
    After you log in with something that is not saved yet, BesaLock asks whether to save it or to update the password. Nothing is saved without your answer. [[offer.never]] stops the question there. You find these websites in the settings of the extension and can choose [[offer.never.remove]].
    ## Why is there no icon?
    - No login is saved for exactly this address. |accounts.example.com| and |example.com| are two addresses. This protects you from fake websites. The menu of the extension can add another address of the same site to a login.
    - The icon is switched off, in general or for this website.
    - The page is not encrypted. BesaLock fills in only on |https| pages and on |localhost|.
    - The fields lie in a frame, or the website hides them in parts of its own. Use the menu of the extension there, or copy the password.
    - The page was already open when you installed or updated the extension. Reload it.
  `,
  passkeys: `
    With a passkey you unlock the web app with your fingerprint, your face, a PIN or a security key.
    1. Open [[nav.settings]] and go to [[settings.passkeys]].
    1. Choose [[settings.passkeys.add]], type your passphrase and choose it again.
    1. Follow your browser. After that the lock screen also offers [[unlock.passkey]].
    - Your passphrase keeps working, and a new device still needs it together with the setup code. So do not forget it.
    - The browser and the device must support a function called PRF. If they do not, BesaLock says so and adds nothing.
    - A passkey works only at the address where you made it, and not at an IP address.
    - The extension and the command line unlock with the passphrase only.
    If you lose a device or a security key, remove its passkey here.
  `,
  devices: `
    ## Add a device
    1. On a device that already works, open [[nav.settings]], [[settings.setup-code]] and choose [[settings.setup-code.show]]. The code is also on your recovery kit.
    1. On the new device open the web app and choose [[welcome.device]].
    1. Type the code and your passphrase.
    ## Lost a device
    1. Open [[nav.settings]], [[nav.devices]].
    1. Choose [[devices.sign-out]] beside it. It gets nothing new from the server any more.
    1. What it had already loaded is still on it, encrypted. If somebody could know your passphrase, change your most important passwords.
    ## Lock
    - [[app.lock]] closes everything at once.
    - The web app locks by itself when you do nothing for a while. You set the time under [[settings.lock-after]].
    - The extension locks after 10 minutes without mouse and keyboard, at once when the computer is locked, and when you close the browser.
    ## Without a connection
    You can still unlock and read in the extension and on a page that is already open. Changing something needs the server.
    [[activity.title]] on the same page shows who did what in your vaults.
  `,
  install: `
    You can install BesaLock from the browser. It then has its own icon and its own window. It is still the web app of your server, with the same protection: it locks by itself, and closing the window locks it as well.
    ## On a computer with Edge or Chrome
    1. Open BesaLock in the browser.
    1. Open [[nav.settings]] and choose [[install.title]]. If the button is missing, use the icon for installing in the address bar, or the menu of the browser.
    ## On an Android phone with Chrome
    1. Open BesaLock in Chrome.
    1. Open [[nav.settings]] and choose [[install.title]], or in the menu of Chrome "Add to home screen".
    ## On an iPhone or iPad
    1. Open BesaLock in Safari.
    1. Choose the share button, then "Add to Home Screen". There is no button in BesaLock, because Safari does not offer one.
    ## What it needs
    - A phone needs a server it can reach over HTTPS, with a real domain. The way there is the Docker setup in the README. A BesaLock that runs only on your laptop cannot be used from a phone.
    - On your own computer the app works only while \`node besalock.ts\` is running. Otherwise a page tells you so.
    ## In its own window
    - Websites open in your normal browser.
    - After an update of BesaLock, close the window and open it again.
    - To remove the app, use the menu of its window. Your entries stay on the server.
  `,
  import: `
    1. Export your passwords in the old program, see below.
    1. Open [[nav.settings]], [[nav.transfer]].
    1. Choose the vault under [[transfer.into]], then the file.
    1. BesaLock shows how many entries it found. Nothing is saved yet. Check the numbers and start the import.
    ! Delete the exported file afterwards, also from the recycle bin. It holds all your passwords and is not encrypted.
    ## The right file
    - KeePass: XML file from KeePass 2, or CSV file from KeePassXC.
    - Bitwarden: JSON file, without encryption. A CSV file works too.
    - 1Password: CSV file.
    - Others: a CSV table with a first line that names the columns, among them one for the password.
    ## Good to know
    - Folders become groups. Entries that are already in the vault are left out, so a second attempt creates nothing twice.
    - Attachments and passkeys are not taken over. Compare the numbers before you delete the old program.
    - The file is read on your device. The server never gets it.
  `,
  export: `
    The export saves all entries you can read in one encrypted file. It helps when the server is gone, or when you move to another one.
    1. Open [[nav.settings]], [[nav.transfer]].
    1. Under [[transfer.export]] choose a passphrase for the file. It should be as good as your own.
    1. Choose [[transfer.export.start]].
    - Without this passphrase nobody can open the file. BesaLock does not know it.
    - Import it on the same page. BesaLock asks for the passphrase and shows what is inside.
    - The file holds earlier values too. It does not hold people, rights or favourites.
  `,
  privacy: `
    ## What the server never gets
    Titles, websites, usernames, passwords, notes and cards. They are encrypted on your device. Your passphrase and your keys never leave it in readable form.
    ## What the server can see
    - Email addresses, and who is in which company and vault with which rights
    - How many entries there are and roughly how large they are
    - When something was changed, IP addresses and the names of your devices
    ## Where the limits are
    - A program that has taken over your unlocked computer can read what you can read.
    - Whoever runs the server also delivers the web app. A changed web app could take your passphrase. The extension and the command line do not have this weak point.
    - Whoever was in a vault may have copied its passwords.
    - A server can hold back the newest changes. BesaLock notices when something you have already seen is missing or old, and warns you.
    ## Has anybody checked this?
    ! No. No outside expert has reviewed the design and the code of BesaLock yet. There may be mistakes nobody has noticed. Keep real passwords out until the review is done and its serious findings are fixed.
  `,
  keys: `
    ## In the web app
    - |/| goes to the search, wherever entries are listed.
    - |Down| goes from the search into the list. |Down| and |Up| move through it, and |Up| on the first entry leads back to the search.
    - |Enter| opens the entry.
    - |Ctrl+Enter| saves an entry while you edit it.
    - |Esc| leaves the form, and closes lists, menus and questions.
    - |Tab| reaches every button. The first one leads past the bar to the content.
    ## In a list of choices
    - |Down| opens it. Type to look for something, choose with |Enter|.
    ## In the extension
    The search and the list work the same way. In the list of the icon, |Down| and |Up| choose a login, |Enter| fills it in and |Esc| closes it.
  `,
  problems: `
    ## The passphrase is not accepted
    Look out for Caps Lock and the language of the keyboard. The eye in the field shows what you typed. If you have forgotten it, use your recovery kit.
    ## No connection
    You can read, but not change. Ask the person who runs the server whether it is running. BesaLock goes on by itself as soon as the server answers.
    ## “Too many attempts”
    Wait a quarter of an hour. This protects your account from guessing.
    ## Your invitation does not work
    It is valid for 7 days and only once. Ask for a new one.
    ## A warning about the server
    BesaLock refuses data that was changed, is older than what you have seen or was approved by nobody. Tell the person who runs the server. After a return to a backup this is normal: export what is still missing on the server, then choose [[unlock.other]] on the lock screen and add the device again.
    ## Filling in does not work
    See the topic [[help.fill]].
    ## An entry has disappeared
    Somebody may have deleted or moved it, or you are no longer in its vault. [[nav.settings]], [[nav.devices]] shows what happened.
  `,
  people: `
    Owners decide who belongs to the company. Whoever manages a vault decides who is in that vault.
    ## Invite somebody
    1. Open [[nav.people]], type the email address and choose [[people.invite]].
    1. Send the link yourself, for example as a phone message. BesaLock sends no email. The link is valid for 7 days.
    1. When the person has accepted, a hint appears under [[nav.notifications]]. Choose [[people.confirm]].
    1. Compare the [[people.code]] by phone. If you both see the same one, nobody has swapped the keys.
    1. Add the person to the vaults they need.
    ## Roles in the company
    - [[people.role.member]]: uses the vaults they were added to, and can create vaults.
    - [[people.role.owner]]: also invites, confirms and removes people and changes the name of the company.
    Have at least two owners. An owner does not see vaults they were not added to.
    ## Remove somebody
    1. Choose [[people.revoke]] beside the person.
    1. Every vault the person was in gets a new key. For vaults you do not manage, this happens as soon as one of their managers unlocks BesaLock.
    1. Change the passwords the person knew. BesaLock cannot take back what somebody has read.
    ! If the person is the only one who manages a vault of yours, BesaLock refuses. Let somebody else manage it first. What is only in the private vault of the person is lost for the company.
  `,
  run: `
    This is for the person who runs BesaLock. All commands belong into a terminal in the folder of BesaLock.
    ## Start and stop
    $ node besalock.ts
    - The web app is then at |http://localhost:8686|. The window has to stay open. Ctrl+C stops BesaLock.
    - In Visual Studio Code, Ctrl+Shift+B does the same.
    - Only this computer can reach it. For a team see the topic [[help.team]].
    ## Update
    1. Make a backup.
    1. Get the new source code into the folder.
    1. Build the new version. It lies beside the running one.
    1. Stop BesaLock with Ctrl+C and start it again.
    1. Reload the extension and the open pages.
    $ node besalock.ts backup
    $ node besalock.ts update
    ## It does not start
    - |Port 8686 is taken|: BesaLock is probably running in another window.
    - |written by a newer server|: the data belongs to a newer version. Start that one.
    - |THE BACKUP FAILED|: read the reason behind it. Usually the disk is full.
    The data lies in the folder |BesaLock| in your user folder, not beside the program. No command deletes it.
  `,
  backup: `
    BesaLock makes a backup every day, checks that it can be read, and keeps the newest 14. They lie in |BesaLock/backups| in the user folder of the person who runs it.
    ! They lie on the same disk as the data. Copy them to another device regularly.
    Entries stay encrypted in a backup. So a backup does not replace a lost passphrase or a lost recovery kit.
    ## Make one now, and list all
    $ node besalock.ts backup
    $ node besalock.ts backups
    ## Go back to a backup
    1. On a device that still has newer entries, export them first.
    1. Stop BesaLock with Ctrl+C.
    1. Run the command with the name of the file from the list.
    1. Start BesaLock again.
    $ node besalock.ts restore <file>
    The present data is kept as |before-restore-<time>.db|. A damaged file changes nothing.
    ## Afterwards
    - Devices that have seen newer data warn and refuse the older state. Choose [[unlock.other]] there and add the device again.
    - People, devices and passkeys that were removed after the backup are back. Remove them again.
  `,
  team: `
    For a team, BesaLock runs in Docker on a server. You need Docker with Compose, a domain that points to the server, and the open ports 80 and 443.
    1. Build the program and copy the folder |dist/besalock-<version>| to the server.
    1. Set your domain and start it there.
    1. Read the [[form.server-code]] in the log, open your domain and choose [[welcome.create]].
    $ export BESALOCK_DOMAIN=vault.example.com
    $ docker compose -f deploy/compose.yaml up -d --build
    $ docker compose -f deploy/compose.yaml logs server
    The certificate for the encrypted connection is fetched automatically. The server itself has no way to the internet.
    ## Backups
    $ docker compose -f deploy/compose.yaml exec server node server.mjs backup
    $ docker compose -f deploy/compose.yaml cp server:/backups ./besalock-backups
    Copy them to another machine, and look at the log for |THE BACKUP FAILED| now and then.
    ## Go back to a backup
    $ docker compose -f deploy/compose.yaml stop server
    $ docker compose -f deploy/compose.yaml run --rm --no-deps server node server.mjs restore /backups/<file>
    $ docker compose -f deploy/compose.yaml start server
    ! Never delete the Docker volumes |data| and |backups|. They are the only place for the data.
  `,
  sign: `
    A signature lets browsers refuse a changed or older web app after the first visit. It is optional. As long as nobody has made a key, releases are not signed.
    ## Once
    Make the key on a computer you trust, on an empty USB stick.
    $ node release/sign.ts --new-key E:\\besalock-release.key
    ! The secret key belongs only on the stick, with a second copy in another safe place. Never on the server.
    ## For every release
    1. Build it.
    1. Sign it.
    1. Check from outside what the server delivers.
    $ node release/build.ts
    $ node release/sign.ts dist/besalock-<version> E:\\besalock-release.key
    $ node dist/besalock-<version>/cli/besalock.mjs verify <address>
    ## Know this before
    - Browsers that have seen a signed release accept only signed ones from then on. There is no way back.
    - If the key is lost, everyone has to delete the website data and add the device again.
    - Whoever fully controls the server can still get around it. The extension and the command line are the safer clients.
  `,
};
