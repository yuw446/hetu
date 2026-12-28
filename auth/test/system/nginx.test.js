// The limits nginx keeps in front of the desk, and the script that brings new ones into the live site.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { deskScripts } from '../source.js';

const REPO = path.join(import.meta.dirname, '../../..'),
  CONF = fs.readFileSync(path.join(REPO, 'deploy/nginx-hetu.conf'), 'utf8');

test('several devices can open Hetu at once after a release', () => {
  const files = deskScripts.length + 3;
  const burst = Number(CONF.match(/limit_req zone=hetuparts burst=(\d+) nodelay;/)[1]);
  assert.ok(burst >= files * 3, `${files} files a device, and a burst of ${burst}: raise it in deploy/nginx-hetu.conf`);
});

test('every MCP address the graph answers at is sent to the graph', () => {
  const at = [...fs.readFileSync(path.join(REPO, 'src/server.js'), 'utf8').matchAll(/p === '(\/mcp[^']*)'/g)].map(
    (m) => m[1],
  );
  assert.ok(at.includes('/mcp/answers'));
  for (const p of at)
    assert.match(
      CONF.split(`location = ${p} {`)[1]?.split('}')[0] ?? '',
      /proxy_pass http:\/\/127\.0\.0\.1:8792;/,
      `${p} would reach the sign-in: add it to deploy/nginx-hetu.conf`,
    );
});

test('what an open desk tells an agent isn’t held to the size of a small press', () => {
  const door = fs.readFileSync(path.join(REPO, 'auth/src/routes/api/agents.js'), 'utf8');
  for (const [p, room] of [
    ['tryouts', '3m'],
    ['cord-values', '512k'],
    ['view', '128k'],
  ]) {
    assert.ok(door.includes(`/desk/api/${p}`), `${p} isn’t a door any more`);
    assert.match(CONF.split(`location = /desk/api/${p} {`)[1]?.split('}')[0] ?? '', new RegExp(`body_size ${room};`));
  }
});

test('nginx-add.sh adds what the live site lacks, keeps the rest, and goes back if nginx refuses', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nginx-')),
    at = (f) => path.join(dir, f),
    site = at('site');
  const program = (name, text) => fs.writeFileSync(at(name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  program('id', 'echo 0');
  program('dpkg-query', 'exit 1');
  program('systemctl', `[ ! -f ${at('stuck')} ] && echo "$@" >> ${at('told')}`);
  program('nginx', `[ ! -f ${at('refuse')} ]`);
  fs.mkdirSync(at('kept'));
  const run = () =>
    spawnSync('sh', [path.join(REPO, 'deploy/nginx-add.sh')], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REPO, SITE: site, KEEP: at('kept') },
    });
  try {
    // As an older release and certbot left it: no limit for the desk's files, one address changed by hand.
    const old =
      CONF.replace(/^limit_req_zone .*zone=hetuparts:.*\n/m, '')
        .replace(/^ {4}location \^~ \/desk\/v\/ \{\n[^]*?^ {4}\}\n/m, '')
        .replace(/^ {4}error_page .*\n/m, '')
        .replace(/^ {4}location = \/hetu-updating\.json \{\n[^]*?^ {4}\}\n/m, '')
        .replace('    listen 80;', '    listen 443 ssl; # managed by Certbot')
        .replace('zone=hetuauth burst=60', 'zone=hetuauth burst=70') +
      'server {\n    listen 80;\n    return 404; # managed by Certbot\n}\n';
    assert.ok(!old.includes('hetuparts'));
    fs.writeFileSync(site, old);

    fs.writeFileSync(at('refuse'), '');
    assert.equal(run().status, 1);
    assert.equal(fs.readFileSync(site, 'utf8'), old);
    assert.ok(!fs.existsSync(at('told')));

    fs.rmSync(at('refuse'));
    fs.writeFileSync(at('stuck'), '');
    const stuck = run();
    assert.equal(stuck.status, 1);
    assert.match(stuck.stderr, /didn't reload/);
    assert.equal(fs.readFileSync(site, 'utf8'), old);
    fs.rmSync(at('stuck'));
    const ran = run(),
      now = fs.readFileSync(site, 'utf8');
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(
      ran.stdout,
      /added limit hetuparts\n[^]*added location \^~ \/desk\/v\/\n[^]*differently: location \/\n[^]*done/,
    );
    assert.equal(now.match(/zone=hetuparts:/g).length, 1);
    assert.ok(now.includes(CONF.match(/^ {4}location \^~ \/desk\/v\/ \{\n[^]*?^ {4}\}\n/m)[0]));
    assert.match(now, /^ {4}error_page 502 = \/hetu-updating;$/m);
    assert.match(now, /^ {4}location = \/hetu-updating\.json \{$/m);
    for (const line of old.split('\n')) assert.ok(now.includes(line));
    assert.equal(fs.readFileSync(at('told'), 'utf8'), 'reload nginx\n');

    assert.equal(fs.readFileSync(ran.stdout.match(/as it was: (.*)\n/)[1], 'utf8'), old);
    assert.match(run().stdout, /nothing to add/);
    assert.equal(fs.readFileSync(site, 'utf8'), now);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('nginx-add.sh raises an old limit on the desk’s files, and changes nothing else', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nginx-')),
    at = (f) => path.join(dir, f),
    run = () =>
      spawnSync('sh', [path.join(REPO, 'deploy/nginx-add.sh')], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, REPO, SITE: at('site'), KEEP: at('kept') },
      });
  for (const [name, text] of Object.entries({ id: 'echo 0', nginx: '', systemctl: '' }))
    fs.writeFileSync(at(name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  fs.mkdirSync(at('kept'));
  try {
    const block = CONF.match(/^ {4}location \^~ \/desk\/v\/ \{\n[^]*?^ {4}\}\n/m)[0],
      older = `    location ^~ /desk/v/ {\n        # once {\n        if ($request_uri ~ "x") { return 404; }\n        limit_req zone=hetuparts burst=600 nodelay;\n    }\n`;
    const live = CONF.replace(block, older).replace('zone=hetuauth burst=60', 'zone=hetuauth burst=70');
    fs.writeFileSync(at('site'), live);
    const ran = run(),
      now = fs.readFileSync(at('site'), 'utf8');
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(ran.stdout, /brought up to date location \^~ \/desk\/v\/\n[^]*differently: location \/\n/);
    assert.equal(now.split('location ^~ /desk/v/ {').length, 2, 'it’s there once');
    assert.ok(now.includes(block) && !now.includes('burst=600'));
    assert.equal(now.replace(block, ''), live.replace(older, ''), 'the rest is as it was');
    assert.match(run().stdout, /nothing to add/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('nginx-add.sh turns HTTP/2 on only with an nginx that has its repairs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nginx-')),
    at = (f) => path.join(dir, f),
    program = (name, text) => fs.writeFileSync(at(name), `#!/bin/sh\n${text}\n`, { mode: 0o755 }),
    site = CONF.replace('    listen 80;', '    listen 443 ssl; # managed by Certbot');
  assert.doesNotMatch(CONF, /^\s*http2 on;/m, 'an older nginx would refuse the whole file');
  program('id', 'echo 0');
  program('systemctl', '');
  // Compares as dpkg does, for versions that differ only in the last number.
  program('dpkg', '[ "$1" = --compare-versions ] && [ "$3" = ge ] && [ "${2##*.}" -ge "${4##*.}" ]');
  fs.mkdirSync(at('kept'));
  fs.writeFileSync(at('pid'), '7\n');
  fs.mkdirSync(at('proc/7'), { recursive: true });
  /** installed: Ubuntu's or nginx's own package, '' without dpkg; number: what nginx -v says; exe: the program that runs. */
  const run = ({ installed = '', number = '1.28.3', exe = '/usr/sbin/nginx', was = site }) => {
    program('dpkg-query', installed ? `printf %s '${installed}'` : 'exit 1');
    program('nginx', `[ "$1" != -v ] || echo 'nginx version: nginx/${number} (Ubuntu)' >&2`);
    fs.rmSync(at('proc/7/exe'), { force: true });
    if (exe) fs.symlinkSync(exe, at('proc/7/exe'));
    fs.writeFileSync(at('site'), was);
    const { status, stdout, stderr } = spawnSync('sh', [path.join(REPO, 'deploy/nginx-add.sh')], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        REPO,
        SITE: at('site'),
        KEEP: at('kept'),
        PID: at('pid'),
        PROC: at('proc'),
      },
    });
    assert.equal(status, 0, stderr);
    return { said: stdout, now: fs.readFileSync(at('site'), 'utf8') };
  };
  const ubuntu = '1.28.3-2ubuntu1.';
  try {
    for (const good of [
      { installed: `${ubuntu}13` },
      { installed: `${ubuntu}16` },
      { number: '1.30.7' },
      { number: '1.31.9' },
      { number: '1.32.0' },
      { installed: '1.30.7-1~resolute', number: '1.30.7' },
    ]) {
      const { said, now } = run(good);
      assert.match(said, /added http2\n/, JSON.stringify(good));
      assert.equal(now, site.replace('    listen 443 ssl;', '    http2 on;\n    listen 443 ssl;'));
      assert.match(run({ ...good, was: now }).said, /^nginx: nothing to add\n$/, 'once is enough');
    }
    for (const [bad, why] of [
      [{ installed: `${ubuntu}12` }, /2ubuntu1\.12 has faults/],
      [{ number: '1.28.3' }, /1\.28\.3 may have faults/],
      [{ number: '1.24.0', installed: '1.24.0-2ubuntu7.23' }, /1\.24\.0 may/],
      [{ number: '1.29.9', installed: '1.29.9-1~resolute' }, /1\.29\.9 may/], // a higher number than Ubuntu's, without the repair
      [{ number: '1.30.6' }, /1\.30\.6 may/],
      [{ number: '1.31.8' }, /1\.31\.8 may/],
      [{ number: 'odd' }, /unknown version/],
      [{ installed: `${ubuntu}16`, exe: '/usr/sbin/nginx (deleted)' }, /restart/],
      [{ installed: `${ubuntu}16`, exe: '' }, /wasn't found/],
    ]) {
      const { said, now } = run(bad);
      assert.match(said, /HTTP\/2 stays off: /, JSON.stringify(bad));
      assert.match(said, why);
      assert.equal(now, site);
      const on = run({ ...bad, was: site.replace('    listen 443 ssl;', '    http2 on;\n    listen 443 ssl;') });
      assert.match(on.said, /HTTP\/2 IS ON AND SHOULD BE OFF/);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("only the address of one of the desk's files gets their limit", () => {
  const of = new RegExp(CONF.match(/\$request_uri !~ "(\^\/desk\/v\/[^"]+)"/)[1]);
  for (const f of [...deskScripts, 'desk.css', 'open.css']) assert.match(`/desk/v/76595be4d405/${f}`, of);
  assert.match('/desk/v/76595be4d405/guide/card.css', of);
  assert.match('/desk/v/76595be4d405/custom/made.js?again=2', of); // parts.js, on the board without a sign-in
  for (const bad of [
    '/desk/api/made/x/..%2f..%2f..%2fv/y',
    '/desk/v/76595be4d405/..%2f..%2fapi/state',
    '/desk/v/76595be4d405/a.js?x=1',
    '/desk/api/state',
  ])
    assert.doesNotMatch(bad, of);
});

test('while Hetu updates, an AI gets JSON that says what to do', () => {
  const said = JSON.parse(CONF.match(/return 503 '(\{"error".*\})';/)[1]);
  assert.equal(said.error, 'temporarily_unavailable');
  assert.match(said.error_description, /updating.*Wait 5 seconds.*look first whether that was done.*sign in again/);
  const [, ai] = CONF.match(/\$request_uri ~ "(\^[^"]*mcp[^"]*)"/);
  for (const p of ['/mcp', '/mcp/answers', '/boards/mcp', '/oauth/token']) assert.match(p, new RegExp(ai));
  for (const p of ['/', '/desk/', '/account']) assert.doesNotMatch(p, new RegExp(ai));
});
