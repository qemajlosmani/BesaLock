import { open, readFile, stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import {
  BesaClient,
  checkPasswords,
  checkServer,
  currentTotp,
  DEFAULT_PASSWORD_OPTIONS,
  emptyContent,
  fieldValue,
  generatePassword,
  groupsBelow,
  matchesSearch,
  MAX_TEXT,
  MAX_IMPORT,
  PRODUCT_NAME,
  randomBytes,
  subtitle,
  VERSION,
  checkWebApp,
  RELEASE_KEY,
  type DeviceStorage,
  type EntryView,
  type FailReason,
  type GroupView,
  type Result,
} from '@besalock/client';
import type { Ask } from './ask.ts';

export interface World {
  storage: DeviceStorage;
  /** Another key than the built-in one, for tests. */
  releaseKey?: string;
  ask: Ask;
  fetch: typeof fetch;
  now: () => number;
  deviceName: string;
  /** Results. The only thing that reaches a pipe. */
  print: (text: string) => void;
  /** Hints and problems. */
  say: (text: string) => void;
  /** Results go to a person's terminal and not into a pipe. */
  terminal: boolean;
}

export const HELP = `${PRODUCT_NAME} ${VERSION}, command line

  besalock setup                     add this computer with your setup code
  besalock list [words]              list entries: title, user name, vault, group
      --group <name>                 only this group and the groups inside it
      --notes                        only notes
  besalock groups                    list the groups of every vault
  besalock get <title> [field]       show password, username, totp, url or notes;
                                     of a note, its text
  besalock add <title>               save a login
      --username <name> --url <address> --vault <name>
      --group <name>                 a group inside a group: "Social sites/Facebook"
      --generate                     make a password instead of asking for one
  besalock add <title> --note <file>  save the text of a file as a note
  besalock generate [length]         make a password
  besalock security                  password review: weak, repeated, old and leaked ones
      --online                       ask Have I Been Pwned about leaked passwords
      --offline                      forget its answers
  besalock import <file> [--vault <name>]
  besalock export <file>             save everything you can read, encrypted
  besalock check <server address>    does this server work with this program?
  besalock verify <server address>   does this server deliver the signed web app?
  besalock forget                    remove this computer from your account

Your passphrase is asked for every time and never stored. In a script it is read from the
first line of the input. Never put it into the command line.
`;

const TOO_LONG = `A note holds at most ${MAX_TEXT} characters.`;
const LEAKS_EXPLAINED =
  'Asking Have I Been Pwned (api.pwnedpasswords.com) with the first five characters of a SHA-1 hash of each password. It also sees your IP address and the time, but never a password, a user name or a title.';

const REASONS: Partial<Record<FailReason, string>> = {
  entry_too_large: 'This entry is too large. Shorten its text.',
  unreachable: 'The server does not answer.',
  wrong_credentials: 'That did not work. Check what you typed.',
  weak_passphrase: 'This passphrase is too easy to guess. Make it longer.',
  too_many_attempts: 'Too many attempts. Wait a few minutes.',
  invalid_code: 'This setup code is not complete or not valid.',
  offline_read_only: 'Without a connection you can only read.',
  not_allowed: 'You do not have the rights for this.',
  unknown_file: 'This file is damaged, too large or of a kind we do not know.',
  leak_check_failed: 'Not every password could be checked. The service did not answer correctly.',
  file_locked: 'The file could not be opened with this passphrase.',
  client_too_old: 'This program is too old for the server. Update it.',
  server_too_old: 'The server is too old for this program.',
};
const SECURITY = new Set<FailReason>(['tampered', 'rolled_back', 'entry_missing', 'log_invalid']);

/** A problem the person can do something about. */
class Problem extends Error {}

const explain = (reason: FailReason) =>
  SECURITY.has(reason)
    ? `Security warning (${reason}): the server sent something that failed a check. It was refused. Tell the person who runs the server.`
    : (REASONS[reason] ?? `Problem: ${reason}`);

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Problem(explain(result.reason));
  return result.value;
}

/** Entries can come from others. In a terminal, control characters could do things. */
const harmless = (text: string) => text.replace(/[\p{Cc}\p{Cf}]/gu, ' ');

export async function run(args: string[], world: World): Promise<number> {
  try {
    return await dispatch(args, world);
  } catch (error) {
    if (error instanceof Problem || isUsageError(error)) {
      world.say(harmless(error.message));
      return 1;
    }
    throw error;
  }
}
const isUsageError = (error: unknown): error is Error =>
  error instanceof TypeError && 'code' in error && String(error.code).startsWith('ERR_PARSE_ARGS');

async function dispatch(args: string[], world: World): Promise<number> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      username: { type: 'string', default: '' },
      url: { type: 'string', default: '' },
      vault: { type: 'string' },
      group: { type: 'string' },
      generate: { type: 'boolean', default: false },
      note: { type: 'string' },
      notes: { type: 'boolean', default: false },
      online: { type: 'boolean', default: false },
      offline: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', default: false },
    },
  });
  const [command, ...rest] = positionals;
  const { print, say, ask } = world;
  const show = (text: string) => {
    print(world.terminal ? harmless(text) : text);
  };
  if (values.version) {
    print(VERSION);
    return 0;
  }
  if (command === undefined || values.help) {
    print(HELP);
    return values.help ? 0 : 2;
  }
  const needed = (what: string): string => {
    if (!rest[0]) throw new Problem(`Missing: ${what}. See "besalock --help".`);
    return rest[0];
  };

  switch (command) {
    case 'check': {
      const address = needed('server address');
      if (!URL.canParse(address)) throw new Problem('This is not an address.');
      const answer = await checkServer(address, world.fetch);
      if (!answer.ok) throw new Problem(explain(answer.reason));
      print('This server works with this program.');
      return 0;
    }
    case 'generate': {
      const length = rest[0] === undefined ? DEFAULT_PASSWORD_OPTIONS.length : Number(rest[0]);
      if (!Number.isInteger(length) || length < 8 || length > 128)
        throw new Problem('The length has to be between 8 and 128.');
      print(generatePassword({ ...DEFAULT_PASSWORD_OPTIONS, length }, randomBytes));
      return 0;
    }
    case 'setup': {
      const client = await start(world);
      if (client.state().status !== 'new')
        throw new Problem('This computer is already set up. "besalock forget" removes it.');
      const setupCode = (await ask.secret('Setup code')).trim();
      const passphrase = await ask.secret('Passphrase');
      must(await client.addDevice({ setupCode, passphrase, deviceName: world.deviceName }));
      say('This computer is set up.');
      return 0;
    }
    case 'list': {
      const client = await unlocked(world);
      const groups = client.state().groups;
      const inside = values.group === undefined ? null : groupsNamed(client, values.group);
      const paths = new Map(groups.map((group) => [group.id, pathOf(group)]));
      const found = client
        .state()
        .entries.filter((entry) => matchesSearch(entry.content, rest.join(' ')))
        .filter((entry) => inside === null || inside.has(entry.groupId ?? ''))
        .filter((entry) => !values.notes || entry.content.type === 'note')
        .sort((a, b) => a.content.title.localeCompare(b.content.title));
      for (const entry of found) {
        const cells = [
          entry.content.title,
          subtitle(entry.content),
          vaultName(client, entry),
          paths.get(entry.groupId ?? '') ?? '',
        ];
        print(cells.map(harmless).join('\t'));
      }
      if (found.length === 0) say('No entries found.');
      return 0;
    }
    case 'groups': {
      const client = await unlocked(world);
      const { groups } = client.state();
      for (const group of groups)
        print([vaultName(client, group), pathOf(group)].map(harmless).join('\t'));
      if (groups.length === 0) say('There are no groups yet.');
      return 0;
    }
    case 'get': {
      const title = needed('title');
      const client = await unlocked(world);
      const entry = oneEntry(client, title);
      const field = rest[1] ?? (entry.content.type === 'note' ? 'notes' : 'password');
      const value = valueOf(entry, field, world.now());
      if (field === 'notes' && world.terminal) print(value.split('\n').map(harmless).join('\n'));
      else show(value);
      return 0;
    }
    case 'add': {
      const title = needed('title');
      const text = values.note === undefined ? null : await textOf(values.note);
      const client = await unlocked(world);
      const vaultId = chooseVault(client, values.vault);
      const groupId = values.group === undefined ? null : oneGroup(client, vaultId, values.group);
      if (text !== null) {
        const note = { ...emptyContent('note', world.now()), title, notes: text, groupId };
        must(await client.saveEntry(vaultId, null, note));
        say('Saved. Delete the file if nobody else should read it.');
        return 0;
      }
      const password = values.generate
        ? generatePassword(DEFAULT_PASSWORD_OPTIONS, randomBytes)
        : await ask.secret('Password for this login');
      const content = emptyContent('login', world.now());
      const typed: Record<string, string> = { username: values.username, password };
      const fields = content.fields.map((f) => ({ ...f, value: typed[f.id] ?? '' }));
      const urls = values.url === '' ? [] : [values.url];
      must(await client.saveEntry(vaultId, null, { ...content, title, fields, urls, groupId }));
      say('Saved.');
      return 0;
    }
    case 'verify': {
      const address = needed('server address');
      const key = world.releaseKey ?? RELEASE_KEY;
      if (key === '') throw new Problem('This program was built without a release key.');
      const server = URL.canParse(address) ? new URL(address).origin : `https://${address}`;
      const check = await checkWebApp(world.fetch, server, key);
      if (check.result === 'unreachable') throw new Problem(explain('unreachable'));
      if (check.result === 'unsigned')
        throw new Problem(
          'SECURITY WARNING: this server delivers a web app without a valid signature.',
        );
      if (check.result === 'changed')
        throw new Problem(
          `SECURITY WARNING: this server delivers changed files: ${check.changed.join(', ')}. Do not type your passphrase there.`,
        );
      print(`The web app is the signed version ${check.version}.`);
      return 0;
    }
    case 'security': {
      const client = await unlocked(world);
      if (values.offline) must(await client.setLeakCheck(false));
      else if (values.online) {
        say(LEAKS_EXPLAINED);
        if (!client.state().leakCheck.on) must(await client.setLeakCheck(true));
        const checked = await client.checkLeaks();
        if (!checked.ok) say(explain(checked.reason));
      }
      const { entries, leakCheck } = client.state();
      const report = checkPasswords(entries, world.now());
      const title = (id: string) =>
        harmless(entries.find((entry) => entry.id === id)?.content.title ?? '');
      print(`${report.checked} passwords checked.`);
      for (const { id, count } of report.leaked)
        print(`Compromised:\t${title(id)}\tfound ${count} times`);
      for (const id of report.weak) print(`Weak:\t${title(id)}`);
      for (const ids of report.reused) print(`Used more than once:\t${ids.map(title).join(', ')}`);
      for (const id of report.old) print(`Old:\t${title(id)}`);
      if (leakCheck.on) {
        const since = leakCheck.since === null ? 'never' : new Date(leakCheck.since).toISOString();
        say(`Asked Have I Been Pwned: ${since.slice(0, 10)}. Not checked: ${leakCheck.open}.`);
        say('Not found there does not mean that a password is strong.');
      }
      return 0;
    }
    case 'import': {
      const path = needed('file');
      const { size } = await stat(path).catch(() => {
        throw new Problem('This file cannot be read.');
      });
      if (size > MAX_IMPORT) throw new Problem(explain('unknown_file'));
      const file = new Uint8Array(await readFile(path));
      const client = await unlocked(world);
      const vaultId = chooseVault(client, values.vault);
      let passphrase = '';
      const preview = await client.previewImport(vaultId, file, passphrase);
      if (!preview.ok && preview.reason === 'file_locked')
        passphrase = await ask.secret('Passphrase of the file');
      const report = must(await client.importFile(vaultId, file, passphrase));
      say(
        `${report.entries} imported, ${report.present} already there, ${report.skipped} not readable, ${report.groups} new groups.`,
      );
      say('Delete the file now if it is not encrypted.');
      return 0;
    }
    case 'export': {
      const path = needed('file');
      const client = await unlocked(world);
      const passphrase = await ask.secret('New passphrase for the file');
      if ((await ask.secret('Repeat it')) !== passphrase)
        throw new Problem('The two passphrases are different.');
      const content = must(await client.exportFile(passphrase));
      // "wx" never overwrites a file.
      const file = await open(path, 'wx', 0o600).catch(() => {
        throw new Problem('The file exists already or cannot be written.');
      });
      try {
        await file.writeFile(content);
      } finally {
        await file.close();
      }
      say('Saved. Without its passphrase nobody can open this file, not even you.');
      return 0;
    }
    case 'forget': {
      const client = await unlocked(world);
      must(await client.forgetDevice());
      say('This computer was removed from your account.');
      return 0;
    }
    default:
      throw new Problem(`Unknown command: ${command}. See "besalock --help".`);
  }
}

const start = ({ storage, fetch, now, deviceName }: World) =>
  BesaClient.start({ storage, fetch, now, deviceName, live: false });

/** Asks for the passphrase and fetches what is new. The keys end with the process. */
async function unlocked(world: World): Promise<BesaClient> {
  const client = await start(world);
  if (client.state().status === 'new')
    throw new Problem('This computer is not set up yet. Run "besalock setup".');
  must(await client.unlock(await world.ask.secret('Passphrase')));
  const { status, online, warnings, kit } = client.state();
  for (const { code } of warnings) world.say(explain(code));
  if (kit.notice === 'replaced') {
    world.say('A new recovery kit was made on another device. The old one no longer works.');
    world.say('If that was not you, change your passphrase now.');
    await client.dismissKitNotice();
  }
  if (status === 'waiting') throw new Problem('An owner has to confirm your invitation first.');
  if (!online) world.say('No connection: showing what this computer saw last.');
  return client;
}

/** The text of a file for a note. Refused when it is no text or too long, never cut off. */
async function textOf(path: string): Promise<string> {
  const { size } = await stat(path).catch(() => {
    throw new Problem('This file cannot be read.');
  });
  // A character takes at most four bytes.
  if (size > MAX_TEXT * 4) throw new Problem(TOO_LONG);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(path));
  } catch {
    throw new Problem('This file is not a text file (UTF-8).');
  }
  if (text.length > MAX_TEXT) throw new Problem(TOO_LONG);
  return text.replaceAll('\r\n', '\n');
}

const pathOf = ({ path }: GroupView) => path.join('/');

/** The groups with this name or way, and everything inside them. */
function groupsNamed(client: BesaClient, name: string): Set<string> {
  const { groups } = client.state();
  const wanted = name.toLocaleLowerCase();
  const found = groups.filter((group) =>
    [pathOf(group), group.name].some((text) => text.toLocaleLowerCase() === wanted),
  );
  if (found.length === 0) throw new Problem('No such group. "besalock groups" lists them.');
  return new Set(found.flatMap(({ id }) => [...groupsBelow(groups, id)]));
}

/** Exactly one group for a new entry. Nothing is created here, a typing mistake is more likely. */
function oneGroup(client: BesaClient, vaultId: string, name: string): string {
  const groups = client.state().groups.filter((group) => group.vaultId === vaultId);
  const wanted = name.toLocaleLowerCase();
  const exact = groups.filter((group) => pathOf(group).toLocaleLowerCase() === wanted);
  const found =
    exact.length > 0 ? exact : groups.filter((g) => g.name.toLocaleLowerCase() === wanted);
  const [group, second] = found;
  if (group === undefined)
    throw new Problem('No such group in this vault. "besalock groups" lists them.');
  if (second !== undefined)
    throw new Problem(`More than one group fits: ${found.map(pathOf).join(', ')}`);
  return group.id;
}

const vaultName = (client: BesaClient, entry: { vaultId: string }) =>
  client.state().vaults.find((vault) => vault.id === entry.vaultId)?.name ?? '';

function chooseVault(client: BesaClient, name: string | undefined): string {
  const { vaults } = client.state();
  const found = name === undefined ? vaults : vaults.filter((vault) => vault.name === name);
  const [vault, second] = found;
  if (vault !== undefined && second === undefined) return vault.id;
  const names = vaults.map((v) => v.name).join(', ');
  throw new Problem(`Choose one vault with --vault. You have: ${names}`);
}

function oneEntry(client: BesaClient, title: string): EntryView {
  const { entries } = client.state();
  const wanted = title.toLocaleLowerCase();
  const exact = entries.filter((entry) => entry.content.title.toLocaleLowerCase() === wanted);
  const found = exact.length > 0 ? exact : entries.filter((e) => matchesSearch(e.content, title));
  const [entry] = found;
  if (entry === undefined) throw new Problem('No entry found.');
  if (found.length > 1)
    throw new Problem(
      `More than one entry fits: ${found.map((e) => `${e.content.title} (${subtitle(e.content)})`).join(', ')}`,
    );
  return entry;
}

function valueOf({ content }: EntryView, name: string, now: number): string {
  if (name === 'url') return content.urls[0] ?? '';
  if (name === 'notes') return content.notes;
  if (name === 'totp') {
    const totp = currentTotp(fieldValue(content, 'totp'), now);
    if (totp === undefined) throw new Problem('This entry has no code generator.');
    return totp.code;
  }
  const field = content.fields.find((f) => f.id === name || f.label === name);
  if (field === undefined) throw new Problem('This entry has no such field.');
  return field.value;
}
