#!/usr/bin/env node
import { hostname } from 'node:os';
import { askFrom } from './ask.ts';
import { run } from './commands.ts';
import { defaultFile, FileStorage } from './file-storage.ts';

process.exitCode = await run(process.argv.slice(2), {
  storage: new FileStorage(defaultFile(process.env, process.platform)),
  ask: askFrom(process.stdin, process.stderr),
  fetch,
  now: () => Date.now(),
  deviceName: `Command line, ${hostname()}`.slice(0, 60),
  print: (text) => {
    console.log(text);
  },
  say: (text) => {
    console.error(text);
  },
  terminal: process.stdout.isTTY,
});
