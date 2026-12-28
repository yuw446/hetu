#!/usr/bin/env node
// The Hetu client. It lets your Hetu boards use what is on this computer, and only what you switch on here. See README.md.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, save, settingsFile, plain } from './settings.js';
import { pairWith, hetuAddress, stay } from './hetu.js';
import { ENGINES } from './engines/index.js';
import { modelsAt, places, idFor } from './engines/model.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
/** What to write in front of a command, wherever this folder is. */
const ME = `node "${path.dirname(fileURLToPath(import.meta.url))}"`;
const HELP = `Hetu client ${VERSION}

  pair <code>         join your Hetu, with the code from its Settings
  models              the AI models on this computer, and which ones are shared
  share <model>       let your boards use a model. With no name: the only one there is
  unshare <model>     stop that
  place <address>     also look for models at this address, such as http://127.0.0.1:8080
  start               connect and answer, until you press Ctrl+C
  forget              leave Hetu, and forget everything this client remembers

Write ${ME} in front of each.`;
const print = (text = '') => process.stdout.write(`${plain(text)}\n`);
const fail = (text) => {
  throw Object.assign(new Error(text), { said: true });
};
const stamp = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

async function found(settings) {
  const at = await Promise.all(places(settings).map(async (p) => ({ ...p, models: await modelsAt(p) })));
  return { up: at.filter((p) => p.models), all: at.flatMap((p) => p.models || []) };
}
async function showModels(settings) {
  const { up, all } = await found(settings),
    shared = (m) => settings.shared.some((s) => s.place === m.place && s.model === m.model);
  if (!up.length)
    return print(
      'No program for AI models is running here. Open Ollama or LM Studio (with its local server on), then try again.',
    );
  for (const p of up) {
    print(`${p.name} (${p.url})`);
    if (!p.models.length)
      print(
        p.name === 'Ollama'
          ? '  no models yet. To get one, for a computer with 16 GB of memory or more:\n    ollama pull gemma4:e4b\n  With less:\n    ollama pull gemma4:e2b'
          : '  no models yet',
      );
    for (const m of p.models)
      print(
        `  ${shared(m) ? '[shared]' : '[      ]'} ${m.model}${m.sees ? ', takes pictures' : ''}${m.away ? ', runs on that service’s servers and not on this computer' : ''}`,
      );
  }
  if (all.length && !all.some(shared))
    print(
      `\nNothing is shared yet. To share one, and then start:\n  ${ME} share${all.length > 1 ? ` ${(all.find((m) => !m.away) || all[0]).model}` : ''}\n  ${ME} start`,
    );
}

const commands = {
  async pair(args) {
    const at = args.indexOf('--at'),
      hetu = hetuAddress(at >= 0 ? args.splice(at, 2)[1] || '' : 'https://hetu.home.test'),
      [code] = args;
    if (!code) fail('Give the code too. Hetu’s Settings shows one when you press Add a computer.');
    const old = load();
    if (old.token)
      fail(
        `This computer is already paired with ${new URL(old.hetu).host} as ${old.name}. To pair it again, run "forget" first.`,
      );
    const r = await pairWith(hetu, {
      contract: 1,
      code,
      name: os.hostname().replace(/\.(local|lan|home)$/i, ''),
      system: `${{ darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[process.platform] || process.platform} (${process.arch})`,
      version: VERSION,
      abilities: Object.keys(ENGINES),
    });
    save({ ...old, hetu, id: r.id, name: r.name, token: r.token });
    print(`Paired with ${new URL(hetu).host} as ${r.name}.\n`);
    await showModels(load());
  },
  async models() {
    await showModels(load());
  },
  async share(args) {
    const s = load(),
      { up, all } = await found(s);
    if (!args.length) {
      // No name: no need for one when there's a single model that stays on this computer.
      const here = all.filter((m) => !m.away);
      if (!up.length || !all.length) {
        await showModels(s);
        fail('There’s no model to share yet.');
      }
      if (all.length > 1 || !here.length)
        fail(`Say which one:\n${all.map((m) => `  ${ME} share ${m.model}`).join('\n')}`);
      args = [here[0].model];
    }
    for (const name of args) {
      const hits = all.filter((m) => m.model === name || m.model === `${name}:latest`);
      if (!hits.length) fail(`There’s no model called ${name} here. "models" lists them.`);
      for (const m of hits)
        if (!s.shared.some((x) => x.place === m.place && x.model === m.model))
          s.shared.push({
            id: idFor(
              m.model,
              s.shared.map((x) => x.id),
            ),
            place: m.place,
            model: m.model,
            sees: m.sees,
          });
      print(
        `${hits[0].model} is shared with your Hetu.${hits.some((m) => m.away) ? ' It runs on that service’s servers, so what you send it leaves this computer.' : ''}`,
      );
    }
    save(s);
  },
  async unshare(args) {
    if (!args.length) fail('Say which model.');
    const s = load();
    for (const name of args) {
      const kept = s.shared.filter((x) => x.model !== name && x.model !== `${name}:latest`);
      if (kept.length === s.shared.length) fail(`${name} isn’t shared.`);
      s.shared = kept;
      print(`${name} isn’t shared any more.`);
    }
    save(s);
  },
  async place([text]) {
    let u;
    try {
      u = new URL(text);
    } catch {
      u = null;
    }
    if (!u || !/^https?:$/.test(u.protocol) || u.username) fail('Give an address, such as http://127.0.0.1:8080');
    const url = u.origin,
      s = load();
    if (!(await modelsAt({ url }))) fail(`Nothing there lists its models at ${url}/v1/models. Is it running?`);
    if (!places(s).some((p) => p.url === url)) {
      s.places.push(url);
      save(s);
    }
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname))
      print('That’s another computer, so what you send its models leaves this one.');
    await showModels(s);
  },
  async start() {
    const s = load();
    if (!s.token) fail('Pair this computer first. Hetu’s Settings shows the command when you press Add a computer.');
    if (!s.shared.length)
      print(
        `Nothing is shared yet, so your boards can’t use anything here. This lists what you could share:\n  ${ME} models`,
      );
    const stop = new AbortController();
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => stop.abort());
    const why = await stay({
      settings: load,
      version: VERSION,
      signal: stop.signal,
      log: (text) => print(`${stamp()}  ${text}`),
    });
    if (why === 'removed')
      fail('This computer was removed in Hetu’s Settings, so the client stopped. To use it again: forget, then pair.');
    if (why === 'replaced') print('The client was started again elsewhere on this computer, so this one stopped.');
  },
  async forget() {
    const s = load();
    fs.rmSync(settingsFile(), { force: true });
    print(
      s.token
        ? `Forgotten. Also remove ${s.name} in Hetu’s Settings, so its old pass stops working.`
        : 'There was nothing to forget.',
    );
  },
  async help() {
    print(HELP);
  },
};
const [name = load().token ? 'start' : 'help', ...args] = process.argv.slice(2),
  command = { '-h': 'help', '--help': 'help' }[name] || name;
try {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    fail('NODE_TLS_REJECT_UNAUTHORIZED=0 is set, which would let anyone pose as Hetu. Unset it first.');
  if (!Object.hasOwn(commands, command)) fail(`There’s no command called ${command}.\n\n${HELP}`);
  await commands[command](args);
} catch (e) {
  process.stderr.write(`${plain(e.cause?.code ? `Hetu can’t be reached (${e.cause.code}).` : e.message)}\n`);
  process.exitCode = 1;
}
