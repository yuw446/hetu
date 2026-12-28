// What one of their computers is doing: the job it's on, those that wait behind it, and how the last ones went (src/system/workload.js). It shows
// when its icon among those of who's here is pressed (who.js), and a card that waits says how many are ahead of it.
// The names of models are what that computer calls them, so they're only ever put in as text.
import { api } from '../shared/api.js';

/** How long something took or has been going: "8 s", "1:42", "1:02:10". */
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)),
    two = (n) => String(n).padStart(2, '0');
  return s < 60
    ? `${s} s`
    : s < 3600
      ? `${Math.floor(s / 60)}:${two(s % 60)}`
      : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
/** A time that's only a guess, so no finer than it is: "10 s", "1 min", "2 hours". */
export function roughly(ms) {
  const s = ms / 1000;
  if (s < 50) return `${Math.max(10, Math.round(s / 10) * 10)} s`;
  if (s < 55 * 60) return `${Math.max(1, Math.round(s / 60))} min`;
  const h = Math.max(1, Math.round(s / 3600));
  return `${h} ${h === 1 ? 'hour' : 'hours'}`;
}
/** How long until the one at this place begins, going by how long such ones took before. Null when that isn't known for all that are ahead
 *  of it, or when the one at work has already taken longer than usual. */
export function waitOf(line, i, now) {
  let ms = 0;
  for (const [n, x] of line.slice(0, i).entries()) {
    if (x.usual === null) return null;
    const left = n ? x.usual : x.usual - (now - x.began);
    if (left <= 0) return null;
    ms += left;
  }
  return ms;
}
/** Where a card stands in the lines of their computers, for its own status: '' when it's in none, or is being worked on. */
export function placeIn(computers, card, now) {
  for (const { line = [] } of computers) {
    if (line.some((x) => x.card === card && x.began !== null)) return '';
    const i = line.findIndex((x) => x.card === card);
    if (i < 0) continue;
    const wait = waitOf(line, i, now);
    return `${i === 1 ? 'Next in line' : `${i} ahead of it`}${wait === null ? '' : `, about ${roughly(wait)}`}`;
  }
  return '';
}

/** How many wait: in its line, and those that Hetu hasn't sent there yet. */
export const behind = ({ line = [], pending = [] }) => Math.max(0, line.length - 1) + pending.length;

const WENT = { failed: 'didn’t work', stopped: 'stopped' };
/** What one is for. A friend's picture (src/system/loans.js) says no more than that. */
const forWhat = (x, nameOf) => (x.guest ? 'A picture for a friend' : x.card ? nameOf(x.card) : 'A try from Settings');
/** h: the desk's helpers. nameOf(card): what a card is called, on any board. go(card), or null when it's on none. now(): the server's time. ago: from ais.js. */
export function workView({ el, fill, iconButton }, { nameOf, go, now, ago }) {
  const head = el('small', { class: 'work-head' }),
    list = el('ul', { class: 'work-list' }),
    waitHead = el('h3', {}),
    waits = el('ul', { class: 'work-list' }),
    lateHead = el('h3', {}, 'Lately'),
    late = el('ul', { class: 'work-list late' }),
    sum = el('p', { class: 'work-sum' }),
    bad = el('small', { class: 'bad', role: 'status' });
  const root = el('div', { class: 'work' }, head, list, waitHead, waits, bad, lateHead, late, sum);
  let was = '',
    drawn = 0,
    ticks = [];
  async function cancel(id, b) {
    if (performance.now() - drawn < 600) return; // meant for the one that stood here a moment ago
    b.disabled = true;
    bad.textContent = '';
    try {
      const r = await api('/desk/api/computers/cancel', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ job: id }),
      });
      if (!r.ok) bad.textContent = (await r.json().catch(() => ({}))).error || 'That didn’t work. Try again.';
    } catch {
      bad.textContent = 'You seem to be offline, so nothing changed.';
    }
    b.disabled = false;
  }
  function row(x, time, button) {
    const name = forWhat(x, nameOf),
      to = x.card && go(x.card),
      when = el('span', { class: 'work-time' });
    ticks.push(() => {
      const t = time();
      if (when.textContent !== t) when.textContent = t;
    });
    return el(
      'li',
      {},
      to
        ? el('button', { type: 'button', class: 'work-name', title: `Go to ${name}`, onclick: to }, name)
        : el('span', { class: 'work-name' }, name),
      when,
      button,
      el('small', {}, x.name),
    );
  }
  function refresh(c) {
    const { line = [], recent = [], day = null, pending = [] } = c,
      open = c.cards.filter((k) => !line.some((x) => x.card === k)),
      lately = recent.slice(0, 5);
    const is = JSON.stringify([
      line.map((x) => [x.id, x.card && nameOf(x.card), x.began, x.usual]),
      lately.map((x) => [x.ended, x.card && nameOf(x.card)]),
      open,
      day,
      c.on,
      pending.map((k) => [k, nameOf(k)]),
    ]);
    if (is !== was) {
      was = is;
      drawn = performance.now();
      ticks = [];
      const many = behind(c);
      head.textContent = !c.on
        ? 'Not connected. What waits goes on once it is.'
        : line.length
          ? ''
          : open.length
            ? `Holding something open for ${nameOf(open[0])}${open.length > 1 ? ` and ${open.length - 1} more` : ''}`
            : pending.length
              ? ''
              : 'Connected, with nothing to do';
      head.hidden = !head.textContent;
      const stop = (x, i) => {
        const b = iconButton(
          i ? 'close' : 'stop',
          `${i ? 'Take out of the line' : 'Stop'}: ${forWhat(x, nameOf)}`,
          () => cancel(x.id, b),
        );
        return b;
      };
      fill(
        list,
        line.slice(0, 1).map((x) => {
          const li = row(x, () => clock(now() - x.began), stop(x, 0));
          li.className = 'on';
          if (x.usual !== null) li.querySelector('small').textContent = `${x.name} · usually ${roughly(x.usual)}`;
          return li;
        }),
      );
      waitHead.hidden = waits.hidden = !many;
      waitHead.textContent = `Waiting (${many})`;
      fill(
        waits,
        line
          .slice(1)
          .map((x, n) =>
            row(
              x,
              () => {
                const w = waitOf(line, n + 1, now());
                return w === null ? '' : `in about ${roughly(w)}`;
              },
              stop(x, n + 1),
            ),
          )
          .concat(
            pending.map((k) =>
              row({ card: k, name: c.on ? 'Not sent there yet' : 'Until it’s connected' }, () => '', null),
            ),
          ),
      );
      lateHead.hidden = late.hidden = !lately.length;
      fill(
        late,
        lately.map((x) => {
          const worked = x.began === null ? '' : clock(x.ended - x.began),
            waited = (x.began ?? x.ended) - x.asked;
          const li = row(
            x,
            () => {
              const a = ago(x.ended, now());
              return a.endsWith('min') ? `${a} ago` : a;
            },
            null,
          );
          li.className = x.went;
          fill(
            li.querySelector('small'),
            [
              WENT[x.went] && el('span', { class: 'went' }, WENT[x.went]),
              worked && (x.went === 'done' ? `took ${worked}` : `after ${worked}`),
              waited >= 1000 && `waited ${clock(waited)}`,
            ]
              .filter(Boolean)
              .flatMap((t, i) => (i ? [' · ', t] : [t])),
          );
          return li;
        }),
      );
      const n = day ? day.done + day.failed : 0;
      sum.hidden = !n;
      if (n)
        sum.textContent = `${day.done} done${day.failed ? `, ${day.failed} failed` : ''}, ${roughly(day.worked)} of work ${day.from ? `since ${new Date(day.from).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'in the last 24 hours'}`;
    }
    tick();
  }
  const tick = () => {
    for (const t of ticks) t();
  };
  return { root, refresh, tick };
}
