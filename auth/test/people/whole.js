// All of Hetu as it starts on the server, for the tests of Personal and Work.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp, setup } from '../../src/server.js';

export const FRAN = 'fran@example.com',
  FRIEND = 'friend@example.com',
  WORD = 'heron',
  ADMIN = 'a'.repeat(40);

/** All of Hetu, as it starts on the server, with nothing outside it: { base, db, call, desk, space }. */
export async function whole(t, { on = '1', dev = FRAN, pieces = '', more = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-profiles-')),
    parts = setup({
      DATA_DIR: dir,
      OWNER_EMAILS: FRAN,
      SIGNIN_EMAILS: '*',
      DEV_LOGIN_EMAIL: dev,
      APP_HETU_EMAILS: FRAN,
      APP_INVENTO_EMAILS: '*',
      APP_INVENTO_HOSTS: 'invento.example.com',
      ADMIN_TOKEN: ADMIN,
      WORK_PROFILE: on,
      OWN_BOARDS: '1',
      SITES_HOST: 'sites.example.com',
      ...(pieces ? { PIECES_URL: pieces, PIECES_DESK_TOKEN: 'p'.repeat(40) } : {}),
      ...more,
    });
  assert.equal(parts.problem, undefined);
  const app = createApp(parts.auth, parts),
    db = new DatabaseSync(path.join(dir, 'auth.db'));
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.address().port}`;
  t.after(() => {
    app.closeAllConnections();
    app.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  /** A browser of its own: call(path, { method, body }) and what it keeps. It says whose boards it has, as the desk's page does. */
  const browser = () => {
    const jar = new Map();
    let whose = '';
    return async (p, { method = 'GET', body, raw, form, headers = {} } = {}) => {
      const r = await fetch(base + p, {
        method,
        redirect: 'manual',
        headers: {
          cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
          // This is who the service sees everywhere, so it needn't be known: the page's own address.
          origin: parts.auth.baseOrigin,
          ...(body ? { 'content-type': 'application/json' } : {}),
          ...(whose && !(p === '/desk/api/state' && method === 'GET') ? { 'x-hetu-whose': whose } : {}),
          ...headers,
        },
        body: raw ?? (form ? new URLSearchParams(form) : body && JSON.stringify(body)),
        signal: AbortSignal.timeout(5000),
      });
      for (const c of r.headers.getSetCookie()) {
        const [k, v] = c.split(';')[0].split('=');
        jar.set(k, v);
      }
      if (p === '/desk/api/state' && r.ok) ({ whose } = await r.clone().json());
      return r;
    };
  };
  const call = browser();
  await call('/login?rd=/');
  return { base, dir, db, call, browser, desk: parts.desk, auth: parts.auth };
}
export const open = async (call, which) => {
  const r = await call('/desk/api/profile', { method: 'PUT', body: { open: which } });
  assert.equal(r.status, 200, await r.clone().text());
  await stateOf(call); // the page loads again
};
export const stateOf = async (call) => (await call('/desk/api/state')).json();
export const layout = { panes: [], cables: [] };
