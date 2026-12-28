// The agents Fran trusts (src/agents/trust.js has the rules and keeps the list). In a browser that can't fully seal a custom
// card, code asks before it opens (made.js); what a trusted agent wrote or writes doesn't, in the browser where they said so.
// While somebody is trusted, a shield in the top bar says so. It opens the list, where each can be ended.
import { api } from '../shared/api.js';

const KEY = 'hetu-made-trust';
const held = () => {
  try {
    const x = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
};
const hold = (ids) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids.slice(-100)));
  } catch {}
};
// What they pressed Trust for. To confirm it's them, someone without a passkey goes to Google's page and back (check.js), so this page is gone
// before the server has answered. Kept with this tab, and taken up once, when it's back.
const ASKED = 'hetu-made-trusting',
  SOON = 10 * 60_000;
const ask = (x) => {
  try {
    if (x) sessionStorage.setItem(ASKED, JSON.stringify(x));
    else sessionStorage.removeItem(ASKED);
  } catch {}
};
const asked = () => {
  try {
    const x = JSON.parse(sessionStorage.getItem(ASKED));
    return x && Date.now() - x.at < SOON ? x : null;
  } catch {
    return null;
  } finally {
    ask(null);
  }
};

/** An agent as the desk names it. The name is its program's own word, so it's short and in quotes, and keeps no sign that looks like one. */
const REST =
  /[^\p{L}\p{M}\p{N} .,:;!?()/&+%#·…–-]|\p{Default_Ignorable_Code_Point}|[\u02b0-\u02ff\u07f4\u07f5\ua78b\ua78c\u1426\u144a]/gu;
export const named = (name, big = false) => {
  const n = [
    ...String(name || '')
      .normalize('NFC')
      .replace(REST, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ]
    .slice(0, 30)
    .join('')
    .trim();
  return n ? `“${n}”` : big ? 'This agent' : 'this agent';
};
const day = (at) => new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' });

/** button(), panel(): the shield in the top bar, and what it opens. taken(): the ids of the trusts they took the shield out for; any other brings it back. pin(): the button for that, or null. told(ids, list): the trusts there are now. ended(): somebody isn't trusted any more. */
export function makeTrust(
  { el, fill, iconButton, icon },
  { button, panel, told = () => {}, ended = () => {}, taken = () => [], pin = () => null },
) {
  let list = [],
    yeses = [];
  const cards = new Set(); // Trusted agents cards, to draw again
  const call = async (path = '', method = 'GET', body) => {
    try {
      const r = await api(`/desk/api/made/trust${path}`, {
          method,
          headers: body ? { 'content-type': 'application/json' } : {},
          body: body ? JSON.stringify(body) : undefined,
        }),
        got = await r.json().catch(() => ({}));
      if (r.ok) show(got.trusts);
      return { ok: r.ok, ...got };
    } catch {
      return { ok: false, error: 'You seem to be offline.' };
    }
  };
  /** Who is trusted now, from the server. What this browser holds stays: an answer may be from before the last trust, or missing, and an id that has ended opens nothing. */
  function show(now) {
    const were = list;
    list = Array.isArray(now) ? now : [];
    told(
      list.map((t) => t.id),
      list,
    );
    if (were.some((t) => !list.some((x) => x.id === t.id))) ended();
    const b = button(),
      says = list.length === 1 ? `You trust ${named(list[0].name)}` : `You trust ${list.length} agents`;
    b.hidden = list.every((t) => taken().includes(t.id));
    b.setAttribute('aria-label', says);
    if (!b.firstChild) fill(b, icon('shield'));
    if (!list.length && !panel().hidden) toggle(false);
    else if (!panel().hidden) draw();
    for (const c of cards)
      if (c.root.isConnected) {
        c.seen = true;
        c.draw();
      } else if (c.seen) cards.delete(c);
      else c.draw();
  }
  const END =
    'Code they write for your cards opens without asking. After you end it, their next change asks again. What has opened already stays, except that a microphone it turned on stops.';
  /** Who is trusted, each with a way to end it. wrong(text): says what didn't work. */
  function rows(wrong) {
    const here = held();
    return list.map((t) =>
      el(
        'li',
        {},
        el('span', { class: 'name' }, named(t.name, true)),
        el(
          'button',
          {
            type: 'button',
            onclick: async (e) => {
              e.currentTarget.disabled = true;
              const r = await call(`/${t.id}`, 'DELETE');
              if (!r.ok) wrong(r.error || 'That didn’t work. Try again.');
            },
          },
          'End',
        ),
        el('small', {}, `In ${here.includes(t.id) ? 'this' : 'another'} browser, since ${day(t.at)}`),
      ),
    );
  }
  /** The Trusted agents card, on the System board only (system.js). */
  function card({ root, look, said, bar, info }) {
    const about = info('trust', 'What trusting does', END),
      draw = (problem = '') => {
        const button = pin();
        fill(
          look,
          list.length
            ? el('ul', { class: 'trust-list' }, rows(draw))
            : el(
                'p',
                { class: 'card-empty' },
                'You trust no agent now. Where a browser asks before it opens an agent’s card, you can trust the agent there.',
              ),
          problem ? el('p', { class: 'trust-bad', role: 'alert' }, problem) : null,
        );
        said.textContent = list.length ? `${list.length} trusted` : 'None';
        fill(bar, said, about, button || '');
      };
    cards.add({ root, draw });
    draw();
    call();
  }
  /** The quick look at it (glance.js). */
  const glance = () =>
    list.length
      ? [
          el('h2', {}, 'Agents you trust'),
          el(
            'ul',
            { class: 'trust-list' },
            list
              .slice(0, 5)
              .map((t) =>
                el(
                  'li',
                  {},
                  el('span', { class: 'name' }, named(t.name, true)),
                  el('small', {}, `In ${held().includes(t.id) ? 'this' : 'another'} browser, since ${day(t.at)}`),
                ),
              ),
          ),
          list.length > 5 ? el('p', { class: 'spend-all' }, `And ${list.length - 5} more.`) : null,
          el('p', { class: 'spend-all' }, 'Code they write for your cards opens without asking, until you end it.'),
        ]
      : null;
  function draw(problem = '') {
    fill(
      panel(),
      el(
        'div',
        { class: 'spend-head' },
        el('h2', {}, 'Agents you trust'),
        pin() || '',
        iconButton('close', 'Close', () => {
          toggle(false);
          button().focus();
        }),
      ),
      el('ul', { class: 'trust-list' }, rows(draw)),
      problem ? el('p', { class: 'trust-bad', role: 'alert' }, problem) : null,
      el('p', { class: 'spend-all' }, END),
    );
  }
  function toggle(open = panel().hidden) {
    panel().hidden = !open;
    button().setAttribute('aria-expanded', String(open));
    if (!open) return;
    draw();
    panel().querySelector('.spend-head .icon:last-child').focus();
    call();
    panel().onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        toggle(false);
        button().focus();
      }
    };
  }
  /** Trust the agent that wrote this artifact's code as it is now. yes: the cards this lets open, [{ id, made, version, fed }]. Answers { ok } or { error }. */
  async function give(artifact, stamp, yes = []) {
    ask({ artifact, stamp, yes, at: Date.now() });
    const r = await call('', 'POST', { artifact, stamp });
    ask(null);
    if (r.ok) {
      hold([...held(), r.trust.id]);
      show(r.trusts);
    }
    return r;
  }
  /** They're back from confirming it's them: what they had pressed goes on, once. If they didn't confirm it the server says no, and nothing is asked here. */
  async function resume() {
    const x = asked();
    if (!x) return;
    try {
      const r = await fetch('/desk/api/made/trust', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ artifact: x.artifact, stamp: x.stamp }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) return;
      const got = await r.json();
      hold([...held(), got.trust.id]);
      show(got.trusts);
      yeses = x.yes || [];
    } catch {} // the card asks again
  }
  return {
    show,
    toggle,
    card,
    glance,
    /** What was taken out of the bar has changed. */ again: () => show(list),
    give,
    resume,
    /** The cards that went on with resume(). */ resumed: () => yeses,
    /** Whether one of these trusts was given in this browser. */ mine: (ids) => {
      const here = held();
      return ids.some((id) => here.includes(id));
    },
  };
}
