// For the tests of routines (src/agents/routines.js): a desk with a few boards and groups, a clock that's set by hand, and a pretend Hetu client.
import assert from 'node:assert/strict';
import { migrate } from '../../desk/boards/layout.js';
import { makeClients } from '../../src/system/clients.js';
import { makeRoutines } from '../../src/agents/routines.js';
import { bootAuth } from '../helpers.js';

export const E = 'fran@example.com',
  TZ = 'America/New_York',
  T0 = Date.parse('2026-12-28T13:00:00Z'); // a Monday, 8 AM there
export const until = async (f, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 5));
  }
};
export const ROUTINE = { words: 'Put new boards in the group that fits.', often: 'day', time: '08:30', tz: TZ };

export async function boot(t, { alone = true } = {}) {
  const box = { t: T0, halted: 0, seen: new Set(), may: true, rule: {}, forgot: [] },
    log = [];
  const clients = Object.fromEntries(
    [
      'code',
      'pair',
      'from',
      'open',
      'offer',
      'say',
      'list',
      'computers',
      'remove',
      'run',
      'agents',
      'agentFor',
      'hears',
    ]
      .concat(['forget', 'onMet', 'onBack', 'has'])
      .map((k) => [k, (...a) => box.c[k](...a)]),
  );
  const trail = {
    act: (x) => (box.full ? assert.fail('unwritten') : log.push(x), 'x'),
    tell: (x) => void log.push(x),
  };
  const site = await bootAuth(t, {
    clients,
    adminToken: 'a'.repeat(40),
    env: { SIGNIN_EMAILS: 'fran@example.com,friend@example.com', OWNER_EMAILS: E, APP_HETU_EMAILS: E },
    agented({ db, desk, made }) {
      box.c = makeClients({ db, allowed: (e) => e === E, grace: 40 });
      box.make = () =>
        makeRoutines({
          ...{ db, desk, made, trail, clients: box.c },
          forgets: (computer, chat) => box.forgot.push(chat),
          halted: () => box.halted,
          may: (e) => e === E && box.may,
          mayOn: (e, board) => box.rule[board] || 'as',
          seenBy: () => box.seen,
          now: () => box.t,
        });
      return {
        standing: { routines: (box.r = box.make()) },
        agent: { from: () => null, goesOn: () => false, standing: () => null, rev: () => undefined },
      };
    },
  });
  await site.call('/login?rd=/');
  const { desk } = site;
  const board = (id, name, panes = [], more = {}) => {
    const r = desk.put(E, id, { name, position: 0, layout: { ...migrate({ panes, deck: [], cables: [] }), ...more } });
    assert.equal(r.status, 200, r.error);
  };
  const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
  for (const b of desk.list(E)) desk.remove(E, b.id);
  board('epic', 'Dream Epic');
  board('film', 'Board 52', [pane('n1', 'slider', { name: 'Speed of the wind' })]);
  board('try', 'Try things', [], { icon: 'star', colour: 'red' });
  board('loose', 'Board 9');
  for (const b of desk.list(E)) if (!['epic', 'film', 'try', 'loose'].includes(b.id)) desk.remove(E, b.id);
  desk.setTabs(E, {
    top: true,
    groups: [
      { id: 'g-epic', name: 'Epic', boards: ['epic'], colour: 'blue' },
      { id: 'g-side', name: 'Side', boards: ['try'] },
    ],
  });
  const p = box.c.pair({ code: box.c.code(E).code, name: 'Fran’s Mac', abilities: ['model', 'agent'] }),
    H = { authorization: `Bearer ${p.token}`, 'content-type': 'application/json' },
    jobs = [],
    heard = [];
  async function join() {
    const stop = new AbortController(),
      res = await fetch(`${site.base}/desk/client/jobs?run=r1`, { headers: H, signal: stop.signal });
    t.after(() => stop.abort());
    (async () => {
      let text = '';
      try {
        for await (const c of res.body) {
          text += Buffer.from(c);
          for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2)) {
            const m = /^data: (.*)$/m.exec(text.slice(0, i));
            if (!m) continue;
            const d = JSON.parse(m[1]);
            heard.push(d);
            if (d.type === 'job') jobs.push(d);
          }
        }
      } catch {}
    })();
    return () => stop.abort();
  }
  const post = async (path, body, headers = H) => {
    const x = await fetch(site.base + path, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: x.status, body: await x.json().catch(() => null) };
  };
  const offers = (more = {}) =>
    post('/desk/client/offer', {
      offers: [
        {
          engine: 'agent',
          id: 'claude-sonnet',
          name: 'Claude Sonnet',
          on: true,
          away: true,
          plan: true,
          alone,
          ...more,
        },
      ],
    });
  const say = (job, ...says) =>
    post('/desk/client/say', { says: says.map((s) => ({ job: job.job, n: (job.n = (job.n ?? -1) + 1), ...s })) });
  const use = async (job, name, args = {}, pass = job.request.pass) => {
    const x = await post(
      `/desk/client/live/agent/${job.job}`,
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      { authorization: `Bearer ${pass}`, 'content-type': 'application/json' },
    );
    const c = x.body?.result?.content?.[0]?.text;
    return c ? { ...JSON.parse(c), wrong: !!x.body.result.isError } : x;
  };
  const api = async (body, path = '/desk/api/routines') => {
    const r = await site.call(path, { method: body ? 'POST' : 'GET', body, headers: { origin: site.base } });
    return { status: r.status, ...(await r.json()) };
  };
  const leave = await join();
  await until(() => box.c.computers(E)[0]?.on);
  await offers();
  const act = (a) => {
    const r = box.r.act(E, a);
    assert.equal(r.status, 200, r.error);
    return r;
  };
  /** A routine that's on. */
  const begun = (more = {}) => {
    const { id } = act({ do: 'save', ...ROUTINE, ...more });
    act({ do: 'on', id });
    return id;
  };
  const one = (id) => box.r.state(E).routines.find((r) => r.id === id);
  /** Let it come to the time it's due, and give the job. */
  async function due(id) {
    const n = jobs.length;
    box.t = one(id).next + 1000;
    box.r.tick();
    const job = await until(() => jobs[n]);
    await say(job, { took: true });
    return job;
  }
  /** A run that suggested these, and ended. */
  async function ran(id, changes) {
    const job = await due(id);
    if (changes) {
      const r = await use(job, 'card_suggest', { changes });
      assert.ok(!r.wrong, r.error);
    }
    await say(job, { done: true, text: 'Done.' });
    await until(() => !one(id)?.on);
    return one(id).runs[0];
  }
  const nameOf = (id) => desk.list(E).find((b) => b.id === id)?.name,
    groups = () => Object.fromEntries((desk.settings(E).tabs?.groups || []).map((g) => [g.name, g.boards]));
  return {
    site,
    desk,
    box,
    log,
    jobs,
    heard,
    join,
    leave,
    offers,
    say,
    use,
    api,
    act,
    begun,
    one,
    due,
    ran,
    board,
    pane,
    nameOf,
    groups,
    computer: p.id,
    post,
  };
}
