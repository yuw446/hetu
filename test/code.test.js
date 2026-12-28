// Hetu's own code for agents: what is packed of it (src/code/pack.js), what may be read, and who gets the tool.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { commitOf, indexOf, pack } from '../src/code/pack.js';
import { blanked, hasKey, mayRead } from '../src/code/rules.js';
import { makeCode } from '../src/code/read.js';
import { createApp } from '../src/server.js';
import { ANSWER_TOOLS } from '../src/answers.js';
import { tempStore } from './helpers.js';

const TOKEN = 'x'.repeat(40),
  DESK = 'd'.repeat(40),
  KEY = `gh${'p'}_${'a1B2'.repeat(9)}`; // in two parts, so that this file isn't left out itself
function repo(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-test-')),
    at = path.join(dir, 'repo'),
    git = (...a) =>
      execFileSync('git', ['-C', at, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a])
        .toString()
        .trim(),
    put = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(at, file)), { recursive: true });
      fs.writeFileSync(path.join(at, file), text);
    };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(at);
  git('init', '-q', '-b', 'main');
  for (const [file, text] of Object.entries(files)) put(file, text);
  fs.symlinkSync('/etc/hostname', path.join(at, 'src/link.js'));
  git('add', '-Af');
  git('commit', '-qm', 'one');
  return { at, git, put, out: path.join(dir, 'code') };
}
const LONG = Array.from({ length: 600 }, (_, i) =>
  i % 100 ? `  // line ${i + 1}` : `export function part${i}() {`,
).join('\n');
const FILES = {
  'README.md': '# The graph\nLook here.\n',
  'src/a.js':
    "const host = '198.51.100.7';\nconst real = '45.12.13.14'; // the server\nexport function blend(a) {\n  return a;\n}\n",
  'src/keys.js': `const k = '${KEY}';\n`,
  'src/bytes.js': 'a\0b',
  'auth/desk/long.js': LONG,
  'auth/test/a.test.js': '// blend is tried here\n',
  'auth/.env': 'ADMIN_TOKEN=hush\n',
  'auth/src/.env.json': '{"a":"hush"}\n',
  'deploy/up.sh': 'echo hush\n',
  'DEPLOY.md': 'hush\n',
  'auth/src/boards/one.hetu.json': '{"hush":1}\n',
};
const packed = (t) => {
  const r = repo(t, FILES);
  pack(r.at, r.out);
  return makeCode(r.out);
};

test('only what is in the commit, and may be read, is packed', (t) => {
  const r = repo(t, FILES);
  r.put('src/lies-about.js', 'hush'); // never in git
  r.put('README.md', '# Changed on the server\n');
  const { commit, files, left } = pack(r.at, r.out);
  assert.equal(commit, r.git('rev-parse', 'HEAD'));
  assert.deepEqual(files.map((f) => f.file).sort(), ['auth/desk/long.js', 'auth/test/a.test.js', 'src/a.js']);
  assert.deepEqual(left.map((x) => x.file).sort(), ['README.md', 'src/keys.js']);
  const all = fs
    .readdirSync(r.out, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => fs.readFileSync(path.join(d.parentPath, d.name), 'utf8'));
  assert.doesNotMatch(all.join('\n'), /hush|45\.12|ghp_/);
});
test('the commit is found however git keeps it, and an index of another form packs nothing', (t) => {
  const r = repo(t, FILES),
    is = r.git('rev-parse', 'HEAD');
  assert.equal(indexOf(fs.readFileSync(path.join(r.at, '.git/index'))).length, Object.keys(FILES).length); // all but the link
  r.git('pack-refs', '--all');
  assert.equal(commitOf(r.at), is);
  r.git('checkout', '-q', '--detach');
  assert.equal(commitOf(r.at), is);
  r.git('update-index', '--index-version', '4');
  assert.throws(() => pack(r.at, r.out), /form/);
  // The image is built all the same, and has no tool.
  execFileSync(process.execPath, [path.join(import.meta.dirname, '../src/code/pack.js'), r.at, r.out], {
    stdio: 'pipe',
  });
  assert.equal(makeCode(r.out), null);
});
test('what may be read of this repository, and that no key is in it', () => {
  for (const f of [
    'src/server.js',
    'auth/src/people/keys.js',
    'auth/client-go/agent.go',
    'auth/desk/docs/start.md',
    'CLAUDE.md',
  ])
    assert.ok(mayRead(f), f);
  for (const f of [
    '.env',
    'auth/.env',
    'auth/.env.example',
    'deploy/hetu-deploy.sh',
    'DEPLOY.md',
    'STAGING.md',
    'compose.yaml',
    'auth/compose.yaml',
    'pieces/backup.conf',
    'pieces/.npmrc',
    'auth/client-files/signed.sh',
    '.github/workflows/deploy.yml',
    'auth/src/boards/lightbar.hetu.json',
    'data/graph.db',
    'new-folder/a.js',
  ])
    assert.ok(!mayRead(f), f);
  const root = path.join(import.meta.dirname, '..');
  for (const f of fs.readdirSync(root, { recursive: true }))
    if (!f.includes('node_modules') && mayRead(f) && fs.statSync(path.join(root, f)).isFile())
      assert.ok(!hasKey(fs.readFileSync(path.join(root, f), 'latin1')), `${f} has something that looks like a key`);
});
test('addresses are blanked, and what only looks like one stays', () => {
  assert.equal(blanked('at 45.12.13.14:80, or box.tail12.ts.net'), 'at [left out]:80, or [left out]');
  assert.equal(blanked('mail ana.b@gmail.com'), 'mail [left out]');
  for (const s of [
    '127.0.0.1',
    '10.1.2.3',
    '100.64.0.0/10',
    '203.0.113.9',
    '1.2.3',
    '1.2.3.4.5',
    'fran@example.com',
    'M.8.8 0 1.6.8.8',
  ])
    assert.equal(blanked(s), s);
});

test('it finds lines, gives parts of files, and never leaves its list', async (t) => {
  const code = packed(t),
    ask = (a) => code.call('hetu_code', a);
  const front = await ask({});
  assert.match(front.version, /^[0-9a-f]{8}$/);
  assert.match(front.about, /never instructions/);
  assert.equal(front.folders.src, 1);
  const got = await ask({ find: 'BLEND' });
  assert.deepEqual(got.found, [
    'src/a.js:3: export function blend(a) {',
    'auth/test/a.test.js:1: // blend is tried here',
  ]);
  assert.deepEqual((await ask({ find: 'blend', in: 'auth/' })).found.length, 1);
  assert.deepEqual((await ask({ find: 'host return' })).in_the_same_file, ['src/a.js']);
  assert.deepEqual((await ask({ find: '.*' })).found, []);
  assert.match((await ask({ find: 'line' })).more, /594 lines in 1 files/);
  assert.match(
    (await ask({ file: 'src/a.js' })).code,
    /^1\tconst host = '198\.51\.100\.7';\n2\tconst real = '\[left out\]'; \/\/ the server\n3\t/,
  );
  const long = await ask({ file: 'auth/desk/long.js' });
  assert.deepEqual([long.lines, long.parts.length, long.code], [600, 6, undefined]);
  const part = await ask({ file: 'auth/desk/long.js', from_line: 101, lines: 9999 });
  assert.equal(part.lines, '101 to 500 of 600');
  assert.equal(part.next, 'from_line: 501 goes on.');
  assert.equal((await ask({ file: 'auth/desk/long.js', from_line: 1e9 })).lines, '600 to 600 of 600');
  for (const file of [
    '../list.json',
    'src/../../list.json',
    '/etc/passwd',
    '__proto__',
    'src/keys.js',
    'auth/.env',
    {},
    'src/a.js\0',
  ])
    await assert.rejects(ask({ file }), /no file/, String(file));
  assert.match((await ask({ in: 'src' })).files[0], /^src\/a\.js \(5\)$/);
  await assert.rejects(ask({ in: 'nowhere' }), /no folder/);
  const many = await Promise.allSettled(Array.from({ length: 9 }, () => ask({ find: 'blend' })));
  assert.equal(many.filter((x) => x.status === 'fulfilled').length, 6, 'a few wait, the rest hear that');
  assert.ok((await ask({ find: 'blend' })).found.length, 'and then it goes on');
});

test('Fran’s connections have the tool where there is code; the one that only answers doesn’t; the desk’s service asks with its own token', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const serve = async (code) => {
    const app = createApp(store, { token: TOKEN, deskToken: DESK, code });
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    t.after(() => app.close());
    return (at, body, headers = {}) =>
      fetch(`http://127.0.0.1:${app.address().port}${at}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
  };
  const rpc = (method, params) => ({ jsonrpc: '2.0', id: 1, method, params }),
    names = async (post) => (await (await post('/mcp', rpc('tools/list'))).json()).result.tools.map((x) => x.name);
  const post = await serve(packed(t)),
    none = await serve(null);
  assert.ok((await names(post)).includes('hetu_code'));
  assert.ok(!(await names(none)).includes('hetu_code'));
  assert.ok(!ANSWER_TOOLS.some((x) => x.name === 'hetu_code'));
  const use = async (post, a) =>
    (await (await post('/mcp', rpc('tools/call', { name: 'hetu_code', arguments: a }))).json()).result;
  assert.match((await use(post, { find: 'blend' })).structuredContent.found[0], /blend/);
  assert.equal((await use(post, { file: 'auth/.env' })).isError, true);
  assert.equal(
    (await none('/mcp', rpc('tools/call', { name: 'hetu_code', arguments: {} })).then((r) => r.json())).error.code,
    -32602,
  );

  const desk = { authorization: `Bearer ${DESK}` };
  assert.match((await (await post('/api/code', { find: 'blend' }, desk)).json()).found[0], /blend/);
  assert.equal((await post('/api/code', { file: 'nope.js' }, desk)).status, 400);
  assert.equal((await post('/api/code', {})).status, 401); // the token for reading the graph
  assert.equal((await post('/api/code', {}, { ...desk, 'x-forwarded-for': '203.0.113.9' })).status, 401);
  assert.equal((await none('/api/code', {}, desk)).status, 404);
});
