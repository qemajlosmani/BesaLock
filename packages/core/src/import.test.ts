import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { emptyContent, fieldValue } from './entry-content.ts';
import { MAX_IMPORT, parseCsv, readExport, readImport } from './import.ts';

const read = (text: string) => readImport(new TextEncoder().encode(text), 5);
const contents = (result: ReturnType<typeof read>) =>
  (result?.entries ?? []).map(({ content }) => content);

test('Bitwarden JSON with every kind of item', () => {
  const file = {
    encrypted: false,
    folders: [{ id: 'f', name: 'Work/Servers' }],
    collections: [{ id: 'c', name: 'Shared' }],
    items: [
      {
        type: 1,
        name: 'Shop',
        folderId: 'f',
        collectionIds: ['c'],
        notes: null,
        login: {
          username: 'anna',
          password: 'pw',
          totp: 'ABC',
          uris: [{ uri: 'https://a.example' }],
        },
        fields: [{ name: 'PIN', value: '12', type: 1 }],
        passwordHistory: [{ password: 'old', lastUsedDate: '2024-01-01T00:00:00Z' }],
      },
      { type: 2, name: 'Alarm', notes: 'text' },
      { type: 3, name: 'Card', card: { number: '1', expMonth: '4', expYear: '2030', code: '9' } },
      { type: 4, name: 'Me', identity: { firstName: 'Anna', ssn: '7', title: null } },
      { type: 'wrong' },
    ],
  };
  const result = read(JSON.stringify(file));
  expect(result?.skipped).toBe(1);
  const [shop, alarm, card, me] = contents(result);
  expect(result?.entries.map(({ path }) => path)).toEqual([['Work', 'Servers'], [], [], []]);
  expect(shop).toMatchObject({
    type: 'login',
    title: 'Shop',
    urls: ['https://a.example'],
    tags: ['Shared'],
    history: [{ fieldId: 'password', value: 'old', replacedAt: 1_704_067_200_000 }],
  });
  expect(shop?.fields.at(-1)).toMatchObject({ label: 'PIN', kind: 'secret', value: '12' });
  expect(alarm).toMatchObject({ type: 'note', notes: 'text', fields: [] });
  expect(card && fieldValue(card, 'expires')).toBe('4/2030');
  expect(me?.fields.map((f) => [f.label, f.kind])).toEqual([
    ['firstName', 'text'],
    ['ssn', 'secret'],
  ]);
});

test('an encrypted Bitwarden file is refused, not misread', () => {
  expect(read('{"encrypted":true,"items":[]}')).toBeUndefined();
});

test.each([
  [
    '1Password',
    'Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes',
    'Shop,https://a.example,anna,"p,""w",,false,false,Work/Shops;Old,hi',
    ['Work', 'Shops'],
  ],
  [
    'Bitwarden',
    'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp',
    'Work/Shops,,login,Shop,hi,,0,https://a.example,anna,"p,""w",',
    ['Work', 'Shops'],
  ],
  [
    'KeePassXC',
    '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"',
    '"Root/Work/Shops","Shop","anna","p,""w","https://a.example","hi","","0","2024","2024"',
    ['Work', 'Shops'],
  ],
  [
    'LastPass',
    'url,username,password,totp,extra,name,grouping,fav',
    'https://a.example,anna,"p,""w",,hi,Shop,Work\\Shops,',
    ['Work', 'Shops'],
  ],
  [
    'KeePass 1',
    '"Account","Login Name","Password","Web Site","Comments"',
    '"Shop","anna","p,""w","https://a.example","hi"',
    [],
  ],
  [
    'Excel in German',
    'Titel;Benutzername;Passwort;Webseite;Notizen',
    'Shop;anna;"p,""w";https://a.example;hi',
    [],
  ],
])('table from %s', (_name, header, row, path) => {
  const result = read(`\uFEFF${header}\r\n${row}\r\n`);
  const [entry] = contents(result);
  expect(result?.entries[0]?.path).toEqual(path);
  expect(entry).toMatchObject({ title: 'Shop', urls: ['https://a.example'], notes: 'hi' });
  expect(entry && [fieldValue(entry, 'username'), fieldValue(entry, 'password')]).toEqual([
    'anna',
    'p,"w',
  ]);
  expect(entry?.fields).toHaveLength(3);
});

test('unknown columns are kept', () => {
  const [entry] = contents(read('name,password,Customer number\nShop,pw,77'));
  expect(entry?.fields.at(-1)).toMatchObject({ label: 'Customer number', value: '77' });
});

const keepass = (inside: string, before = '') =>
  `<?xml version="1.0" encoding="utf-8"?>${before}<KeePassFile><Meta><RecycleBinUUID>bin</RecycleBinUUID></Meta><Root><Group><UUID>a</UUID><Name>DB</Name>${inside}</Group></Root></KeePassFile>`;
const field = (key: string, value: string) =>
  `<String><Key>${key}</Key><Value ProtectInMemory="True">${value}</Value></String>`;

test('KeePass XML with groups, old passwords and the recycle bin', () => {
  const history = `<History><Entry>${field('Password', 'old')}<Times><LastModificationTime>2024-01-01T00:00:00Z</LastModificationTime></Times></Entry></History>`;
  const entry = `<Entry>${field('Title', 'A &amp; B')}${field('UserName', 'anna')}${field('Password', '&lt;pw&gt;&#33;')}${field('URL', 'https://a.example')}${field('PIN', '12')}<Tags>x;y</Tags>${history}</Entry>`;
  const result = read(
    keepass(
      `<Group><UUID>b</UUID><Name>Work</Name><Group><Name>Servers</Name>${entry}</Group></Group><Group><UUID>bin</UUID>${entry}</Group>`,
    ),
  );
  expect(result?.entries).toHaveLength(1);
  const [only] = contents(result);
  expect(result?.entries[0]?.path).toEqual(['Work', 'Servers']);
  expect(only).toMatchObject({ title: 'A & B', tags: ['x', 'y'] });
  expect(only && fieldValue(only, 'password')).toBe('<pw>!');
  expect(only?.history.map((h) => h.value)).toEqual(['old']);
  expect(only?.fields.at(-1)).toMatchObject({ label: 'PIN', value: '12' });
});

test('A27: manipulated files are refused', () => {
  const bomb = '<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;">]>';
  for (const bad of [
    '',
    'hello',
    '{',
    '{"encrypted":false}',
    '[]',
    'name,password\n"open',
    'a,b\n1,2',
    '<html></html>',
    '<KeePassFile><Root></KeePassFile></Root>',
    keepass('<Entry></Entry>', bomb),
    keepass('<Group>'.repeat(200) + '</Group>'.repeat(200)),
  ])
    expect(read(bad), bad.slice(0, 40)).toBeUndefined();
  expect(readImport(new Uint8Array(MAX_IMPORT + 1), 5)).toBeUndefined();
  // One field that is too long skips its row only.
  expect(read(`name,password\n${'x'.repeat(2000)},a\nok,b`)).toMatchObject({ skipped: 1 });
  expect(read(`name,password\n${'x,y\n'.repeat(10_001)}`)).toBeUndefined();
  // Keys with a special meaning in JavaScript stay data.
  const polluted =
    '{"encrypted":false,"items":[{"type":4,"name":"x","identity":{"__proto__":"1"}}]}';
  read(polluted);
  expect(({} as Record<string, unknown>)['1']).toBeUndefined();
});

test('A27: large hostile files are read quickly', () => {
  const start = performance.now();
  read('<KeePassFile>' + '<a '.repeat(300_000));
  read('<!--'.repeat(300_000));
  read(`name,password\n${'"'.repeat(1_000_001)}`);
  read('&#'.repeat(500_000));
  expect(performance.now() - start).toBeLessThan(3000);
});

test('A27: folders nested too deeply, too many or with odd names', () => {
  const folder = Array.from({ length: 12 }, (_, i) => `f${i + 1}`).join('/');
  const [deep] = read(`folder,name,password\n${folder},a,b`)?.entries ?? [];
  expect(deep?.path).toHaveLength(8);
  expect(deep?.path.at(-1)).toBe('f8 / f9 / f10 / f11 / f12');
  const [odd] = read(`folder,name,password\n// ${'x'.repeat(99)}😀/,a,b`)?.entries ?? [];
  expect(odd?.path).toEqual(['x'.repeat(99)]);
  const many = Array.from({ length: 1001 }, (_, i) => `f${i},a,b`).join('\n');
  expect(read(`folder,name,password\n${many}`)).toBeUndefined();
});

test('A38: our own export: groups, the older kind without, and a manipulated tree', () => {
  const entry = { ...emptyContent('login', 5), title: 'Shop' };
  const own = (content: object) =>
    readExport(new TextEncoder().encode(JSON.stringify({ createdAt: 5, ...content })));
  const groups = [
    { id: 'b', name: 'Shops', parentId: 'a' },
    { id: 'a', name: 'Work', parentId: null },
  ];
  const vault = { name: 'Office', groups, entries: [{ ...entry, groupId: 'b' }] };
  expect(own({ schema: 2, vaults: [vault] })).toMatchObject({
    groups: [['Work'], ['Work', 'Shops']],
    entries: [{ path: ['Work', 'Shops'], content: { title: 'Shop' } }],
  });
  const before = Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'groupId'));
  expect(
    own({ schema: 1, vaults: [{ name: 'Office', entries: [entry, { ...before, schema: 1 }] }] }),
  ).toMatchObject({ groups: [], entries: [{ path: [] }, { path: [] }] });
  const loop = [
    { id: 'a', name: 'A', parentId: 'b' },
    { id: 'b', name: 'B', parentId: 'a' },
  ];
  expect(own({ schema: 2, vaults: [{ ...vault, groups: loop }] })?.groups).toEqual([
    ['A'],
    ['A', 'B'],
  ]);
  expect(own({ schema: 3, vaults: [] })).toBeUndefined();
  expect(own({ schema: 2, vaults: [{ name: 'x', entries: [] }] })).toBeUndefined();
  const chain = Array.from({ length: 10_000 }, (_, i) => ({
    id: `g${i}`,
    name: 'g',
    parentId: `g${i + 1}`,
  }));
  const start = performance.now();
  expect(own({ schema: 2, vaults: [{ ...vault, groups: chain }] })?.groups).toHaveLength(10_000);
  expect(performance.now() - start).toBeLessThan(3000);
});

test('no input makes the reader crash', async () => {
  const pieces = fc.constantFrom(
    '<',
    '>',
    '/',
    'KeePassFile',
    '"',
    ',',
    '\n',
    '{',
    '&#x41;',
    'password',
    '<Entry>',
    '</Entry>',
  );
  await fc.assert(
    fc.property(fc.array(fc.oneof(pieces, fc.string())), (parts) => {
      const result = read(parts.join(''));
      expect(result === undefined || Array.isArray(result.entries)).toBe(true);
    }),
  );
});

test('every table survives being written and read', async () => {
  const cell = fc.string().filter((s) => s.trim() !== '');
  await fc.assert(
    fc.property(
      fc.array(fc.array(cell, { minLength: 3, maxLength: 3 }), { minLength: 1 }),
      (rows) => {
        const all = [['a', 'b', 'c'], ...rows];
        const text = all
          .map((r) => r.map((c) => `"${c.replaceAll('"', '""')}"`).join(','))
          .join('\n');
        expect(parseCsv(text)).toEqual(all);
      },
    ),
  );
});

test('notes from KeePass and from tables without a type stay notes', () => {
  const secure = `<Entry>${field('Title', 'Alarm')}${field('Notes', 'Line 1&#10;&lt;b&gt;Line 2')}${field('PIN', '12')}</Entry>`;
  const empty = `<Entry>${field('Title', 'Empty')}</Entry>`;
  const [alarm, nothing] = contents(read(keepass(secure + empty)));
  expect(alarm).toMatchObject({ type: 'note', notes: 'Line 1\n<b>Line 2' });
  expect(alarm?.fields).toMatchObject([{ label: 'PIN', kind: 'secret', value: '12' }]);
  expect(nothing?.type).toBe('login');

  const [note, login] = contents(
    read('Title,Url,Username,Password,Notes\nAlarm,,,,"One\nTwo"\nShop,,anna,,hi'),
  );
  expect(note).toMatchObject({ type: 'note', notes: 'One\nTwo', fields: [] });
  expect(login?.type).toBe('login');
});

test('a note with a user name or password loses neither, and one that is too long is counted', () => {
  const long = 'x'.repeat(100_001);
  const result = read(`type,name,username,password,notes\nnote,A,anna,pw,hi\nnote,B,,,${long}`);
  expect(result?.skipped).toBe(1);
  expect(contents(result)[0]?.fields).toMatchObject([
    { label: 'username', kind: 'text', value: 'anna' },
    { label: 'password', kind: 'secret', value: 'pw' },
  ]);
});
