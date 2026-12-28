// selfhost/update.sh takes a release only when it's signed with a key this Hetu knows already.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('../selfhost/', import.meta.url)),
  can = spawnSync('ssh-keygen', ['-?']).error === undefined && spawnSync('git', ['--version']).status === 0;

/** A place with releases, a server that has v1, and keys: `ours` and `spare` are known to it, `other` isn't. */
function world(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-update-')),
    at = (...p) => path.join(dir, ...p),
    env = {
      PATH: `${at('bin')}:${process.env.PATH}`,
      HOME: at('home'),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'x',
      GIT_AUTHOR_EMAIL: 'x@example.com',
      GIT_COMMITTER_NAME: 'x',
      GIT_COMMITTER_EMAIL: 'x@example.com',
    },
    run = (cwd, cmd, ...args) => {
      const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' });
      return { ...r, all: r.stdout + r.stderr };
    },
    git = (cwd, ...args) => {
      const r = run(cwd, 'git', ...args);
      assert.equal(r.status, 0, r.all);
      return r.stdout.trim();
    };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const d of ['bin', 'home', 'public/selfhost']) fs.mkdirSync(at(d), { recursive: true });
  for (const k of ['ours', 'spare', 'other'])
    assert.equal(run(dir, 'ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-C', k, '-f', at(k)).status, 0);
  // Docker, as far as this asks it: a backup with three databases, and what was started.
  for (const f of ['a.db', 'b.db', 'c.db']) fs.writeFileSync(at('home', f), '');
  fs.writeFileSync(
    at('bin/docker'),
    `#!/bin/sh\necho "$*" >> ${at('told')}\ncase "$*" in *backup.js*) tar -cz -C ${at('home')} a.db b.db c.db ;; esac\n`,
    { mode: 0o755 },
  );
  const line = (k) =>
      `releases namespaces="git" ${fs
        .readFileSync(at(`${k}.pub`), 'utf8')
        .split(' ')
        .slice(0, 2)
        .join(' ')}`,
    pub = at('public'),
    commit = (what) => {
      fs.writeFileSync(at('public/what'), what);
      git(pub, 'add', '-A');
      git(pub, 'commit', '-qm', what);
    },
    sign = (name, key, ...more) =>
      git(pub, '-c', 'gpg.format=ssh', '-c', `user.signingkey=${at(key)}`, 'tag', '-s', name, '-m', name, ...more);
  git(dir, 'init', '-q', '-b', 'main', pub);
  for (const f of ['update.sh', 'client-files.sh']) fs.copyFileSync(path.join(HERE, f), at('public/selfhost', f));
  fs.writeFileSync(at('public/selfhost/release-keys'), `${line('ours')}\n${line('spare')}\n`);
  commit('one');
  sign('v1', 'ours');
  git(dir, 'clone', '-q', pub, at('server'));
  return {
    at,
    git,
    pub,
    commit,
    sign,
    line,
    update: (...args) => run(at('server/selfhost'), 'sh', 'update.sh', ...args),
    has: () => fs.readFileSync(at('server/what'), 'utf8'),
    built: () => fs.existsSync(at('told')) && /build/.test(fs.readFileSync(at('told'), 'utf8')),
  };
}

test('a signed release is put in, and the one that’s here can be checked', { skip: !can }, (t) => {
  const w = world(t);
  assert.match(w.update('check').stdout, /This is v1/);
  w.commit('two');
  w.sign('v2', 'ours');
  for (let i = 3; i <= 10; i++) w.commit(`${i}`);
  w.sign('v10', 'spare');
  const r = w.update();
  assert.equal(r.status, 0, r.all);
  assert.match(r.stdout, /Updated to v10/);
  assert.equal(w.has(), '10');
  assert.ok(w.built());
  assert.equal(w.update().status, 0, 'again, for the newest Node and nginx');
  assert.match(w.update('check').stdout, /This is v10/);
  w.git(w.at('server'), 'checkout', '-q', '--detach', 'HEAD~1'); // going back a version
  assert.match(w.update('check').stderr, /isn't a signed release/);
  assert.equal(w.update().status, 0);
  assert.equal(w.has(), '10');
});

test('nothing else is put in', { skip: !can }, (t) => {
  const w = world(t);
  // Someone who can write to the public repository, but has no key: a new commit that names a key of their own, too.
  fs.writeFileSync(w.at('public/selfhost/release-keys'), `${w.line('other')}\n`);
  w.commit('bad');
  const own = w.at('server');
  w.git(own, 'config', 'gpg.ssh.allowedSignersFile', '/dev/null'); // what the server's git is set to doesn't count
  w.sign('v2', 'other');
  w.git(w.pub, 'tag', 'v3');
  w.git(w.pub, 'tag', '-am', 'no signature', 'v4');
  // Our signature of v1, under a higher name.
  w.git(w.pub, 'update-ref', 'refs/tags/v5', w.git(w.pub, 'rev-parse', 'refs/tags/v1'));
  // The words of v1's signature, on another commit.
  const forged = spawnSync('git', ['cat-file', 'tag', 'v1'], { cwd: w.pub, encoding: 'utf8' })
    .stdout.replace(/^object .*/, `object ${w.git(w.pub, 'rev-parse', 'HEAD')}`)
    .replace('tag v1', 'tag v6');
  const id = spawnSync('git', ['hash-object', '-t', 'tag', '-w', '--stdin'], {
    cwd: w.pub,
    input: forged,
    encoding: 'utf8',
  });
  w.git(w.pub, 'update-ref', 'refs/tags/v6', id.stdout.trim());
  const r = w.update();
  assert.equal(w.has(), 'one', r.all);
  for (const v of ['v2', 'v3', 'v4', 'v5', 'v6']) assert.match(r.stderr, new RegExp(`${v} isn't signed`), v);
});

test('an old release isn’t taken for a new one, and changes of one’s own aren’t lost', { skip: !can }, (t) => {
  const w = world(t);
  w.commit('two');
  w.sign('v2', 'ours');
  assert.equal(w.update().status, 0);
  w.git(w.pub, 'tag', '-d', 'v2');
  const old = w.update();
  assert.equal(old.status, 1);
  assert.match(old.stderr, /v1, doesn't follow what's here/);
  assert.equal(w.has(), 'two');
  w.sign('v2', 'ours');
  w.commit('three');
  w.sign('v3', 'ours');
  fs.writeFileSync(w.at('server/what'), 'mine');
  const mine = w.update();
  assert.equal(mine.status, 1);
  assert.match(mine.stderr, /were changed here/);
  assert.equal(w.has(), 'mine');
  fs.writeFileSync(w.at('server/selfhost/release-keys'), '# none\n');
  assert.match(w.update().stderr, /names no key yet/);
});

test('of the client’s downloads, only the files that this version names are taken', { skip: !can }, async (t) => {
  const w = world(t),
    { hash } = await import('node:crypto');
  fs.mkdirSync(w.at('public/auth/client-files'), { recursive: true });
  fs.writeFileSync(
    w.at('public/auth/client-files/BUILT.json'),
    `${JSON.stringify({ sources: hash('sha256', 'x'), words: hash('sha256', 'y'), files: { 'app.dmg': hash('sha256', 'app'), 'app.exe': hash('sha256', 'exe') } }, null, 2)}\n`,
  );
  fs.writeFileSync(w.at('public/auth/client-files/sources.js'), 'ours');
  w.commit('two');
  w.sign('v2', 'ours');
  w.git(w.pub, 'checkout', '-q', '--orphan', 'client-files');
  w.git(w.pub, 'rm', '-rqf', '.');
  for (const [f, x] of Object.entries({
    'app.dmg': 'app',
    'app.exe': 'other',
    'sources.js': 'bad',
    'UPDATE.json': '{}',
    'UPDATE-windows.json': '{}',
  }))
    fs.writeFileSync(path.join(w.pub, f), x);
  w.git(w.pub, 'add', '-A');
  w.git(w.pub, 'commit', '-qm', 'files');
  w.git(w.pub, 'checkout', '-q', 'main');
  const r = w.update(),
    file = (f) => w.at('server/auth/client-files', f);
  assert.equal(r.status, 0, r.all);
  assert.equal(fs.readFileSync(file('app.dmg'), 'utf8'), 'app');
  assert.ok(!fs.existsSync(file('app.exe')));
  assert.equal(fs.readFileSync(file('sources.js'), 'utf8'), 'ours');
  for (const f of ['UPDATE.json', 'UPDATE-windows.json']) assert.equal(fs.readFileSync(file(f), 'utf8'), '{}');
});
