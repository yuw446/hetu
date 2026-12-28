// What agents did to custom cards lately, under the cards being changed (ais.js), with Undo for each piece of work: the server keeps which versions
// came from it (src/agents/undoing.js). The first press opens its cards, each with a tick. One that something else changed since isn't ticked, and says
// what going back would lose. More than FIRST are folded, the newest on top.
import { api } from '../shared/api.js';
import { icon } from '../shared/icons.js';

export const FIRST = 3; // how many show while the list is folded

/** What a job is called: its cards, two by name. The names are whoever wrote the code's words, and only go in as text. */
export const cardsSay = (cards) =>
  `${cards
    .slice(0, 2)
    .map((c) => c.name)
    .join(', ')}${cards.length > 2 ? ` and ${cards.length - 2} more` : ''}`;
/** What a card's row says beside its name. */
export const stateSays = (c) =>
  ({
    can: `Back to version ${c.to}`,
    since: 'Changed again since. Going back loses that too.',
    back: 'Is as it was before already',
    old: 'The version before isn’t kept any more',
  })[c.state];
/** What became of it, in a line. */
export function didSay(did) {
  const ok = did.filter((x) => x.ok),
    left = ok.reduce((n, x) => n + x.cords.left, 0),
    back = ok.reduce((n, x) => n + x.cords.back, 0),
    cords = (n) => `${n} ${n === 1 ? 'cord' : 'cords'}`;
  return [
    ok.length ? `${ok.length === 1 ? ok[0].name : `${ok.length} cards`} went back.` : '',
    back ? `${cords(back)} plugged in again.` : '',
    left ? `${cords(left)} couldn’t be plugged in again.` : '',
    ...did.filter((x) => !x.ok).map((x) => `${x.name}: ${x.error}`),
  ]
    .filter(Boolean)
    .join(' ');
}

/** face(conn): that AI's { name, icon }, or null. ago(at): when, in short. */
export function makeDoneLately({ el, fill }, { face, ago }) {
  const ul = el('ul', { class: 'ai-rows' }),
    said = el('p', { class: 'ai-apart', role: 'status', hidden: true }),
    more = el('button', { type: 'button', class: 'allowed-head', hidden: true, onclick: () => unfold(!all) }),
    root = el(
      'section',
      { class: 'done-lately ai-lets', hidden: true },
      el('h3', { class: 'ai-apart' }, 'Done lately'),
      said,
      ul,
      more,
    );
  let all = false, // the whole list shows
    open = '',
    shown = '';
  const say = (words) => {
    said.textContent = words;
    said.hidden = !words;
  };
  /** Show the rest too, or only the first. Undo of one that's folded away closes. */
  function unfold(on) {
    all = on;
    if (!on && [...ul.children].slice(FIRST).some((li) => li.dataset.job === open)) {
      open = '';
      return draw(JSON.parse(shown));
    }
    const rest = [...ul.children].slice(FIRST);
    for (const li of rest) li.hidden = !all;
    more.hidden = !rest.length;
    more.setAttribute('aria-expanded', String(all));
    fill(more, icon(all ? 'fold' : 'unfold'), el('b', {}, all ? 'Show fewer' : `${rest.length} more`));
  }
  function cardsOf(j) {
    const ticks = j.cards.map((c) => {
      const can = ['can', 'since'].includes(c.state),
        box = el('input', { type: 'checkbox', onchange: () => ready() });
      box.checked = c.state === 'can';
      box.disabled = !can;
      return { c, box, row: el('li', {}, el('label', {}, box, el('span', {}, c.name), el('small', {}, stateSays(c)))) };
    });
    const go = el('button', { type: 'button', onclick: () => undo(j, ticks, go) }, 'Undo these'),
      ready = () => {
        go.disabled = !ticks.some((t) => t.box.checked);
      };
    ready();
    return el('div', { class: 'undo-cards' }, el('ul', {}, ...ticks.map((t) => t.row)), go);
  }
  async function undo(j, ticks, go) {
    go.disabled = true;
    say('');
    const cards = ticks.filter((t) => t.box.checked).map(({ c }) => ({ made: c.made, version: c.version }));
    try {
      const r = await api('/desk/api/jobs', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ job: j.job, cards }),
        }),
        x = await r.json().catch(() => ({}));
      if (!r.ok) say(x.error || 'That didn’t work. Try again in a moment.');
      else {
        open = '';
        say(didSay(x.did));
        draw(x.jobs);
      }
    } catch {
      say('You seem to be offline, so nothing changed.');
    }
    go.disabled = false;
  }
  function draw(jobs) {
    shown = JSON.stringify(jobs);
    root.hidden = !jobs.length;
    fill(
      ul,
      jobs.map((j) => {
        const its = face(j.conn) || { name: 'An AI', icon: 'spark' },
          can = j.cards.some((c) => ['can', 'since'].includes(c.state)),
          is = open === j.job;
        return el(
          'li',
          { class: 'card-fade', 'data-job': j.job },
          el('span', { class: 'who-face agent small', 'aria-hidden': 'true' }, icon(its.icon)),
          el('b', { class: 'name' }, cardsSay(j.cards)),
          can
            ? el(
                'button',
                {
                  type: 'button',
                  'aria-expanded': String(is),
                  onclick: () => {
                    open = is ? '' : j.job;
                    say('');
                    draw(jobs);
                    root.querySelector(`[aria-expanded="${!is}"]`)?.focus();
                  },
                },
                is ? 'Not now' : 'Undo',
              )
            : el('span', { class: 'undone' }, 'Undone'),
          el('small', {}, `${its.name}, ${ago(j.at)}`),
          is ? cardsOf(j) : null,
        );
      }),
    );
    unfold(all);
  }
  /** Ask the server again. While one is open it stays as it is, so that no tick changes under their hand. */
  async function refresh() {
    if (open) return;
    const r = await api('/desk/api/jobs').catch(() => null),
      { jobs } = r?.ok ? await r.json().catch(() => ({})) : {};
    if (jobs && !open && JSON.stringify(jobs) !== shown) draw(jobs);
  }
  /** The list was opened anew. */
  const fresh = () => {
    all = false;
    open = '';
    shown = '';
    say('');
    refresh();
  };
  return { root, refresh, fresh };
}

/** The button that stops everything agents do, or lets it go on. halt(on): asks the server, and answers an error in words, or ''. */
export function makeStopAll({ el, fill }, halt) {
  let on = null;
  const root = el('button', {
    type: 'button',
    onclick: async () => {
      root.disabled = true;
      const no = await halt(!on);
      root.disabled = false;
      if (no) fill(root, no);
    },
  });
  function show(now) {
    if (on === now) return;
    on = now;
    root.title = on
      ? 'What waits in the chats begins, and timers and connected AIs work again'
      : 'Ends what runs on every board, Claude Code in the chats and what connected AIs do. Nothing starts until you let it';
    fill(root, icon(on ? 'play' : 'stop'), on ? 'Let it go on' : 'Stop everything');
  }
  return { root, show };
}
