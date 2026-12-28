// The security check in the Routines window (routines.js): what the server found by fixed rules (src/agents/security-check.js), most serious first, and when it looks. Names
// and lines of code in it are other people's words, so they're only ever shown as text. Nothing is ticked at first: what's ended has to be set up again.
import { api } from '../shared/api.js';
import { icon as anyIcon } from '../shared/icons.js';

const AT = '/desk/api/security-check',
  HOLD = 600; // ms after the list was drawn in which a press was meant for what stood there before
const DAY = 86_400_000;
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

async function ask(body) {
  try {
    const r = await api(
      AT,
      body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline. Try again when you’re back.' };
  }
}
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const and = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);
/** A date, with its year once that isn't this one. */
const date = (at, now = Date.now()) =>
  new Date(at).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(now - at > 300 * DAY ? { year: 'numeric' } : {}),
  });
/** What was looked through, in a line, and what this can't look at. */
export function coverage(c) {
  const read = [
    c.read.cards ? count(c.read.cards, 'card') : '',
    c.read.apps ? count(c.read.apps, 'connected app') : '',
    'keys',
    'computers',
  ].filter(Boolean);
  return {
    did: `Looked through ${and(read)}.${c.read.parts ? ` ${count(c.read.parts, 'card’s code was', 'cards’ code was')} too long and read only in part.` : ''}`,
    not: 'Not checked: the programs on your computers, mods, what you put on a website, and what apps do with what they’re sent.',
    missed: c.missed.length ? `Couldn’t be checked this time: ${and(c.missed)}.` : '',
  };
}

/** desk: el, fill, toCard(id), settings(page), app(id). at: { page, parts, hear, back(), listed(): the list at the left is drawn anew, close(), OFTEN, when }. */
export function makeCheckPage(desk, { page, parts, hear, back, listed, close, OFTEN, when }) {
  const { el, fill } = desk,
    ticked = new Set();
  let check = null,
    setting = false, // the page with when it looks
    busy = false,
    note = '',
    since = 0;
  const found = () => check?.found || [];
  /** What the list at the left says of it. */
  const line = () =>
    check.on
      ? 'Looking now'
      : found().length
        ? `${count(found().length, 'thing')} to look at`
        : check.live
          ? when(check.next)
          : 'Off';
  async function load() {
    const r = await ask();
    if (!r.ok || JSON.stringify(r.check) === JSON.stringify(check)) return false;
    check = r.check;
    return true;
  }
  async function send(body) {
    if (busy) return null;
    busy = true;
    for (const b of page.querySelectorAll('button, input')) b.disabled = true;
    const r = await ask(body);
    busy = false;
    if (r.ok) check = r.check;
    note = r.ok ? '' : r.error || 'That didn’t work. Try again.';
    if (!page.isConnected) return null;
    listed();
    draw();
    return r.ok ? r : null;
  }
  const some = (f) =>
    found()
      .filter(f)
      .map(({ id, stamp }) => ({ id, stamp }));
  /** Where Open leads. */
  function open(to) {
    close();
    if (to.card) desk.toCard(to.card);
    else if (to.app) desk.app(to.app);
    else desk.settings(to.settings);
  }

  // ---------- what was found ----------
  function row(f, changed) {
    const box = el('input', {
      type: 'checkbox',
      checked: ticked.has(f.id),
      'aria-label': f.name,
      onchange: () => {
        if (box.checked) ticked.add(f.id);
        else ticked.delete(f.id);
        changed();
      },
    });
    const says = `${f.says.map((s) => s.replace(/\.$/, '')).join('. ')}${f.since ? `${f.says.length ? (/since$/.test(f.says.at(-1)) ? ' ' : '. Since ') : 'Since '}${date(f.since)}` : ''}`;
    return el(
      'li',
      { class: 'found' },
      el(
        'label',
        {},
        box,
        el('span', { class: 'routine-mark' }, anyIcon(f.icon)),
        el('span', { class: 'found-words' }, el('b', {}, f.name), el('small', {}, says)),
      ),
      f.to
        ? el(
            'button',
            { type: 'button', class: 'plain', 'aria-label': `Open ${f.name}`, onclick: () => open(f.to) },
            'Open',
          )
        : f.shut
          ? el('small', { class: 'found-shut' }, 'On a closed board')
          : null,
      f.lines
        ? el(
            'ol',
            { class: 'found-code' },
            f.lines.map((l) => el('li', {}, el('span', {}, String(l.n)), el('code', {}, l.text))),
          )
        : null,
    );
  }
  function drawFound() {
    const list = found(),
      c = check.found ? coverage(check) : null,
      usual = el('small', {}),
      { node, say } = parts.line(usual),
      under = el('div', { class: 'win-foot' });
    for (const id of ticked) if (!list.some((f) => f.id === id)) ticked.delete(id);
    const press = (go) => () => performance.now() - since > HOLD && !busy && go();
    function foot() {
      const on = list.filter((f) => ticked.has(f.id)),
        ends = on.filter((f) => f.end);
      fill(
        under,
        parts.words('When', () => ((setting = true), draw()), { class: 'plain routine-to' }),
        node,
        on.length
          ? parts.words(
              `Leave ${on.length} as is`,
              press(
                async () => (await send({ do: 'leave', some: some((f) => ticked.has(f.id)) })) && hear('Left as is'),
              ),
            )
          : check.on
            ? null
            : parts.words('Check now', () => send({ do: 'now' })),
        ends.length
          ? el(
              'button',
              {
                type: 'button',
                class: 'card-go',
                onclick: press(async () => {
                  const r = await send({ do: 'end', some: some((f) => f.end && ticked.has(f.id)) });
                  if (!r) return;
                  hear(`${r.ended} ended`);
                  if (r.not.length) {
                    note = `Not ended, since it changed: ${and(r.not)}`;
                    draw();
                  }
                }),
              },
              `End ${ends.length}`,
            )
          : null,
      );
    }
    const part = (name, rows) =>
      rows.length
        ? el(
            'section',
            {},
            el('h4', {}, name),
            el(
              'ul',
              {},
              rows.map((f) => row(f, foot)),
            ),
          )
        : null;
    const head = check.on
      ? 'Looking now'
      : !c
        ? 'Security check'
        : list.length
          ? `${count(list.length + (check.more || 0), 'thing')} to look at`
          : 'Nothing found in what was checked';
    const top = page.querySelector('.win-rows')?.scrollTop || 0;
    fill(
      page,
      el(
        'div',
        { class: 'win-rows' },
        el(
          'div',
          { class: 'routine-head' },
          back(),
          el('h3', {}, head),
          check.at && !check.on ? el('small', {}, when(check.at)) : null,
        ),
        c
          ? el('p', { class: 'win-note found-note' }, `${c.did} ${c.not}`)
          : el(
              'p',
              { class: 'win-note' },
              'Hetu looks through your cards’ code, connected apps, keys and computers by fixed rules, without an AI. It changes nothing by itself.',
            ),
        c?.missed ? el('p', { class: 'win-note bad' }, c.missed) : null,
        el(
          'div',
          { class: 'routine-set found-set' },
          part(
            'Worth a look',
            list.filter((f) => !f.end),
          ),
          part(
            'You can end',
            list.filter((f) => f.end),
          ),
          check.more ? el('p', { class: 'win-note' }, `And ${check.more} more, once these are done.`) : null,
          check.left.length
            ? el(
                'details',
                { class: 'found-left' },
                el('summary', {}, `Left as is: ${check.left.length}`),
                el(
                  'ul',
                  {},
                  check.left.map((x) =>
                    el(
                      'li',
                      {},
                      el('span', {}, x.name),
                      parts.words('Show again', () => send({ do: 'again', id: x.id }), {
                        class: 'plain',
                        'aria-label': `Show ${x.name} again`,
                      }),
                    ),
                  ),
                ),
              )
            : null,
        ),
      ),
      under,
    );
    page.querySelector('.win-rows').scrollTop = top;
    foot();
    if (note) say(note, { bad: true });
    note = '';
    if (check.seen === false && !check.on) void ask({ do: 'seen' }).then((r) => r.ok && (check = r.check));
  }

  // ---------- when it looks ----------
  function drawWhen() {
    const often = el(
        'select',
        { 'aria-label': 'How often' },
        Object.entries(OFTEN).map(([value, text]) => el('option', { value, selected: value === check.often }, text)),
      ),
      time = el('input', { type: 'time', required: true, 'aria-label': 'Time' }),
      usual = el('small', {}, check.live ? `Next: ${when(check.next)}` : 'It’s off'),
      { node, say } = parts.line(usual);
    time.value = check.time;
    const save = async (live) => {
      setting = false;
      if (!(await send({ do: 'when', often: often.value, time: time.value, tz: HERE, live }))) setting = true;
    };
    fill(
      page,
      el(
        'div',
        { class: 'win-rows' },
        el('div', { class: 'routine-head' }, back(), el('h3', {}, 'Security check')),
        el(
          'p',
          { class: 'win-note' },
          'Hetu looks through your cards’ code, connected apps, keys and computers by fixed rules, without an AI. It changes nothing by itself.',
        ),
        el(
          'div',
          { class: 'routine-fields set-form' },
          el(
            'div',
            { class: 'routine-field' },
            el('span', {}, 'When'),
            el('div', { class: 'routine-when' }, often, time),
          ),
        ),
      ),
      el(
        'div',
        { class: 'win-foot' },
        parts.words('What it found', () => ((setting = false), draw()), { class: 'plain routine-to' }),
        node,
        check.live ? parts.words('Turn off', () => save(false)) : null,
        el('button', { type: 'button', class: 'card-go', onclick: () => save(true) }, check.live ? 'Save' : 'Turn on'),
      ),
    );
    if (note) say(note, { bad: true });
    note = '';
  }
  function draw() {
    since = performance.now();
    if (setting) drawWhen();
    else drawFound();
  }
  return {
    load,
    draw,
    line,
    there: () => !!check,
    asks: () => !!check && !!found().length && check.seen === false,
  };
}
