// Where a version came into use, in a card's Work chat: a small line between the messages, and under the newest an Undo. The chat itself stays as it is
// and goes on: a version is no end of a talk. The lines come from the card's Story (src/agents/story.js), and the undoing is the one of "Done lately"
// (src/agents/undoing.js).
import { didSay } from './done-lately.js';

/** The messages with those lines among them, in order of time: { said }, { used } or { did }. Version 1 is no change, and neither is what came before the talk.
 *  did: changes to the board (board-offer.js), the oldest first. Each goes after the answer of the agent that made it, which comes a little later than the change. */
export function among(said, kept, did = []) {
  const used = kept.filter((x) => x.version > 1 && x.by !== 'you' && said.length && x.at >= said[0].at),
    out = [];
  let i = 0;
  for (const m of said) {
    for (; i < used.length && used[i].at <= m.at; i++) out.push({ used: used[i] });
    out.push({ said: m });
  }
  out.push(...used.slice(i).map((x) => ({ used: x })));
  for (const d of did.filter((x) => said.length && x.at >= said[0].at)) {
    let to = out.findIndex(({ said: m }) => m?.id && m.conn === 'agent' && m.at >= d.said);
    if (to < 0) to = out.findLastIndex((x) => (x.said ?? x.used ?? x.did).at <= d.at);
    while (out[to + 1]?.did) to++;
    out.splice(to + 1, 0, { did: d });
  }
  return out;
}
/** Whether a line after this message says how the card came to the version in use, so nothing else needs to. */
export const told = (m, kept, now) =>
  kept.some((x) => x.version > 1 && x.version === now && x.by !== 'you' && x.at >= m.at);
/** The version in use. The Story hears of a new one a moment before the page has the card anew, and numbers only go up. */
export const newest = (kept, version) => Math.max(version || 0, ...kept.map((x) => x.version || 0));
/** What a line says. now: the version in use. */
export const usedSays = (x, now) =>
  x.by === 'hetu'
    ? x.what.replace(/\.$/, '')
    : x.version === now
      ? `Version ${x.version} is in use now`
      : `Version ${x.version} was used`;

/** desk: { api }. tell(words, bad): under the field. again(): ask for the chat anew. word(n, words): opens that version's code. */
export function makeTalkUsed({ el, icon }, desk, { tell, again, word }) {
  let sure = ''; // what the next press loses, once it was said
  async function undo(made, version, e) {
    const b = e.currentTarget;
    b.disabled = true;
    const ask = async (how) => {
      const r = await desk.api('/desk/api/jobs', how).catch(() => null),
        x = await r?.json().catch(() => null);
      return r?.ok && x ? x : { error: x?.error || 'That didn’t work. Try again in a moment.' };
    };
    const { jobs, error } = await ask({}),
      job = jobs?.find((j) => j.cards.some((c) => c.made === made && c.version === version)),
      c = job?.cards.find((x) => x.made === made);
    b.disabled = false;
    if (error) return tell(error, true);
    if (!c || !['can', 'since'].includes(c.state))
      return tell('This one can’t be undone here any more. Open an older version to go back to it.', true);
    const key = `${made} ${version}`;
    if ((c.state === 'since' || c.to !== version - 1) && sure !== key) {
      sure = key;
      return tell(`This goes back to version ${c.to}, and loses what came after it. Press Undo again to do it.`);
    }
    sure = '';
    b.disabled = true;
    const r = await ask({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ job: job.job, cards: [{ made, version }] }),
    });
    b.disabled = false;
    tell(r.error || didSay(r.did), !!r.error || r.did.some((x) => !x.ok));
    await again();
  }
  /** made: the card's own code, by its id. now: the version in use. */
  return (x, made, now) =>
    el(
      'div',
      { class: 'talk-used' },
      icon(x.by === 'hetu' ? 'undo' : 'check'),
      el('span', {}, x.by === 'hetu' ? usedSays(x, now) : word(x.version, usedSays(x, now))),
      x.version === now && x.by === 'ai'
        ? el('button', { type: 'button', class: 'talk-word', onclick: (e) => undo(made, now, e) }, 'Undo')
        : null,
    );
}
