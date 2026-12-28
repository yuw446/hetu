// Hetu with a pretend app beside it, for the tests of connected apps.
import assert from 'node:assert/strict';
import { makeUses } from '../../src/agents/uses.js';
import { GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';
import { pretendApp } from './pretend-app.js';

export const FRAN = 'fran@example.com',
  DAY = 24 * 3600_000;
const ADMIN = 'a'.repeat(40);

export async function world(t, { app = {}, limits, ...more } = {}) {
  const a = await pretendApp(t, app),
    log = [],
    clock = { by: 0 };
  let n = 0;
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: FRAN },
    adminToken: ADMIN,
    trail: {
      act: (x, kind) => (log.push({ ...x, kind }), `${++n}`.padStart(16, '0')),
      tell: (x, kind) => void log.push({ ...x, kind }),
      look: (x) => void log.push(x),
      refused() {},
      around: async (x, go, how) => (log.push({ ...x, kind: how?.kind }), go()),
    },
    apps: { dial: a.dial, limits: { tools: { answer: 400 }, ...limits }, now: () => Date.now() + clock.by },
    uses: makeUses,
    records: true,
    ...more,
  });
  await w.call('/login?rd=/');
  for (let i = 0; i < 2; i++) w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const [one, two] = w.auth.connections(FRAN).map((c) => c.conn);
  const headers = { origin: w.base };
  Object.assign(w, { a, log, clock, one, two });
  /** The desk's own request. A step that wants a fresh check gets it. */
  w.desk_ = async (method, p, body) => {
    const go = () =>
      w.call(`/desk/api/linked${p}`, { method, headers, ...(method === 'GET' ? {} : { body: body ?? {} }) });
    let r = await go();
    if (r.status === 428) {
      const { check } = await r.json();
      w.checks = [...(w.checks ?? []), check.step];
      await w.call(`/login?check=${check.step}&of=${check.of ?? ''}&rd=/`);
      r = await go();
    }
    return { status: r.status, ...(await r.json()) };
  };
  w.tool = async (tool, args, conn = one) => {
    const r = await fetch(`${w.base}/admin/desk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn } }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  w.signIn = async (body = { url: a.url, name: 'Pantry' }) => {
    const r = await w.desk_('POST', '/begin', body);
    assert.equal(r.status, 200, r.error);
    const back = a.agree(r.go);
    return { r, back, came: await w.call(back.pathname + back.search) };
  };
  w.apps = async () => (await w.desk_('GET', '')).apps;
  w.set = async (name, b = { on: true }) => {
    const x = (await w.apps())[0],
      stamp = x.tools.find((k) => k.name === name)?.stamp;
    return w.desk_('PUT', `/${x.id}/tools/${name}`, { stamp, ...b });
  };
  w.let = async (conn = one, on = true) => w.desk_('PUT', `/${(await w.apps())[0].id}/agents/${conn}`, { on });
  /** Signed in, with this tool on and the first agent let in. Answers the tool's id. */
  w.ready = async (name = 'look_up', body) => {
    const { came } = await w.signIn(body);
    assert.equal(came.headers.get('location'), '/?apps', /<h1>.*<\/p>/.exec(await came.text())?.[0]);
    const s = await w.set(name);
    assert.equal(s.status, 200, s.error);
    assert.equal((await w.let()).status, 200);
    return `${(await w.apps())[0].id}/${name}`;
  };
  w.asks = () => w.live.state(FRAN).apps;
  w.answer = (yes, id = w.asks()[0]?.id, more = {}) => w.desk_('POST', '/answer', { id, yes, ...more });
  return w;
}
