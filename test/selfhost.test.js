// The settings of a Hetu on someone's own server (selfhost/).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { problemWith, problemWithName, newSecrets, envFor, appsEnv, nginxFrom, theirs } from '../selfhost/settings.js';
import { copyWithTexts } from '../selfhost/texts.js';

const GOOD = {
  HETU_DOMAIN: 'hetu.example.com',
  HETU_OWNER: 'Ada@example.com',
  HETU_OWNER_NAME: 'Ada',
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'google-secret',
  HETU_PEOPLE: 'bo@example.com, cy@example.com',
};
const file = (f) => fs.readFileSync(new URL(`../deploy/${f}`, import.meta.url), 'utf8');

test('wrong settings are named', () => {
  assert.equal(problemWith(GOOD), '');
  for (const HETU_DOMAIN of ['', 'https://hetu.example.com', 'hetu', '203.0.113.5', 'a.example;}', 'a.example\nb'])
    assert.match(problemWith({ ...GOOD, HETU_DOMAIN }), /HETU_DOMAIN/, HETU_DOMAIN);
  for (const HETU_OWNER of ['', '*', 'ada', 'a@example.com,b@example.com'])
    assert.match(problemWith({ ...GOOD, HETU_OWNER }), /HETU_OWNER/, HETU_OWNER);
  for (const HETU_OWNER_NAME of ['', "O'", 'a`${x}', '<b>', 'a\nb', '\\'])
    assert.match(problemWith({ ...GOOD, HETU_OWNER_NAME }), /HETU_OWNER_NAME/, HETU_OWNER_NAME);
  assert.equal(problemWith({ ...GOOD, HETU_OWNER_NAME: 'Zoë 李 St. Anne-Marie' }), '');
  assert.match(problemWith({ ...GOOD, HETU_PEOPLE: '*' }), /HETU_PEOPLE/);
  assert.match(problemWith({ ...GOOD, GOOGLE_CLIENT_SECRET: '' }), /GOOGLE/);
});

test('each service gets only what it uses, and Hetu stays the owner’s', () => {
  const s = newSecrets(),
    e = envFor({ ...GOOD, SOMETHING: 'else' }, s, '/data');
  assert.equal(new Set(Object.values(s)).size, 5);
  assert.ok(Object.values(s).every((x) => /^[0-9a-f]{64}$/.test(x)));
  assert.equal(e.auth.SIGNIN_EMAILS, 'ada@example.com,bo@example.com,cy@example.com');
  for (const v of [e.auth.APP_HETU_EMAILS, e.auth.OWNER_EMAILS, e.graph.ALLOWED_EMAILS, e.pieces.PIECES_OWNER])
    assert.equal(v, 'ada@example.com');
  assert.ok(
    !('COOKIE_DOMAIN' in e.auth) && Object.values(e).every((x) => !('SOMETHING' in x) && x.HOST === '127.0.0.1'),
  );
  assert.equal(e.auth.SHELF_FROM, 'off', 'no address of anybody else’s unless it’s set');
  for (const k of ['graph', 'pieces']) assert.ok(!Object.values(e[k]).includes('google-secret'));
  assert.ok(!Object.values(e.pieces).includes(s.admin));
  assert.ok(!Object.values(e).some((x) => Object.values(x).some((v) => /home\.test/.test(v))));
});

test('nginx keeps the live site’s rules at the new address', () => {
  const { main, proxy } = nginxFrom(file('nginx-hetu.conf'), file('nginx-hetu-proxy.snippet.conf'), 'hetu.example.com');
  const rules = main.replace(/#.*/g, '');
  assert.ok(!/home\.test|\/etc\/nginx|listen 80;/.test(rules));
  assert.match(rules, /listen 8080;/);
  assert.match(rules, /server_name hetu\.example\.com;/);
  assert.match(rules, /location \^~ \/admin\/ \{ return 404; \}/);
  assert.match(rules, /location = \/verify \{ return 404; \}/);
  assert.match(rules, /location \^~ \/i\/ \{\s+error_log \/dev\/null;/);
  assert.match(proxy, /X-Forwarded-For/);
  assert.match(proxy, /X-Forwarded-Proto https;/);
  assert.throws(() => nginxFrom('server {}', '', 'x.example'), /has changed/);
});

test('the texts get the owner’s name and address, and addresses code compares with stay', () => {
  const to = (x) => theirs(x, 'Ada', 'hetu.example.com');
  assert.equal(
    to('Ask Fran to open hetu.home.test. Fran’s desk, at hetu.home.test/account'),
    'Ask Ada to open hetu.example.com. Ada’s desk, at hetu.example.com/account',
  );
  assert.equal(to('Connect to home.test'), 'Connect to hetu.example.com');
  for (const same of [
    "origin === 'https://hetu.home.test'",
    '.home.test',
    "'fran-menu-close'",
    'fran_session',
    'hello@home.test',
    'hetu-kit/source',
  ])
    assert.equal(to(same), same);
});

test('a backup has the databases and files, and nothing from a folder called backups', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-backup-')),
    DATA_DIR = path.join(dir, 'data'),
    out = path.join(dir, 'out');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const d of ['auth/backups', 'pieces/backups/old', 'pieces/files', 'graph'])
    fs.mkdirSync(path.join(DATA_DIR, d), { recursive: true });
  for (const f of [
    'auth/backups/keys-secret',
    'pieces/backups/history-key.pem',
    'pieces/backups/old/x',
    'pieces/files/abc',
    'secrets.json',
  ])
    fs.writeFileSync(path.join(DATA_DIR, f), f);
  const db = new DatabaseSync(path.join(DATA_DIR, 'auth/auth.db'));
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES ('kept')"); // still open, so the row is only in the -wal file
  const run = spawnSync(
    process.execPath,
    ['--disable-warning=ExperimentalWarning', fileURLToPath(new URL('../selfhost/backup.js', import.meta.url))],
    { env: { ...process.env, DATA_DIR } },
  );
  db.close();
  assert.equal(run.status, 0, String(run.stderr));
  fs.mkdirSync(out);
  assert.equal(spawnSync('tar', ['-xz', '-C', out], { input: run.stdout }).status, 0);
  const got = fs
    .readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.relative(out, path.join(f.parentPath, f.name)))
    .sort();
  assert.deepEqual(got, ['auth/auth.db', 'pieces/files/abc', 'secrets.json']);
  const back = new DatabaseSync(path.join(out, 'auth/auth.db'));
  assert.equal(back.prepare('SELECT x FROM t').get().x, 'kept');
  back.close();
  assert.ok(!fs.existsSync(path.join(DATA_DIR, '.backup')));
});

test('beside other sites, only the server itself reaches Hetu, and a visitor can’t say where they are from', () => {
  const read = (f) => fs.readFileSync(new URL(`../selfhost/${f}`, import.meta.url), 'utf8');
  assert.deepEqual(
    [...read('behind-nginx.yaml').matchAll(/^\s+- "(.*:8080)"$/gm)].map((m) => m[1]),
    ['127.0.0.1:${HETU_PORT:-8799}:8080'],
  );
  assert.match(read('nginx-in-front.conf'), /X-Forwarded-For \$remote_addr;/);
  assert.match(read('nginx-in-front.conf'), /proxy_set_header Cookie \$hetu_own_cookie;/);
  assert.notEqual(
    envFor({ HETU_DOMAIN: 'hetu.example.com', HETU_OWNER: 'ada@example.com' }, newSecrets(), '/data').auth
      .SESSION_COOKIE,
    'fran_session',
  );
});

test('what holds the sign-ins of connected apps gets no secret, and no way to the rest', () => {
  const yaml = fs.readFileSync(new URL('../selfhost/compose.yaml', import.meta.url), 'utf8'),
    apps = yaml.slice(yaml.indexOf('\n  apps:\n'), yaml.indexOf('# Answers https'));
  assert.ok(!/env_file|hetu-data|ports:/.test(apps));
  assert.match(apps, /networks: \[apps\]/);
  const env = appsEnv({ ...GOOD, APPS_SOCKET: '/run/apps/apps.sock' }, '/data');
  assert.equal(env.BASE_URL, 'https://hetu.example.com');
  assert.ok(!Object.values(env).some((v) => /secret/.test(v)));
  assert.equal(problemWithName({ HETU_DOMAIN: 'hetu.example.com', HETU_OWNER_NAME: 'Ada' }), '');
  assert.match(problemWithName({ HETU_DOMAIN: 'hetu.example.com' }), /HETU_OWNER_NAME/);
});

test('the copy that runs has the owner’s name, and the large downloads aren’t copied into memory', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-copy-')),
    from = path.join(dir, 'from'),
    to = path.join(dir, 'to');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const d of ['src', 'client-files', 'desk/libs']) fs.mkdirSync(path.join(from, 'auth', d), { recursive: true });
  for (const f of [
    'src/a.js',
    'desk/libs/b.js',
    'client-files/app.dmg',
    'client-files/README.md',
    'src/mcp-tools.json',
  ])
    fs.writeFileSync(path.join(from, 'auth', f), 'Ask Fran');
  copyWithTexts(from, to, ['auth'], 'Ada', 'hetu.example.com');
  const read = (f) => fs.readFileSync(path.join(to, 'auth', f), 'utf8');
  assert.equal(read('src/a.js'), 'Ask Ada');
  assert.equal(read('src/mcp-tools.json'), 'Ask Ada');
  assert.equal(read('desk/libs/b.js'), 'Ask Fran');
  assert.ok(fs.lstatSync(path.join(to, 'auth/client-files')).isSymbolicLink());
  assert.equal(read('client-files/README.md'), 'Ask Fran'); // what it points to is never written
});

// nginx's own rules, tried here with the same expressions, since the tests run without nginx.
test('beside other sites, only the cookies this Hetu sets itself go on to it', () => {
  const conf = fs.readFileSync(new URL('../selfhost/nginx-in-front.conf', import.meta.url), 'utf8'),
    maps = [...conf.matchAll(/^ {4}"~(\^.*\$)" /gm)].map((m) => new RegExp(m[1]));
  assert.equal(maps.length, 7);
  const passed = (cookie) => {
    let c = cookie;
    for (const m of maps.slice(0, -1)) c = c.replace(m, (...a) => Object.values(a.at(-1)).join(''));
    return maps.at(-1).test(c) ? c : 'only the sign-in';
  };
  const own = 'hetu_own_session=a; __Host-hetu_check_open_b-1=c; hetu_theme=dark; fran_auth_state=x.y';
  assert.equal(passed(own), own);
  assert.equal(passed(''), '');
  for (const other of ['fran_session', 'fran_session', 'session', 'xhetu_own_session', '__Secure-x'])
    for (const c of [
      `${other}=SECRET`,
      `${other}=SECRET; ${own}`,
      `${own}; ${other}=SECRET`,
      `hetu_theme=dark; ${other}=SECRET; hetu_own_session=a;${other}=SECRET; z=SECRET; hetu_no_dev=1`,
      `${`${other}=SECRET; hetu_a=1; `.repeat(9)}hetu_own_session=a`,
      `;;  ${other}=SECRET ;; hetu_own_session=a; SECRET`,
    ])
      assert.doesNotMatch(passed(c), /SECRET/, c);
  assert.match(passed('fran_session=SECRET; hetu_own_session=a'), /hetu_own_session=a/);
});

test("the build leaves out settings and data, and takes the client's downloads along whatever a .dockerignore at the top says", () => {
  const out = fs.readFileSync(new URL('../selfhost/Dockerfile.dockerignore', import.meta.url), 'utf8').split('\n');
  for (const x of ['**/.env', '**/.git', '**/data']) assert.ok(out.includes(x), x);
  assert.ok(!out.some((x) => !x.startsWith('#') && /client/.test(x)));
});
