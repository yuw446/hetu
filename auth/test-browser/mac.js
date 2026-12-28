// A desk in a real browser with a pretend Hetu client beside it, which has Claude Code and does what the contract says.
import { makeClients } from '../src/system/clients.js';
import { ME, openDesk } from './open.js';
import { until } from './use.js';

/** A pretend client on the line with this token: { offer, say, use, next, jobs, more, leave }. more: whatever else came down. offers: its models, each with what's not as usual. */
export async function comeOn(t, base, token, offers = [{}]) {
  const jobs = [],
    more = [],
    line = new AbortController(),
    H = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  t.after(() => line.abort());
  const res = await fetch(`${base}/desk/client/jobs?run=r`, { headers: H, signal: line.signal });
  (async () => {
    let text = '';
    try {
      for await (const c of res.body) {
        text += Buffer.from(c);
        for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2)) {
          const x = /^data: (.*)$/m.exec(text.slice(0, i));
          if (x) (JSON.parse(x[1]).type === 'job' ? jobs : more).push(JSON.parse(x[1]));
        }
      }
    } catch {}
  })();
  const post = async (p, body, headers = H) =>
    (await fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) })).json();
  const offer = (also = {}) =>
    post('/desk/client/offer', {
      offers: offers.map((x) => ({
        ...{ engine: 'agent', id: 'claude-sonnet-5-6', name: 'Claude Code', on: true, away: true, plan: true },
        ...{ ...x, ...also },
      })),
    });
  await offer();
  const say = (j, ...all) =>
    post('/desk/client/say', { says: all.map((x) => ({ job: j.job, n: (j.n = (j.n ?? -1) + 1), ...x })) });
  const use = (j, name, args = {}) =>
    post(
      `/desk/client/live/agent/${j.job}`,
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      { ...H, authorization: `Bearer ${j.request.pass}` },
    );
  const next = (n) => until('the message goes to the computer', () => jobs[n], Boolean);
  return { offer, say, use, next, jobs, more, leave: () => line.abort() };
}

/** boards, how: as in openDesk. also: the name of a second computer, paired after the Mac. Answers the desk, with say, use, next and leave for the Mac's
 *  jobs; back() has it come on again, and other() the second one; both take what it offers. */
export async function openWithMac(t, boards, { also = '', ...how } = {}) {
  const tokens = [];
  const d = await openDesk(t, boards, {
    ai: true,
    ...how,
    seed(db, desk) {
      how.seed?.(db, desk);
      const c = makeClients({ db });
      for (const name of ['Fran’s Mac', also].filter(Boolean))
        tokens.push(c.pair({ code: c.code(ME).code, name, abilities: ['model', 'agent'] }).token);
    },
  });
  const back = (offers) => comeOn(t, d.base, tokens[0], offers);
  return { ...d, ...(await back()), back, other: (offers) => comeOn(t, d.base, tokens[1], offers) };
}
