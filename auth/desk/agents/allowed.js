// "What's allowed", folded at the end of the list of connected AIs (ais.js): every yes that still counts, by who has it, each with "Take back". The
// server reads them from where they're kept (src/agents/allowed.js), and this browser's own are added here. It says what isn't on it, since a list that
// only looks whole is worse than none. Names are other people's and programs' words, and only go in as text.
import { api } from '../shared/api.js';
import { icon } from '../shared/icons.js';
import { endHere, readHere, readLive } from '../custom/allowed-here.js';

const HOLD = 600; // ms after something was drawn in which a press was meant for what stood there before
const EVERY = 'Everything else',
  HERE = 'Only in this browser';

/** The groups in which rows show: AIs, then cards by name, then what holds for all, then this browser's. rows: the server's. here: readHere(). nameOf(kind, id): what one of this browser's is about. */
export function grouped(rows, here, nameOf) {
  const all = new Map(),
    put = (rank, name, sub, row) => {
      const key = JSON.stringify([rank, name, sub]);
      if (!all.has(key)) all.set(key, { rank, name, sub, rows: [] });
      all.get(key).rows.push(row);
    };
  const card = (c) => c.name || (c.on ? 'A card without a name' : 'A card that’s closed');
  for (const r of rows)
    if (r.ai) put(0, r.ai.name || 'An AI that isn’t connected now', '', r);
    else if (r.card)
      put(1, card(r.card), r.card.on ? `On ${r.card.on}` : '', {
        ...r,
        ...(r.by ? { what: `Is used by the card “${card(r.by)}”` } : {}),
      });
    else put(2, EVERY, '', r);
  for (const r of here)
    put(3, HERE, 'Your other browsers have their own.', {
      ...r,
      here: true,
      what:
        r.kind === 'opens'
          ? `“${nameOf(r.kind, r.id) || 'A card that’s gone'}” opens its code`
          : `“${nameOf(r.kind, r.id) || 'A card on another board'}” ticks boxes in ${r.n === 1 ? 'a note' : `${r.n} notes`}`,
      says:
        r.kind === 'opens'
          ? 'Taken back, it asks again in your other browsers too, and its yeses for sites and keys end.'
          : 'For as long as its code stays the same.',
    });
  return [...all.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}

/** When something ends: the time, with the day when that isn't today. at: by this computer's clock. */
export const endsAt = (at, now = Date.now()) =>
  new Date(at).toLocaleString([], {
    ...(new Date(at).toDateString() === new Date(now).toDateString() ? {} : { month: 'short', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });

/** skew(): how far the server's clock is ahead. nameOf: as above. settings(page): opens Settings there. ended({ backs, trusts }): something was taken back, so the cards look again at what they may. */
export function makeAllowedList({ el, fill }, { skew, nameOf, settings, ended }) {
  let open = false,
    busy = false,
    turn = 0;
  const said = el('p', { class: 'ai-apart', role: 'status', hidden: true }),
    box = el('div', { class: 'allowed-box', hidden: true }),
    head = el('button', {
      type: 'button',
      class: 'allowed-head',
      'aria-expanded': 'false',
      onclick: () => show(!open),
    }),
    root = el('section', { class: 'allowed' }, head, box);
  const say = (words, bad = false) => {
    said.textContent = words;
    said.hidden = !words;
    said.classList.toggle('bad', bad);
  };
  const face = (n) =>
    fill(head, icon(open ? 'fold' : 'unfold'), el('b', {}, 'What’s allowed'), n === undefined ? '' : el('span', {}, n));
  const page = (name) => el('button', { type: 'button', class: 'allowed-to', onclick: () => settings(name) }, name);
  /** What isn't here, and where it is. */
  const besides = () =>
    el(
      'div',
      { class: 'allowed-not' },
      el('h4', {}, 'Not on this list'),
      el(
        'p',
        {},
        'Which AIs and apps are connected at all: ',
        el('a', { href: '/account' }, 'your account'),
        '. Computers and what each may do, and mods: Settings, under ',
        page('Computers'),
        ' and ',
        page('Mods'),
        '.',
      ),
      el(
        'p',
        {},
        'On their own cards: Gmail, lamps and the light strip, webhook addresses, components in use, what a Connected AIs card sets off, websites that are online, and an AI you called to a card.',
      ),
    );
  function draw({ rows, lost }, here) {
    const drawn = performance.now();
    const line = (r) => {
      const button =
        !r.over &&
        el(
          'button',
          {
            type: 'button',
            'aria-label': `Take back: ${r.what}`,
            onclick: () => performance.now() - drawn > HOLD && !busy && back(r, button),
          },
          'Take back',
        );
      return el(
        'li',
        { class: r.over ? 'over' : null },
        el('span', {}, r.what),
        button || el('span', { class: 'undone' }, 'Taken back'),
        el('small', {}, [r.says, r.until ? `Ends ${endsAt(r.until - skew())}.` : ''].filter(Boolean).join(' ')),
      );
    };
    const n = rows.filter((r) => !r.over).length + (here?.length || 0),
      top = box.scrollTop;
    face(n);
    fill(
      box,
      said,
      lost.length || !here
        ? el('p', { class: 'ai-apart bad' }, 'Part of the list couldn’t be read just now, so there may be more.')
        : null,
      n || rows.length ? null : el('p', { class: 'ai-apart' }, 'Nothing here now.'),
      grouped(rows, here || [], nameOf).map((g) =>
        el('section', {}, el('h4', {}, g.name, g.sub ? el('small', {}, g.sub) : null), el('ul', {}, g.rows.map(line))),
      ),
      besides(),
    );
    box.scrollTop = top;
  }
  async function ask(more) {
    const r = await api(`/desk/api/allowed${more ? '/back' : ''}`, more);
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  }
  async function back(r, button) {
    busy = true;
    button.disabled = true;
    say('');
    try {
      let now;
      if (r.here) {
        const no = await endHere(r);
        now = await ask();
        say(no || 'Taken back.', !!no);
      } else {
        now = await ask({
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind: r.kind, id: r.id, stamp: r.stamp }),
        });
        const no = now.ok ? '' : now.error || 'That didn’t work. Try again.';
        say(
          no ||
            (!now.gone
              ? 'It’s still on the list. Try again.'
              : now.still
                ? 'Taken back. What it had begun is still running.'
                : 'Taken back.'),
          !!no || !now.gone,
        );
      }
      if (now.rows) draw(now, await readHere());
      ended(await readLive());
    } catch {
      say('You seem to be offline, so nothing changed.', true);
    }
    busy = false;
    if (button.isConnected) button.disabled = false;
    else head.focus({ preventScroll: true }); // the row it was on is gone
  }
  async function show(on) {
    open = on;
    const mine = ++turn;
    head.setAttribute('aria-expanded', String(on));
    box.hidden = !on;
    face();
    if (!on) return;
    say('');
    fill(box, el('p', { class: 'ai-apart' }, 'Looking…'));
    try {
      const [now, here] = await Promise.all([ask(), readHere()]);
      if (mine !== turn) return;
      if (now.ok) return draw(now, here);
    } catch {}
    if (mine === turn)
      fill(box, el('p', { class: 'ai-apart bad' }, 'The list didn’t come. Close it and open it again.'));
  }
  face();
  return { root, fresh: () => show(false) };
}
