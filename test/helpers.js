import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';

export const fixture = (name) =>
  JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));

export function tempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-test-'));
  const store = openStore(path.join(dir, 'graph.db'));
  return {
    store,
    cleanup: () => {
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const CFG = {
  INVENTO_URL: 'http://invento.local',
  INVENTO_TOKEN: 'inv-token',
  GARDEN_URL: 'http://garden.local',
  GARDEN_TOKEN: 'garden-token',
};

/** A stand-in for fetch that serves each app's export, checks the token, and can be told to fail. */
export function fakeFetch(data = { invento: fixture('invento'), garden: fixture('garden') }) {
  const state = { data, fail: new Set(), calls: [] };
  const f = async (url, opts) => {
    state.calls.push(url);
    const app = url.startsWith(CFG.INVENTO_URL) ? 'invento' : url.startsWith(CFG.GARDEN_URL) ? 'garden' : null;
    const want = app === 'invento' ? CFG.INVENTO_TOKEN : CFG.GARDEN_TOKEN;
    if (!app || !url.endsWith('/export/graph')) return new Response('nope', { status: 404 });
    if (state.fail.has(app)) throw new Error('connect ECONNREFUSED');
    if (opts?.headers?.authorization !== `Bearer ${want}`) return new Response('no', { status: 401 });
    return Response.json(state.data[app]);
  };
  f.state = state;
  return f;
}
