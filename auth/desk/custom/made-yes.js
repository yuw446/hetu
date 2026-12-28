import { named } from '../agents/trust.js';
import { safe } from '../settings/safe.js';
// Custom cards that wait for a yes, asked and started all at once.

export function makeYes(kit) {
  const { call, sealed, allow, fedKey, pane, settled, asked, trusted, away, el, views } = kit;
  // ---------- cards that wait for a yes, all at once ----------
  // A board can come with dozens of them. Each says on itself what it waits for, and Access (access.js) lists them all.
  let waitTimer = 0,
    waitsFrom = 0; // when the first change came that nobody was told of yet
  const later = new Map(); // cards they said "not now" to, until the page is left, by what they asked. They stay on the list, and count again only with another question
  const askOf = (w) => JSON.stringify([w.kind, w.stamp, w.version, w.fed, w.yes?.fed]),
    notYet = (w) => later.get(w.id) === askOf(w);
  function waitsSoon() {
    clearTimeout(waitTimer);
    const now = performance.now();
    waitsFrom ||= now;
    // Together, but not only once the last of many cards has loaded.
    waitTimer = setTimeout(
      () => {
        waitsFrom = 0;
        asked();
      },
      Math.max(0, Math.min(250, waitsFrom + 1000 - now)),
    );
  }
  const waiting = () => [...views].filter((v) => v.wait && pane(v.id) && !away(v.id)).map((v) => v.wait);
  /** The cards that wait to run, for Access, or the one asked about: whose code it is, what goes along with a yes, and the agent that can be trusted for all of them. */
  function toRun(only = '') {
    const list = waiting().filter((w) => !only || w.id === only),
      writer = list.length && list.every((w) => w.agent && w.agent.id === list[0].agent?.id) ? list[0].agent : null;
    return {
      list,
      writer: writer && { name: named(writer.name), says: trustWords(writer.name) },
      sealed: sealed(),
      safe: safe.on(),
    };
  }
  /** Trust the agent that wrote all of these, and let them run. Answers what went wrong, or ''. */
  async function trustAll(list, off = []) {
    const r = await trusted.give(
      list[0].made,
      list[0].stamp,
      list.filter((w) => w.yes).map((w) => ({ id: w.id, made: w.made, version: w.version, fed: w.yes.fed })),
    );
    if (!r.ok) return r.error || 'That didn’t work. Try again.';
    const { agent } = list[0],
      no = await startAll(list, true);
    for (const x of views)
      if (x.wait?.kind === 'open' && x.wait.agent?.id === agent.id && ![...list, ...off].some((w) => w.id === x.id))
        x.open(); // its other cards, unless something else is plugged into them
    return no;
  }
  /** What trusting an agent means, said before they do. */
  const trustWords = (name) => [
    el('strong', {}, `Trust ${named(name)}?`),
    el(
      'p',
      {},
      'What it wrote and will write for your cards opens in this browser without asking, until you end it or it’s quiet for 30 days.',
    ),
    el(
      'p',
      {},
      'Still asked: API keys, paid runs, and anything new that’s plugged in. All chats of one Claude account count as one agent, and the name is its program’s own word.',
    ),
  ];
  /** Note a yes as it was asked: { how, fed }. Whatever was plugged in after the question was drawn isn't in fed, so it's asked about. */
  const agree = (id, made, version, { how, fed }) => {
    if (sealed()) return;
    allow(made, version, how);
    try {
      localStorage.setItem(fedKey(id), JSON.stringify(fed));
    } catch {}
  };
  /**
   * Let these run: the cards that were on the list, with the very code and cords they had then, and none that came since. Several presses may be under way at once,
   * each for its own cards: a card that another one let run has no such question any more. Answers what went wrong, or ''.
   */
  async function startAll(list, trusts = false) {
    const no = new Map(); // artifact → why it can't run
    try {
      if (list.some((w) => w.kind === 'held') && !(await settled())) return kit.UNSAVED;
      for (const w of new Map(list.filter((x) => x.kind === 'held').map((x) => [x.made, x])).values()) {
        const r = await call(`/${w.made}/run`, 'POST', { stamp: w.stamp, fed: w.fed });
        if (!r.ok) no.set(w.made, `${w.name}: ${r.error || 'that didn’t work. Try again in a moment.'}`);
      }
      await Promise.all(
        list.map((w) => {
          const v = [...views].find((x) => x.id === w.id);
          if (!v || v.wait !== w) return null;
          if (no.has(w.made)) return v.open(); // as it is now
          later.delete(w.id);
          w.safe?.();
          if (w.yes) agree(w.id, w.made, w.version, trusts ? { ...w.yes, how: 't' } : w.yes);
          return v.open({ force: true });
        }),
      );
    } finally {
      waitsSoon();
    }
    // Their other cards, which nobody counted because they came since, ask as they are now.
    for (const w of list)
      if (!no.has(w.made)) for (const v of views) if (v.wait?.kind === 'held' && v.wait.made === w.made) v.open();
    return [...no.values()].slice(0, 2).join(' ');
  }

  return { later, askOf, notYet, waitsSoon, toRun, trustAll, trustWords, agree, startAll };
}
