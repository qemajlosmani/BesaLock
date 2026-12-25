/** Runs in the container "prepare" of deploy/nas/compose.yaml, before each start of the project. */
import { X509Certificate } from 'node:crypto';
import {
  chmodSync,
  chownSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { makeRoot, nasAddress } from './nas-root.ts';

const at = (...parts: string[]) => join('/besalock', ...parts);
/** The number the server runs as. It belongs to no person on the NAS. */
const SERVER = 8787;

function folder(name: string, mode: number, owner = 0): void {
  mkdirSync(at(name), { recursive: true });
  chownSync(at(name), owner, owner);
  chmodSync(at(name), mode);
}

/** Files that were uploaded can belong to anybody. The containers only have to read them. */
function readable(path: string): void {
  chmodSync(path, 0o755);
  for (const entry of readdirSync(path, { withFileTypes: true }))
    if (entry.isDirectory()) readable(join(path, entry.name));
    else chmodSync(join(path, entry.name), 0o644);
}

function certificate(address: string): void {
  folder('certificates', 0o700);
  folder('certificates/root', 0o700);
  folder('certificates/caddy', 0o700);
  folder('install-on-devices', 0o755);
  const [file, key] = [at('certificates/root/root.crt'), at('certificates/root/root.key')];
  if (!existsSync(file) || !existsSync(key)) {
    const made = makeRoot(address, Date.now());
    writeFileSync(key, made.key, { mode: 0o600 });
    writeFileSync(file, made.certificate, { mode: 0o600 });
    console.log('A new root certificate was made. Install it on your devices, see README.md.');
  }
  const root = new X509Certificate(readFileSync(file));
  if (root.subject !== `CN=BesaLock ${address}`)
    throw new Error(
      `The certificate belongs to "${root.subject.slice(12)}", but compose.yaml now says "${address}". ` +
        'Put the old address back. If you really want a new one, read "Change the address" in README.md.',
    );
  const text = [
    `Address:             ${address}`,
    `Valid until:         ${new Date(root.validTo).toISOString().slice(0, 10)}`,
    `SHA-256 fingerprint: ${root.fingerprint256}`,
    `SHA-1 fingerprint:   ${root.fingerprint}`,
  ].join('\n');
  writeFileSync(at('install-on-devices/besalock-root.crt'), readFileSync(file), { mode: 0o644 });
  writeFileSync(at('install-on-devices/fingerprint.txt'), `${text}\n`, { mode: 0o644 });
  console.log(text);
}

/** Hands a file from the folder "restore" to the server, which checks it and puts it in place. */
function backupToRestore(): void {
  // Anybody who may write to this folder on the NAS can put a backup here.
  mkdirSync(at('restore'), { recursive: true });
  const files = readdirSync(at('restore')).filter((name) => name.endsWith('.db'));
  const [file] = files;
  if (file === undefined) return;
  if (files.length > 1)
    throw new Error('There is more than one .db file in the folder "restore". Leave only one.');
  copyFileSync(at('restore', file), at('data/restore.db'));
  renameSync(at('restore', file), at('restore', `${file}.used`));
  console.log(`BesaLock goes back to ${file}. The log of "server" says whether it worked.`);
}

try {
  const address = nasAddress(process.env['BESALOCK_ADDRESS'] ?? '');
  if (address === null || address === 'change-me.local')
    throw new Error('Write the name of your NAS into compose.yaml first, behind "x-address".');
  readable(at('program'));
  folder('data', 0o700, SERVER);
  // Readable, so that you can copy the backups. Entries in them are encrypted.
  folder('backups', 0o755, SERVER);
  certificate(address);
  backupToRestore();
  for (const name of readdirSync(at('data'))) chownSync(at('data', name), SERVER, SERVER);
  console.log(`Ready: https://${address}:${process.env['BESALOCK_PORT'] ?? ''}`);
} catch (error) {
  console.error(`\nBESALOCK DID NOT START. ${error instanceof Error ? error.message : ''}\n`);
  process.exitCode = 1;
}
