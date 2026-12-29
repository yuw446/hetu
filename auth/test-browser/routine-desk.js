// For the tests of routines in a browser (routines.test.js, routine-card.test.js): a desk with boards to tidy and a pretend computer, and a list for it to suggest.
import { makeClients } from '../src/system/clients.js';
import { openDesk, ME } from './open.js';
import { until } from './use.js';

export const shot = async (page, name) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(350); // what comes in has come
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
export const EMPTY = { camera: { x: 60, y: 110, scale: 1 }, panes: [], cables: [] };
const BOARDS = [
  ['epic', 'Dream Epic', { ...EMPTY, icon: 'star' }],
  ['b52', 'Board 52', EMPTY],
  ['b57', 'Board 57', EMPTY],
  ['red', 'Red, part by part', { ...EMPTY, icon: 'image', colour: 'red' }],
  ['lamps', 'Lamps', EMPTY],
  ['tests', 'Tests for cards', EMPTY],
];

/** A desk with a computer that's paired and there. next(): the job it's given; say and use: what Claude Code there says and calls. */
export async function withComputer(t, more = {}, boards = []) {
  let token;
  const d = await openDesk(t, [...boards, ...BOARDS], {
    ai: true,
    passkey: true,
    ...more,
    seed(db, desk) {
      const c = makeClients({ db, allowed: () => true });
      token = c.pair({ code: c.code(ME).code, name: 'Mac', abilities: ['model', 'agent'] }).token;
      desk.setTabs(ME, {
        top: false,
        groups: [
          { id: 'g-epic', name: 'Dream Epic', boards: ['epic'], colour: 'violet' },
          { id: 'g-side', name: 'Side projects', boards: ['red'], colour: 'green' },
        ],
      });
    },
  });
  const authorization = `Bearer ${token}`,
    post = async (path, body, auth = authorization) => {
      const r = await fetch(d.base + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: auth },
        body: JSON.stringify(body),
      });
      return r.json().catch(() => null);
    };
  const gone = new AbortController(),
    jobs = [];
  t.after(() => gone.abort());
  const line = await fetch(`${d.base}/desk/client/jobs?run=r`, { headers: { authorization }, signal: gone.signal });
  (async () => {
    let text = '';
    try {
      for await (const c of line.body) {
        text += Buffer.from(c);
        for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2)) {
          const m = /^data: (.*)$/m.exec(text.slice(0, i)),
            x = m && JSON.parse(m[1]);
          if (x?.type === 'job') jobs.push({ ...x, n: 0 });
        }
      }
    } catch {
      // the test is over
    }
  })();
  await post('/desk/client/offer', {
    offers: [
      { engine: 'agent', id: 'claude-sonnet', name: 'Claude Sonnet', on: true, away: true, plan: true, alone: true },
    ],
  });
  return {
    ...d,
    async next() {
      await until('the computer gets the job', () => jobs.length, Boolean);
      return jobs.shift();
    },
    say: (job, ...says) => post('/desk/client/say', { says: says.map((s) => ({ job: job.job, n: job.n++, ...s })) }),
    use: (job, name, args) =>
      post(
        `/desk/client/live/agent/${job.job}`,
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
        `Bearer ${job.request.pass}`,
      ),
  };
}
export const CHANGES = [
  { new_group: 'Light bar', colour: 'gold' },
  { board: 'b52', name: 'Epic: scene list', icon: 'checklist', into: 'g-epic' },
  { board: 'red', name: 'Epic: Red, part by part', into: 'g-epic' },
  { board: 'lamps', into: 'Light bar', icon: 'lamp', colour: 'gold' },
  { board: 'tests', name: 'Tests kept on cards', icon: 'check' },
];
