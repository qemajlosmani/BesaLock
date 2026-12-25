# Security tests

- `attacks.test.ts`: a server that lies (`lying-server.ts`, `forger.ts`), one test for each attack of `docs/attack-list.md` that a client has to refuse.
- `kit.test.ts`: replacing the recovery kit, also with a lying server and a broken connection (A49 to A51).
- `client.test.ts`: the normal work of the client with the real server.
- `cli.test.ts`: the command line, import and export.
- `e2e/`: web app and extension in a real Edge, with `pnpm e2e` after `pnpm build`. `help.e2e.ts` opens every topic of the help in both languages.
- `no-test-code.test.ts`: made-up data and test helpers are used by tests only. `e2e/release.e2e.ts` looks into the finished release for the same.

Attacks tested elsewhere: A10 and A13 in `packages/crypto`, A12 in `apps/server`, A24 to A26 in `apps/extension/src/rules.test.ts` and `e2e/extension.e2e.ts`, A31 in `apps/server`, A32 in `client.test.ts`, A33 to A35 in `e2e/icons-attacks.e2e.ts`, A36 in `packages/core/src/same-site.test.ts` and `e2e/icons.e2e.ts`, A27 in `packages/core/src/import.test.ts`.
