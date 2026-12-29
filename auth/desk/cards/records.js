// Records cards: rows with columns, kept on Hetu's server (src/cards/records.js), for apps made of cards and for any list. The same
// rows show on every open page. A page sends each change by itself, never all it has, so two pages can't undo each other's work.
// Until the server has a change it shows here anyway, and it's sent again until it arrives.
import { ownId } from '../boards/nest.js';
import { api } from '../shared/api.js';
import { orderButton } from '../shared/icons.js';
import {
  MAX_NAME,
  MAX_VALUE,
  MOST_BYTES,
  asJson,
  asTable,
  bytesOf,
  clean,
  inOrder,
  logOf,
  stillFits,
  valueOf,
  wayBack,
  withChanges,
} from './rows.js';
import { makeStart } from './records-start.js';

const AGAIN = 4000; // ms until a change that didn't arrive is sent again
const MOST = 40; // changes in one request, which is at most MOST_BYTES long
const A_MINUTE = 60; // texts from cords a card takes in a minute, so two cards that answer each other can't run away
const newId = (letter) =>
  `${letter}-${[...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(36).padStart(2, '0')).join('')}`;
const call = async (path, method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/records${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ...(await r.json().catch(() => ({}))), ok: r.ok, code: r.status };
  } catch {
    return { ok: false, code: 0, error: 'You seem to be offline.' };
  }
};

/** h: the desk's helpers. pane(id): that pane, if it's on the open board. name(id, text): call the card that. changed(): some card's rows are new. */
export function makeRecords(h, { pane, name, changed, wrote, unwrote }) {
  const { el, fill, iconButton } = h;
  // Pane id → what's known of its rows: { rev, columns, rows } as the server has them, and what's on its way there: changes
  // made here (todo) and by cords (log, by their n).
  const cards = new Map();
  const cardOf = (id) => {
    if (!cards.has(id))
      cards.set(id, {
        id,
        rev: -1,
        columns: [],
        rows: new Map(),
        newest: false,
        todo: [],
        log: new Map(),
        seen: new Set(),
        texts: new Map(),
        times: [],
        undo: [],
        busy: false,
        look: false,
        late: '',
        bad: '',
        view: null,
        out: null,
        timer: 0,
      });
    return cards.get(id);
  };
  const shown = (c) => withChanges(c, c.todo);
  /** Something about a card is new: draw it, and pass its rows on. */
  function fresh(c) {
    c.out = null;
    c.view?.draw();
    changed();
  }

  // ---------- to and from the server ----------
  function take(c, r) {
    if (r.whole) {
      c.columns = r.columns;
      c.rows = new Map(r.rows.map((x) => [x.id, x]));
    } else {
      c.columns = r.columns;
      for (const x of r.rows) c.rows.set(x.id, x);
      for (const id of r.gone) c.rows.delete(id);
    }
    c.rev = r.rev;
    c.newest = r.newest === true;
  }
  const later = (c) => {
    clearTimeout(c.timer);
    c.timer = setTimeout(() => sync(c), AGAIN);
  };
  /** Send what's waiting, or ask what's new. One request at a time, so answers can't overtake each other. */
  async function sync(c) {
    if (c.busy) {
      c.look = true;
      return;
    }
    if (!cards.has(c.id) && !c.todo.length && !c.log.size) return;
    clearTimeout(c.timer);
    c.busy = true;
    c.look = false;
    // The rows are asked for before anything is sent, so a page that knows none yet starts with all of them.
    const todo = [],
      log = [];
    let size = 0;
    const fits = (x) => {
      size += bytesOf(x);
      return todo.length + log.length === 0 || (size < MOST_BYTES && todo.length + log.length < MOST);
    };
    if (c.rev >= 0) {
      for (const x of c.todo) {
        if (!fits(x)) break;
        todo.push(x);
      }
      if (todo.length === c.todo.length)
        for (const x of c.log.values()) {
          if (!fits(x)) break;
          log.push(x);
        }
    }
    const sending = todo.length + log.length > 0;
    const r = await call(
      `/${ownId(c.id)}${sending ? '' : `?since=${Math.max(0, c.rev)}`}`,
      sending ? 'POST' : 'GET',
      sending ? { since: c.rev, changes: todo.map(({ row, cell, is, ...x }) => x), log } : undefined,
    );
    c.busy = false;
    const arrived = r.ok && Array.isArray(r.rows);
    if (!arrived && (!([400, 413].includes(r.code) || r.cancelled) || !sending)) {
      // it may work later
      c.late =
        r.code === 0
          ? 'You’re offline.'
          : r.code === 401
            ? 'You’ve been signed out. Sign in again in another tab.'
            : 'Hetu isn’t answering.';
      c.view?.draw();
      return later(c);
    }
    c.late = '';
    c.todo.splice(0, todo.length);
    for (const x of log) c.log.delete(x.n);
    if (!arrived) c.bad = r.error || 'That couldn’t be saved.';
    else {
      take(c, r);
      for (const no of r.no || []) {
        const x = no.i === 'log' ? null : todo[no.i];
        if (x?.cell && 'now' in no) c.view?.clash(x, no.now);
        else c.bad = x ? no.error : `A change that came by a cord wasn’t kept. ${no.error}`;
      }
      if (c.first) starting.begin(c);
    }
    fresh(c);
    if (c.todo.length || c.log.size || c.look) sync(c);
  }
  const starting = makeStart({ cardOf, shown, sync, newId });
  /** Make a change here, and send it. */
  function make(c, ...changes) {
    c.todo.push(...changes);
    c.bad = '';
    fresh(c);
    sync(c);
  }
  /** They change something: it's a step to take back. Answers the step's n. */
  function edit(c, change) {
    const before = shown(c);
    make(c, change);
    const n = newId('n'),
      { was, now, says } = wayBack(before, shown(c), change);
    wrote(c.id, 'rows', [was], [now], says, { whole: true, about: { n } });
    return n;
  }
  /** Take a step back, or do it again, while what it changed is still as it left it. */
  async function rewrite(id, step) {
    const c = cardOf(id);
    if (c.rev < 0) await sync(c);
    if (c.rev < 0) return { error: c.late || 'The rows aren’t here yet.' };
    if (!step.was.every((x) => stillFits(shown(c), x))) return { changed: true };
    c.undo = c.undo.filter((x) => x.n !== step.n); // the card's own button has nothing more to bring back
    make(c, ...step.was);
    return { now: { ...step, was: step.now, now: step.was } };
  }

  // ---------- what the desk asks ----------
  /** now: each card's count on the server. Ask for the rows of those that changed. */
  function versions(now = {}) {
    for (const c of cards.values()) if (c.rev >= 0 && !c.busy && (now[ownId(c.id)] ?? 0) !== c.rev) sync(c);
  }
  /** A card's text for an outlet, undefined until its rows are here. */
  function textOf(id, outlet) {
    const c = cards.get(id);
    if (!c || c.rev < 0) return undefined;
    if (!c.out) {
      const { columns, rows } = shown(c),
        all = inOrder(rows);
      c.out = { rows: asJson(columns, all), table: asTable(columns, all) };
    }
    return c.out[outlet] ?? '';
  }
  /** What the cords bring a card: [{ id, text }], one for each. Each change in it is made once; the server knows which it had. */
  function bring(id, parts) {
    const c = cards.get(id);
    if (!c) return;
    const news = parts.filter((x) => x.text?.trim() && c.texts.get(x.id) !== x.text);
    if (!news.length) return;
    const at = Date.now();
    c.times = c.times.filter((t) => t > at - 60_000);
    if (c.times.length >= A_MINUTE) {
      c.bad = 'Changes come in faster than one a second, so it waits a moment. Two cards may be answering each other.';
      c.view?.draw();
      clearTimeout(c.rest);
      c.rest = setTimeout(
        () => {
          c.bad = '';
          c.view?.draw();
          changed();
        },
        c.times[0] + 60_500 - at,
      );
      return;
    }
    let any = false,
      said = '';
    for (const x of news) {
      c.texts.set(x.id, x.text);
      const { log, problem } = logOf(x.text);
      if (problem) {
        c.bad = problem;
        c.view?.draw();
        continue;
      }
      let big = false;
      for (const change of log)
        if (!c.seen.has(change.n)) {
          c.seen.add(change.n);
          if (bytesOf(change) > MOST_BYTES) big = true;
          else {
            c.log.set(change.n, change);
            any = true;
          }
        }
      if (big) said = 'A change that came by a cord is too long, so it wasn’t kept.';
    }
    if (any || said) {
      c.times.push(at);
      c.bad = said;
      c.view?.draw();
    }
    if (any) sync(c);
  }
  /** Forget the cards that aren't on the open board, once what they had to send is sent. */
  function keep(ids) {
    for (const c of cards.values())
      if (!ids.has(c.id)) {
        c.view = null;
        if (!c.todo.length && !c.log.size) {
          clearTimeout(c.timer);
          clearTimeout(c.rest);
          cards.delete(c.id);
        } else
          sync(c).then(() => {
            if (!pane(c.id) && !c.todo.length && !c.log.size) cards.delete(c.id);
          });
      }
  }
  addEventListener('online', () => {
    for (const c of cards.values()) sync(c);
  });
  addEventListener('beforeunload', (e) => {
    if ([...cards.values()].some((c) => c.todo.length)) e.preventDefault();
  });

  // ---------- the card ----------
  function view(p) {
    const c = cardOf(p.id),
      typing = { onkeydown: (e) => e.stopPropagation() }; // the desk has keys of its own
    const add = el('input', {
      'aria-label': 'Add a row',
      placeholder: 'Add a row',
      maxlength: MAX_VALUE,
      enterkeyhint: 'done',
      autocomplete: 'off',
      ...typing,
    });
    const form = el(
      'form',
      {
        class: 'records-add',
        onsubmit: (e) => {
          e.preventDefault();
          const first = shown(c).columns[0],
            text = first && clean(add.value, 'text');
          if (!text) return;
          add.value = '';
          edit(c, { put: newId('r'), vals: { [first.id]: text }, fresh: true });
          grid.scrollTop = shown(c).newest ? 0 : grid.scrollHeight;
        },
      },
      add,
    );
    const head = el('div', { class: 'records-row records-head', hidden: true }),
      list = el('div', { class: 'records-rows', role: 'list' });
    const grid = el('div', { class: 'records-grid', hidden: true }, head, list);
    const nothing = el('p', { class: 'card-empty' }),
      closed = el('div', { class: 'records-closed' });
    const empty = el('div', { class: 'card-answer', hidden: true }, nothing, closed);
    const bad = el('p', { class: 'card-said bad', role: 'status' });
    const count = el('b', {}, '–'),
      unit = el('span', {}, 'rows'),
      figure = el('p', { class: 'card-figure', role: 'status' }, count, unit);
    const undo = iconButton(
      'undo',
      'Bring back what was deleted',
      () => {
        const last = c.undo.pop();
        if (last) {
          make(c, last.change);
          unwrote(last.n);
        }
      },
      { disabled: true },
    );
    // Only how they're shown: what goes out by the cords keeps its order.
    const order = orderButton(iconButton, () => {
      edit(c, { newest: !shown(c).newest });
      grid.scrollTop = 0;
    });
    const more = el('div', { class: 'card-more records-more', hidden: true });
    const tune = iconButton(
      'tune',
      'Name and columns',
      () => {
        more.hidden = !more.hidden;
        tune.setAttribute('aria-expanded', String(!more.hidden));
        if (!more.hidden) drawMore();
      },
      { 'aria-expanded': 'false' },
    );
    const tip = `tip-${p.id}`,
      info = el(
        'span',
        { class: 'card-info' },
        iconButton('info', 'About', null, { 'aria-expanded': 'false', 'aria-describedby': tip }),
        el(
          'span',
          { class: 'card-tip', id: tip, role: 'tooltip' },
          'Kept on Hetu’s server, the same on every page you have open. Plugged into a note, its Table shows the rows there. Closed by mistake? It’s in the board’s closed cards, with its rows.',
        ),
      );
    const root = el(
      'div',
      { class: 'card-root records-card' },
      el('div', { class: 'card-look records-look' }, form, el('div', { class: 'card-swap' }, grid, empty)),
      bad,
      more,
      el('div', { class: 'card-bar' }, figure, undo, order.button, tune, info),
    );

    const nodes = new Map(); // row id → { node, cells: Map(column id → input), drop }
    let layout = '';
    /** Save one value. was: what stood there before, so a change made elsewhere meanwhile isn't written over unseen. */
    function save(input) {
      const { row, column } = input.at,
        r = shown(c).rows.get(row),
        kind = column.kind;
      if (!r) return;
      const to = kind === 'tick' ? input.checked : clean(input.value, 'text'),
        was = input.now ?? valueOf(r, column);
      delete input.now;
      input.removeAttribute('aria-invalid');
      if (to === was) {
        if (kind !== 'tick') input.value = to;
        return;
      }
      edit(c, { put: row, vals: { [column.id]: to }, was: { [column.id]: was }, cell: true });
    }
    function revert(input) {
      delete input.now;
      input.removeAttribute('aria-invalid');
      c.bad = '';
      draw(true);
    }
    function cell(row, column) {
      const input =
        column.kind === 'tick'
          ? el('input', { type: 'checkbox', onchange: () => save(input) })
          : el('input', {
              maxlength: MAX_VALUE,
              autocomplete: 'off',
              onchange: () => save(input),
              onfocus: () => {
                input.now ??= input.value;
              },
              onblur: () => {
                if (!input.hasAttribute('aria-invalid') && input.value === input.now) {
                  delete input.now;
                  draw();
                }
              },
              onkeydown: (e) => {
                e.stopPropagation();
                if (e.key === 'Enter' && !e.isComposing) {
                  e.preventDefault();
                  save(input);
                  const ids = [...nodes.keys()],
                    next = nodes.get(ids[ids.indexOf(row) + (e.shiftKey ? -1 : 1)]);
                  (next?.cells.get(column.id) || add).focus();
                }
                if (e.key === 'Escape') {
                  revert(input);
                  input.blur();
                }
              },
            });
      input.at = { row, column };
      return input;
    }
    function rowEl(row, columns) {
      const cells = new Map(columns.map((x) => [x.id, cell(row, x)]));
      const drop = iconButton('trash', 'Delete this row', () => {
        const r = shown(c).rows.get(row);
        if (!r) return;
        const ids = [...nodes.keys()],
          next = nodes.get(ids[ids.indexOf(row) + 1]) || nodes.get(ids[ids.indexOf(row) - 1]);
        const n = edit(c, { drop: row });
        c.undo.push({ n, change: { back: row, row: r } });
        c.view?.draw();
        (next?.drop || add).focus({ preventScroll: true });
      });
      return {
        cells,
        drop,
        node: el(
          'div',
          { class: 'records-row', role: 'listitem' },
          [...cells.values()].map((i) => el('label', { class: i.type === 'checkbox' ? 'records-tick' : null }, i)),
          drop,
        ),
      };
    }
    /** Bring the page to what the card holds, without touching a field someone is typing in. force: that one too. */
    function draw(force = false) {
      const { columns, rows, newest } = shown(c),
        all = inOrder(rows),
        known = c.rev >= 0;
      if (newest) all.reverse();
      order.set(newest);
      order.button.disabled = !known;
      const now = JSON.stringify(columns.map((x) => [x.id, x.kind]));
      if (now !== layout) {
        layout = now;
        nodes.clear();
        list.replaceChildren();
        grid.style.setProperty(
          '--cols',
          `${columns.map((x) => (x.kind === 'tick' ? 'minmax(3.5rem, max-content)' : 'minmax(5.5rem, 1fr)')).join(' ')} var(--button)`,
        );
      }
      head.hidden = columns.length < 2;
      fill(
        head,
        columns.map((x) => el('span', { class: x.kind === 'tick' ? 'records-tick' : null, title: x.name }, x.name)),
        el('span'),
      );
      for (const [id, x] of nodes)
        if (!rows.has(id)) {
          x.node.remove();
          nodes.delete(id);
        }
      let at = list.firstChild;
      for (const r of all) {
        let x = nodes.get(r.id);
        if (!x) {
          x = rowEl(r.id, columns);
          nodes.set(r.id, x);
        }
        if (x.node === at) at = at.nextSibling;
        else list.insertBefore(x.node, at);
        const about = String(valueOf(r, columns[0]) || 'a row').slice(0, 60);
        for (const column of columns) {
          const input = x.cells.get(column.id),
            v = valueOf(r, column),
            label = `${column.name}, ${about}`;
          input.at.column = column;
          if (input.getAttribute('aria-label') !== label) input.setAttribute('aria-label', label);
          if (column.kind === 'tick') input.checked = v;
          else if ((force || input.now === undefined) && input.value !== v) {
            input.value = v;
            input.title = v.length > 24 ? v : '';
          }
        }
      }
      if (nodes.size > 1 && [...nodes.keys()].some((id, i) => id !== all[i]?.id)) {
        const old = new Map(nodes);
        nodes.clear();
        for (const r of all) nodes.set(r.id, old.get(r.id));
      }
      grid.hidden = !all.length;
      empty.hidden = !!all.length;
      nothing.textContent = known
        ? 'Nothing here yet. Add a row above, or plug in a card that sends some.'
        : c.late
          ? ''
          : 'Getting the rows…';
      nothing.setAttribute('aria-busy', String(!known && !c.late));
      if (all.length) {
        fill(closed);
        closed.classList.remove('listed');
        nothing.hidden = false;
      } else if (known && !c.asked) {
        c.asked = true;
        offer();
      }
      add.disabled = !known;
      count.textContent = known ? all.length.toLocaleString() : '–';
      unit.textContent = all.length === 1 ? 'row' : 'rows';
      undo.disabled = !c.undo.length;
      const waits = c.todo.length + c.log.size,
        said = c.late
          ? `${c.late} ${waits ? `${waits === 1 ? 'One change waits' : `${waits} changes wait`} on this page and will be saved after.` : 'It’ll try again.'}`
          : c.bad;
      if (bad.textContent !== said) bad.textContent = said;
      if (!more.hidden && !more.contains(document.activeElement)) drawMore();
    }
    /** Someone changed the value they were changing: both are shown, and they say which it is. */
    function clash(x, value) {
      const [column] = Object.keys(x.vals),
        input = nodes.get(x.put)?.cells.get(column);
      if (!input) return;
      if (input.type === 'checkbox') return; // it shows how it is now, and a tick is quickly done again
      input.value = x.vals[column];
      input.now = value;
      input.setAttribute('aria-invalid', 'true');
      c.bad = `Changed meanwhile on another page, to “${String(value).slice(0, 60)}”. Press Enter in the field to save yours, or Escape to keep that.`;
    }
    /** Rows of tables that were deleted can go on in this one. They're another table's, so the card says only that there are some until it's asked. */
    async function offer() {
      const r = await call('');
      if (!r.ok || shown(c).rows.size) return;
      const some = (r.closed || []).filter((x) => x.card !== ownId(p.id));
      if (some.length) quiet(some);
      else fill(closed);
    }
    function quiet(some) {
      nothing.hidden = false;
      closed.classList.remove('listed');
      fill(
        closed,
        el(
          'button',
          {
            type: 'button',
            onclick: () => {
              drawLeft(some);
              closed.querySelector('button')?.focus();
            },
          },
          h.icon('undo'),
          el('span', {}, 'Rows of deleted tables…'),
        ),
      );
    }
    function drawLeft(some) {
      const count = (n) => `${n} ${n === 1 ? 'row' : 'rows'}`,
        day = (at) => new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' });
      nothing.hidden = true;
      closed.classList.add('listed');
      fill(
        closed,
        some.map((x) => {
          const said =
            x.kind === 'fed' ? 'Filled by a private card' : x.kind ? `A ${x.kind} table` : x.first || 'No names';
          return el(
            'button',
            {
              type: 'button',
              title: `Put ${count(x.rows)} in this card: ${said}. Off its board since ${day(x.at)}.`,
              onclick: async (e) => {
                const b = e.currentTarget;
                b.setAttribute('aria-busy', 'true');
                const got = await call(`/${ownId(p.id)}/take`, 'POST', { from: x.card });
                b.removeAttribute('aria-busy');
                if (!got.ok) {
                  c.bad = got.error || 'That didn’t work. Try again.';
                  return draw();
                }
                take(c, got);
                fresh(c);
              },
            },
            h.icon('undo'),
            el('span', {}, said),
            el('small', {}, count(x.rows)),
          );
        }),
      );
      closed.append(
        el(
          'button',
          {
            type: 'button',
            class: 'plain',
            onclick: () => {
              quiet(some);
              closed.querySelector('button')?.focus();
            },
          },
          'Hide these',
        ),
      );
    }
    const kept = el('div', { class: 'records-closed' });
    /** The copies made before new code could change the rows (made.js), each with a button that puts it back. */
    async function drawKept() {
      const r = await call(`/${ownId(p.id)}/copies`),
        when = (at) =>
          new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      if (!r.ok) {
        kept.asked = false;
        return;
      }
      fill(
        kept,
        r.copies.map((x) =>
          el(
            'button',
            {
              type: 'button',
              title: `${x.why}, ${when(x.at)}. The rows as they are now are kept as a copy too.`,
              onclick: async (e) => {
                const b = e.currentTarget;
                b.setAttribute('aria-busy', 'true');
                const got = await call(`/${ownId(p.id)}/copies`, 'POST', { copy: x.id });
                b.removeAttribute('aria-busy');
                if (!got.ok) {
                  c.bad = got.error || 'That didn’t work. Try again.';
                  return draw();
                }
                c.undo.length = 0;
                take(c, got);
                fresh(c);
                drawKept();
              },
            },
            h.icon('undo'),
            el('span', {}, `Put back ${x.n} ${x.n === 1 ? 'row' : 'rows'} from ${when(x.at)}: ${x.why}`),
          ),
        ),
      );
    }
    function drawMore() {
      const { columns } = shown(c);
      const title = el('input', {
        value: pane(p.id)?.title || '',
        placeholder: 'Records',
        maxlength: 60,
        ...typing,
        onchange: () => name(p.id, title.value.trim()),
      });
      const text = el('input', {
          'aria-label': 'A new column’s name',
          placeholder: 'New column',
          maxlength: MAX_NAME,
          ...typing,
        }),
        kind = el(
          'select',
          { 'aria-label': 'What it holds' },
          el('option', { value: 'text' }, 'Text'),
          el('option', { value: 'tick' }, 'Tick'),
        );
      fill(
        more,
        el('label', { class: 'records-name' }, el('span', {}, 'Card name'), title),
        el(
          'div',
          { class: 'records-columns' },
          columns.map((x, i) => {
            const input = el('input', {
              value: x.name,
              'aria-label': `Column ${i + 1}`,
              maxlength: MAX_NAME,
              ...typing,
              onchange: () => {
                if (input.value.trim() && input.value.trim() !== x.name)
                  edit(c, { column: { id: x.id, name: input.value.trim() } });
                else input.value = x.name;
              },
            });
            return el(
              'div',
              {},
              input,
              el('small', {}, x.kind === 'tick' ? 'Tick' : 'Text'),
              iconButton(
                'trash',
                `Delete the column ${x.name}`,
                () => {
                  const n = edit(c, { column: { id: x.id, gone: true } });
                  c.undo.push({ n, change: { column: x } });
                  c.view?.draw();
                  drawMore();
                },
                { disabled: i === 0, title: i === 0 ? 'The first column stays' : `Delete the column ${x.name}` },
              ),
            );
          }),
          el(
            'form',
            {
              onsubmit: (e) => {
                e.preventDefault();
                const t = text.value.trim();
                if (!t) return text.focus();
                edit(c, { column: { id: newId('f'), name: t, kind: kind.value } });
                drawMore();
                more.querySelector('form input').focus();
              },
            },
            text,
            kind,
            el(
              'button',
              { class: 'icon', type: 'submit', 'aria-label': 'Add this column', title: 'Add this column' },
              h.icon('plus'),
            ),
          ),
        ),
        kept,
      );
      if (!kept.asked) {
        kept.asked = true;
        drawKept();
      }
    }
    c.view = { draw, clash };
    c.asked = false;
    draw();
    sync(c);
    return root;
  }

  return { view, versions, textOf, bring, keep, rewrite, start: starting.start };
}
