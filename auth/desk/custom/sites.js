// Settings: how custom cards get to ask a site without a key, and which sites are open or blocked for all of them (src/custom/sites.js decides;
// this only shows it and passes presses on). A new site is asked about on the card itself.
import { api } from '../shared/api.js';
import { siteCalls } from './site-calls.js';
import { startIn } from '../shared/typing.js';
import { boardsOfCards, onBoards } from './board-sites.js';

const call = async (path = '', method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/sites${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
/** Whether a card with this code has a yes of its own for a site. */
export const ownYes = ({ cards }, host, { id, stamp }) =>
  cards.some((c) => c.card === id && c.host === host && c.stamp === stamp);
/** What the boards a card is on say about a site (onBoards). boards: all of the person's. */
export const thereOf = ({ boards: said }, host, card, boards) =>
  said && Object.keys(said).length ? onBoards(boardsOfCards(boards).get(card) || [], host, (id) => said[id]) : '';
/** How a site stands for a card, from what the server says (state in src/custom/sites.js): 'open', 'blocked', 'ask', or 'change' when it may read there and wants to change something (changes). card: { id, stamp, lean }, lean: it opened only because its agent is trusted. there: what its boards say (thereOf): 'shut' is blocked there, 'none' and 'unlisted' a board's setting. The server judges it the same way. */
export function standing(sites, host, card, changes = false, there = '') {
  const { mode, alone, open, blocked } = sites;
  if (blocked.some((x) => host === x || host.endsWith(`.${x}`))) return 'blocked';
  if (there === 'blocked') return 'shut';
  if (there && there !== 'open') return there;
  if (ownYes(sites, host, card)) return 'open';
  if (
    card.lean ||
    alone.includes(card.id) ||
    !(there === 'open' || mode === 'any' || (mode === 'list' && open.includes(host)))
  )
    return 'ask';
  return changes ? 'change' : 'open';
}
const when = (ms) =>
  new Date(ms).toLocaleString(
    [],
    ms >= new Date().setHours(0, 0, 0, 0) ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' },
  );
const MODES = [
  {
    mode: 'each',
    name: 'Each card asks',
    about: 'Each card asks you once for each site, and again when its code changes.',
    done: 'Each card asks you now.',
  },
  {
    mode: 'list',
    name: 'One list for all',
    about:
      'Every card your agents make can read from a site you add. What it asks for can carry what it holds. To change something there, a card asks you first.',
    done: 'Cards may read from the sites on your list now.',
  },
  {
    mode: 'any',
    name: 'Any site',
    about:
      'Any card your agents make can read from any site you haven’t blocked, and what it asks for can carry what it holds. To change something there, a card asks you first.',
    bad: true,
    done: 'Cards may read from any site now, except those you block.',
  },
];

/** The page: { view, foot, load() }. cardAt(id): { title, board } of a card, or null. changed(): the cards should look again. */
export function sitesPart({ el, fill, iconButton, info, words, line, knob, hear, cardAt, changed, go }) {
  let now = null;
  const about = el('small'),
    { node: under, say } = line(about),
    list = el('ul', { class: 'site-list', 'aria-label': 'Open' }),
    shut = el('ul', { class: 'site-list', 'aria-label': 'Blocked' });
  const ways = el(
    'div',
    { class: 'key-kinds site-ways', role: 'group', 'aria-label': 'When a card asks a new site' },
    MODES.map((m) =>
      el('button', { type: 'button', class: 'key-kind', 'data-mode': m.mode, onclick: () => choose(m) }, m.name),
    ),
  );
  const typed = el('input', {
    type: 'text',
    'aria-label': 'Site',
    placeholder: 'example.com',
    maxlength: '300',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    inputmode: 'url',
    enterkeyhint: 'done',
  });
  const put = async (kind, host) => {
    const r = await call(`/${kind}`, 'POST', { host });
    if (r.ok) await done(kind === 'open' ? `Added ${r.host}.` : `Blocked ${r.host}.`);
    else say(r.error || 'That didn’t save. Try again.', { bad: true });
    return r.ok;
  };
  const enter = async (kind) => {
    if (!typed.value.trim()) {
      typed.focus();
      return;
    }
    if (await put(kind, typed.value)) typed.value = '';
    typed.focus();
  };
  const add = el('button', { type: 'button', class: 'card-go', onclick: () => enter('open') }, 'Add'),
    block = words('Block', () => enter('blocked')),
    foot = el('div', { class: 'win-foot' });
  const form = el(
    'form',
    {
      class: 'site-add set-form',
      autocomplete: 'off',
      onsubmit: (e) => {
        e.preventDefault();
        enter(now?.mode === 'list' ? 'open' : 'blocked');
      },
    },
    typed,
    block,
    add,
  );

  async function done(text) {
    await load();
    changed();
    say(text);
  }
  const usual = () => {
    foot.className = 'win-foot';
    fill(foot, form);
  };
  /** Letting cards ask any site is asked about first. */
  function choose(m) {
    if (!now || m.mode === now.mode) return;
    const go = async () => {
      const r = await call('/mode', 'PUT', { mode: m.mode });
      usual();
      if (r.ok) await done(m.done);
      else say(r.error || 'That didn’t save. Try again.', { bad: true });
      ways.querySelector(`[data-mode="${now.mode}"]`).focus();
    };
    if (m.mode !== 'any') return go();
    const text = 'Cards could send what they hold anywhere, unasked.',
      keep = words('Cancel', () => {
        usual();
        ways.querySelector(`[data-mode="${now.mode}"]`).focus();
      });
    foot.className = 'win-foot asking';
    fill(foot, el('span', { class: 'win-ask' }, text), keep, words('Allow any site', go, { class: 'plain danger' }));
    hear(text);
    keep.focus();
  }

  const row = (host, small, act) =>
    el('li', {}, el('span', { class: 'set-what' }, el('b', {}, host), small ? el('small', {}, small) : null), act);
  const bin = (label, path, text) =>
    iconButton('trash', label, async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      const r = await call(path, 'DELETE');
      if (!r.ok) {
        b.disabled = false;
        say(r.error || 'That didn’t work. Try again.', { bad: true });
        return;
      }
      await done(text);
      startIn(typed);
    });
  const nameOf = (card) => cardAt(card)?.title || 'A card';
  const asked = (u, by = false) =>
    u ? `Last asked ${when(u.at)}${by ? `, by ${nameOf(u.card)}` : ''}` : 'Not asked yet';
  const asksToo = siteCalls({ el, fill, words, knob, call, bin, nameOf, cardAt, say, done, go });
  function draw() {
    asksToo.draw(now);
    const { mode, open, blocked, used, cards } = now,
      m = MODES.find((x) => x.mode === mode),
      isShut = (host) => blocked.some((x) => host === x || host.endsWith(`.${x}`));
    for (const b of ways.children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    about.textContent = m.about;
    about.className = m.bad ? 'bad' : '';
    add.hidden = mode !== 'list';
    block.className = mode === 'list' ? 'plain' : 'card-go';
    const rows = [
      ...asksToo.rows(now),
      ...(mode === 'list'
        ? open.map((host) =>
            row(
              host,
              `All cards your agents make. ${asked(
                used.find((u) => u.host === host),
                true,
              )}`,
              bin(`Remove ${host}`, `/open/${host}`, `Removed ${host}.`),
            ),
          )
        : []),
      ...cards.map((c) => {
        const at = cardAt(c.card);
        return row(
          c.host,
          `${nameOf(c.card)}${at ? `, on ${at.board}` : ''}. ${asked(used.find((u) => u.host === c.host && u.card === c.card))}`,
          bin(
            `Stop ${nameOf(c.card)} asking ${c.host}`,
            `/cards/${c.card}/${c.host}`,
            `Took back ${nameOf(c.card)}’s yes for ${c.host}.`,
          ),
        );
      }),
      ...(mode === 'any'
        ? [
            ...new Map(
              used
                .filter((u) => !cards.some((c) => c.host === u.host && c.card === u.card) && !isShut(u.host))
                .reverse()
                .map((u) => [u.host, u]),
            ).values(),
          ]
            .reverse()
            .map((u) =>
              row(
                u.host,
                asked(u, true),
                words('Block', () => put('blocked', u.host), { 'aria-label': `Block ${u.host}` }),
              ),
            )
        : []),
    ];
    fill(
      list,
      rows.length
        ? rows
        : el(
            'li',
            { class: 'quiet' },
            mode === 'list'
              ? 'No sites yet. When a card asks for one, you can add it there.'
              : 'No card has asked a site yet.',
          ),
    );
    fill(
      shut,
      blocked.length
        ? blocked.map((host) => row(host, '', bin(`Unblock ${host}`, `/blocked/${host}`, `${host} isn’t blocked now.`)))
        : el('li', { class: 'quiet' }, 'Nothing is blocked.'),
    );
  }
  async function load() {
    const r = await call();
    if (r.ok) {
      now = r;
      draw();
      if (!foot.firstChild) usual();
    } else if (!now) fill(list, el('li', { class: 'bad' }, r.error || 'The sites can’t be read just now.'));
  }
  const title = (text, tip) => el('span', { class: 'set-name' }, text, tip);
  const view = el(
    'div',
    { class: 'set-page site-page' },
    asksToo.waits,
    el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        title(
          'When a card asks a new site',
          info(
            'set-sites-tip',
            'About sites',
            'For custom cards that use a service without a key. Requests go through Hetu’s server, over https and without your sign-ins, and never reach a private network or Hetu’s own server. Some cards always ask for themselves: those that rows, items or feedback reach, code you pasted or got from someone else, cards of an AI you paused, and code that opened because you trust its agent.',
          ),
        ),
        under,
      ),
    ),
    ways,
    list,
    el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        title(
          'Blocked for every card',
          info(
            'set-block-tip',
            'About blocked sites',
            'No card can ask these or send there, with a key or without. A name also blocks the names under it.',
          ),
        ),
      ),
    ),
    shut,
    asksToo.pause,
  );
  return { view, foot, load };
}
