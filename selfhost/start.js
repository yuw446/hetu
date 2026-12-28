// Runs a whole Hetu in one container: the pieces, the sign-in with its desk, the graph, and nginx in front of them on port 8080.
// If one of them stops, all of it stops, and Docker starts it again.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { makeDoor } from './door.js';
import { problemWith, newSecrets, envFor, nginxFrom, homeOf, CODE_FILE } from './settings.js';
import { copyWithTexts } from './texts.js';

const HERE = import.meta.dirname,
  DATA = process.env.DATA_DIR || '/data',
  RUN = '/tmp/nginx',
  APP = '/tmp/hetu';
const problem = problemWith(process.env);
if (problem) {
  console.error(`${problem}. Fix it in .env, then start again.`);
  process.exit(1);
}

const kept = path.join(DATA, 'secrets.json');
try {
  for (const d of ['pieces', 'auth', 'graph']) fs.mkdirSync(path.join(DATA, d), { recursive: true });
  if (!fs.existsSync(kept)) {
    fs.writeFileSync(`${kept}.new`, JSON.stringify(newSecrets()), { mode: 0o600 });
    fs.renameSync(`${kept}.new`, kept);
  }
} catch (e) {
  console.error(`Hetu can’t write to its data folder, ${DATA}: ${e.message}`);
  process.exit(1);
}
const envs = envFor(process.env, JSON.parse(fs.readFileSync(kept, 'utf8')), DATA);

const home = homeOf(process.env);

fs.mkdirSync(RUN, { recursive: true });
const read = (f) => fs.readFileSync(path.join(HERE, 'nginx', f), 'utf8');
const site = nginxFrom(
  read('nginx-hetu.conf'),
  read('nginx-hetu-proxy.snippet.conf'),
  process.env.HETU_DOMAIN.trim().toLowerCase(),
  home,
);
fs.writeFileSync(`${RUN}/proxy.conf`, site.proxy);
fs.writeFileSync(`${RUN}/nginx.conf`, site.main);

copyWithTexts(
  HERE,
  APP,
  ['pieces', 'auth', 'graph'],
  process.env.HETU_OWNER_NAME.trim(),
  envs.auth.APP_HETU_HOSTS,
  !!home,
);

const running = new Map(); // a program's name, and the program
let stopping = false;
/**
 * Ends all of it. At an update (code 0) nobody is cut off: nginx takes nothing new and finishes what it has, the services end their work under way
 * (stopping.js), and the pieces go last, since the other two still write there. compose.yaml's stop_grace_period is longer than all of this.
 * When one of them broke, the others get only a few seconds, so that Hetu is back soon.
 */
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  running.get('nginx')?.kill('SIGQUIT');
  for (const n of ['auth', 'graph']) running.get(n)?.kill('SIGTERM');
  if (!running.has('auth') && !running.has('graph')) running.get('pieces')?.kill('SIGTERM');
  setTimeout(
    () => {
      for (const p of running.values()) p.kill('SIGKILL');
    },
    code ? 8000 : 65_000,
  ).unref();
}
function ended(name) {
  running.delete(name);
  if (stopping && !running.has('auth') && !running.has('graph')) for (const p of running.values()) p.kill('SIGTERM');
}
function start(name, cmd, args, opts) {
  const p = spawn(cmd, args, { stdio: 'inherit', ...opts });
  running.set(name, p);
  p.on('error', (e) => {
    console.error(`${name}: ${e.message}`);
    ended(name);
    stop(1);
  });
  p.on('exit', (code, signal) => {
    ended(name);
    if (!stopping) console.error(`${name} stopped (${signal || code}), so Hetu stops too.`);
    stop(1);
  });
}
process.on('SIGTERM', () => stop(0));
process.on('SIGINT', () => stop(0));

const answers = async (port) => {
  for (let i = 0; i < 120 && !stopping; i++) {
    if (
      await fetch(`http://127.0.0.1:${port}/healthz`).then(
        (r) => r.ok,
        () => false,
      )
    )
      return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};
// At home (home.sh) this answers the sign-in instead of Google.
if (home)
  makeDoor({
    base: home,
    owner: envs.auth.OWNER_EMAILS,
    id: envs.auth.GOOGLE_CLIENT_ID,
    secret: envs.auth.GOOGLE_CLIENT_SECRET,
    file: CODE_FILE,
  }).listen(8793, '127.0.0.1');

const HEAP = { pieces: 96, auth: 256, graph: 192 }; // MB. Together with what each needs besides, less than compose.yaml's mem_limit
// In this order, since the graph reads the other two when it starts.
for (const [name, port] of [
  ['pieces', 8797],
  ['auth', 8794],
  ['graph', 8792],
]) {
  start(
    name,
    process.execPath,
    [`--max-old-space-size=${HEAP[name]}`, '--disable-warning=ExperimentalWarning', 'src/server.js'],
    { cwd: path.join(APP, name), env: envs[name] },
  );
  if (!(await answers(port))) {
    if (!stopping) console.error(`${name} didn’t answer in 30 seconds.`);
    stop(1);
    break;
  }
}
if (!stopping) {
  start('nginx', 'nginx', ['-c', `${RUN}/nginx.conf`, '-g', 'daemon off;'], { env: { PATH: process.env.PATH } }); // it needs none of the settings, and one is Google's secret
  console.log(`Hetu is ready: ${envs.auth.BASE_URL}`);
}
