// A board as a file (src/boards/boardfile.js): the popup that shows what goes in one, and the popup that shows what's in someone
// else's and sets it up here. Both are one frame: the board drawn small over a list of what it holds, what's chosen beside
// it, and at the bottom what's in the way, if anything, and the one button.
import { limitsOf, minus, saysEnds } from '../cards/number-rules.js';
import { icon } from '../shared/icons.js';
import { boardMap, drawing } from './map.js';
import { coverOf } from './folder.js';
import { portsSaid } from '../cords/patch.js';
import { calledWith } from '../cards/dress.js';
import { isPlace } from '../cards/source-rules.js';
import { choose } from './file-up.js';
import { labelRows, packLabels } from '../shelf/pack-labels.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const endsSet = (c) => c.low !== undefined || c.high !== undefined;
export const call = async (path, method = 'GET', body) => {
  const raw = body instanceof Blob;
  try {
    const r = await fetch(`/desk/api${path}`, {
      method,
      headers: body && !raw ? { 'content-type': 'application/json' } : {},
      body: raw ? body : body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    return {
      ...j,
      ok: r.ok,
      status: r.status,
      error: r.ok
        ? ''
        : r.status === 413
          ? 'That file is too big to be a board.'
          : j.error || 'That didn’t work. Try again in a moment.',
    };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const BUSY = {
  skip: 'Skipped while the last run is going',
  replace: 'Takes the place of the last run',
  beside: 'Runs beside the last one',
};
const every = (n) => (n % 60 ? `Every ${n} minutes` : n === 60 ? 'Every hour' : `Every ${n / 60} hours`);
const OUT = { into: 'the file', place: 'Left for them to choose' };
export const joined = (lines) => (lines || []).join('\n');
/** What's the same in both, and in the one that copies a board to Work (work-copy.js). words: of what's ticked, and of a place that's left empty. h: { el, fill, iconButton }; dress(card, code) → { icon, accent }; label(app): an app's or a type's name. */
export function frame(h, { doc, title, label, dress, notes, include = null, first, go, more = [], words = OUT }) {
  const { el, fill, iconButton } = h;
  const codes = new Map(doc.code.map((a) => [a.id, a])),
    names = new Map(doc.boards.map((b) => [b.id, b.name]));
  const plainOf = (c) =>
    isPlace(c)
      ? label(c.app)
      : c.kind === 'made'
        ? codes.get(c.code).name
        : ['ai', 'paint'].includes(c.kind)
          ? c.prompt?.find((l) => l.trim())?.trim() || label(c.kind)
          : ['folder', 'records', 'loop'].includes(c.kind)
            ? c.title || label(c.kind)
            : c.kind === 'chain' && c.board
              ? names.get(c.board)
              : label(c.kind);
  const nameOf = (c) => calledWith({ app: c.kind, name: c.name }, plainOf(c)); // with the name somebody gave that card
  const under = (c) =>
    ['ai', 'paint', 'made', 'folder', 'records', 'chain', 'loop'].includes(c.kind) && nameOf(c) !== label(c.kind)
      ? label(c.kind)
      : isPlace(c)
        ? c.hint || (include ? words.place : 'Yours to choose')
        : '';
  const look = (c) => dress(c, codes.get(c.code));
  const badge = (c) => {
    const { icon: i, accent } = look(c);
    return el('span', { class: 'badge', style: { '--accent': accent } }, icon(i));
  };

  const dialog = el('dialog', { class: 'connect settings share', 'aria-labelledby': 'share-title' });
  const map = el('div', { class: 'share-map' }),
    list = el('ul', { class: 'share-list' }),
    page = el('div', { class: 'share-page', tabindex: '-1' });
  const said = el('p', { class: 'said', role: 'status' }),
    button = el('button', { type: 'button', class: 'save', onclick: () => go.press() }, go.label);
  const rows = new Map(),
    boxes = new Map();
  let chosen = '',
    drawn = '';

  /** The board, small. A card folded away shows as the folder it's in. */
  function draw(b) {
    drawn = b.id;
    boxes.clear();
    const layout = {
      panes: b.cards.map((c) => ({
        ...c,
        app: isPlace(c) ? c.app : c.kind,
        empty: isPlace(c),
        ports: codes.has(c.code) ? { in: codes.get(c.code).inlets, out: codes.get(c.code).outlets } : undefined,
      })),
      cables: b.cords,
    };
    const cards = new Map(b.cards.map((c) => [c.id, c])),
      panes = new Map(layout.panes.map((p) => [p.id, p])),
      stands = (id) => coverOf(layout, panes.get(id)) || panes.get(id);
    const svg = boardMap(
      drawing(layout, (p) => ({ title: nameOf(cards.get(p.id)), ...look(cards.get(p.id)) })),
      `The board “${b.name}”: ${b.cards.length} cards`,
    );
    for (const g of svg.querySelectorAll('[data-id]')) g.addEventListener('click', () => choose(g.dataset.id));
    for (const p of layout.panes) boxes.set(p.id, svg.querySelector(`[data-id="${stands(p.id).id}"]`));
    fill(map, svg);
  }
  /** Marks on the list and the drawing: what's chosen, left out, or to be looked at. */
  function marks() {
    for (const [id, r] of rows) {
      const n = notes[id === 'first' ? 'file' : id],
        out = !!include && r.card && !include.has(id);
      r.press.setAttribute('aria-current', String(id === chosen));
      r.root.classList.toggle('out', out);
      r.flag.hidden = out || !(n?.stop || n?.looks.length);
      r.flag.classList.toggle('bad', !!n?.stop);
      r.flag.title = n?.stop || 'Something to look at';
      if (boxes.get(id)?.dataset.id === id) boxes.get(id).classList.toggle('out', out);
    }
    for (const g of map.querySelectorAll('[data-id]')) g.classList.toggle('chosen', g === boxes.get(chosen));
  }
  function choose(id, focus = false) {
    const r = rows.get(id);
    if (!r) return;
    chosen = id;
    if (r.board && r.board.id !== drawn) draw(r.board);
    fill(page, r.show().flat(3));
    page.scrollTop = 0;
    marks();
    r.root.scrollIntoView({ block: 'nearest' });
    if (focus) r.press.focus();
  }
  function row(id, { name, small = '', mark, show, card = null, board = null }) {
    const flag = el(
      'span',
      { class: 'share-flag', hidden: true, role: 'img', 'aria-label': 'Something to look at' },
      icon('flag'),
    );
    const press = el(
      'button',
      { type: 'button', class: 'share-row', onclick: () => choose(id) },
      mark,
      el('span', { class: 'share-name' }, el('b', {}, name), small ? el('small', {}, small) : null),
      flag,
    );
    const tick =
      include && card
        ? el('input', {
            type: 'checkbox',
            checked: include.has(id) || null,
            'aria-label': `Put “${name}” in ${words.into}`,
            title: `In ${words.into}`,
            onchange: (e) => {
              if (e.target.checked) include.add(id);
              else include.delete(id);
              marks();
              if (chosen === id) choose(id);
              go.changed?.();
            },
          })
        : null;
    const root = el('li', {}, press, tick);
    rows.set(id, { root, press, flag, show, card, board });
    return root;
  }

  // ---------- one card, whole ----------
  const text = (name, t) =>
    el('div', { class: 'share-text' }, el('h4', {}, name), el('pre', { tabindex: '0', 'aria-label': name }, t));
  const fact = (name, value) => (value ? el('div', {}, el('dt', {}, name), el('dd', {}, value)) : null);
  function facts(c) {
    const a = codes.get(c.code);
    const on = doc.boards.find((b) => b.cards.includes(c)),
      into = c.folder && on.cards.find((x) => x.id === c.folder),
      lower = (into?.front || []).flatMap((r) => r.pieces).find((x) => x.sheet === c.id)?.card;
    return el(
      'dl',
      { class: 'share-facts' },
      fact(
        'Answered by',
        c.kind === 'ai' || ['claude', 'model'].includes(c.by)
          ? notes[c.id]?.mind
            ? 'Chosen by whoever installs it'
            : [{ openai: 'OpenAI', gemini: 'Gemini' }[c.who] || 'Claude', c.model].filter(Boolean).join(', ')
          : '',
      ),
      fact(
        'Made by',
        c.kind === 'paint'
          ? notes[c.id]?.mind
            ? 'Whoever installs it chooses'
            : [{ openai: 'OpenAI' }[c.who] || 'Gemini', c.model].filter(Boolean).join(', ')
          : '',
      ),
      c.kind === 'route'
        ? [
            fact('Asks', c.question || ''),
            ...c.ways.map((w, i) => fact(c.ways.length > 1 ? `Way ${i + 1}` : 'Looks for', w || 'Nothing yet')),
          ]
        : null,
      fact('Rounds at most', c.kind === 'loop' ? String(c.rounds) : ''),
      fact('Goes off', c.kind === 'timer' ? (c.daily ? `Every day at ${c.daily}` : every(c.every)) : ''),
      fact('If it’s still going', BUSY[c.busy]),
      fact('Waits for', c.watch && `A new ${c.watch}`),
      fact('Looks for', c.look),
      fact('Listens in', c.lang),
      fact('Filter', c.filter && `${c.filter.kind}, ${Math.round(c.filter.amount * 100)}%`),
      fact('Set to', c.value === undefined ? '' : endsSet(c) ? minus(c.value) : `${Math.round(c.value * 100)}%`),
      fact('Goes from', endsSet(c) ? saysEnds(limitsOf({ app: c.kind, ...c })) : ''),
      fact('Label', c.dial?.label),
      fact('Shape', c.shape),
      fact(
        'Limit',
        c.kind === 'usage'
          ? `${c.limit} ${{ cost: 'dollars', tokens: 'tokens', runs: 'runs', failed: 'failures' }[c.what] || c.what} a day`
          : '',
      ),
      fact('Runs', c.kind === 'chain' && c.board ? `The board “${names.get(c.board)}”` : ''),
      a
        ? [
            fact('Description', a.about),
            fact('Takes in', portsSaid(a.inlets)),
            fact('Gives out', portsSaid(a.outlets)),
            fact('Wants to ask', (a.services || []).join(', ')),
          ]
        : null,
      fact('In the stack', into && nameOf(into)),
      fact(
        'Lies on top of',
        lower && `${nameOf(on.cards.find((x) => x.id === lower) || c)}, see-through, while the stack is closed`,
      ),
    );
  }
  const warned = (n) =>
    !n
      ? null
      : [
          n.stop ? el('p', { class: 'share-look bad' }, icon('flag'), el('span', {}, n.stop)) : null,
          ...n.looks.map((l) =>
            el(
              'p',
              { class: 'share-look' },
              icon('flag'),
              el('span', {}, `${l.where} has ${l.what}: `, el('q', {}, l.at)),
            ),
          ),
        ];
  const one = (c, extra = null) => [
    el(
      'header',
      { class: 'share-head' },
      badge(c),
      el('h3', {}, nameOf(c)),
      el('small', {}, under(c) && !isPlace(c) ? under(c) : ''),
    ),
    warned(notes[c.id]),
    extra,
    facts(c),
    ['ai', 'paint'].includes(c.kind) ? text('Prompt', joined(c.prompt) || 'Nothing yet') : null,
    c.code && codes.get(c.code).howto ? text('How to use it', joined(codes.get(c.code).howto)) : null,
    c.saved ? text('What it comes with', c.saved) : null,
    c.code ? text('Code', joined(codes.get(c.code).code)) : null,
    ...(c.patch ? Object.entries(c.patch.files).map(([n, t]) => text(n, joined(t))) : []),
  ];

  function build(detail) {
    fill(
      list,
      row('first', { ...first }),
      doc.boards.flatMap((b) => [
        doc.boards.length > 1 ? el('li', { class: 'share-board' }, b.name) : null,
        ...b.cards.map((c) =>
          row(c.id, {
            name: nameOf(c),
            small: [c.private && 'Private', under(c)].filter(Boolean).join(' · '),
            mark: badge(c),
            show: () => one(c, detail(c)),
            card: c,
            board: b,
          }),
        ),
      ]),
      more.map(([id, r]) => row(id, r)),
    );
    draw(doc.boards[0]);
    choose('first');
  }
  // Up and down go through the list, as in a menu.
  list.addEventListener('keydown', (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key],
      all = [...rows.keys()];
    if (!by || !e.target.closest('.share-row')) return;
    e.preventDefault();
    choose(all[Math.max(0, Math.min(all.length - 1, all.indexOf(chosen) + by))], true);
  });
  dialog.append(
    el(
      'div',
      { class: 'share-body' },
      el(
        'header',
        {},
        el('h2', { id: 'share-title' }, title),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el('div', { class: 'share-main' }, el('div', { class: 'share-side' }, map, list), page),
      el('footer', {}, said, button),
    ),
  );
  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // the board's own keys stay out of it
  const say = (t, bad = false) => {
    said.textContent = t;
    said.classList.toggle('bad', bad);
  };
  return {
    dialog,
    page,
    button,
    say,
    build,
    choose,
    marks,
    nameOf,
    badge,
    codes,
    text,
    show(restore) {
      dialog.addEventListener('close', () => {
        fadeAway(dialog);
        if (restore?.isConnected) restore.focus({ preventScroll: true });
      });
      document.body.append(dialog);
      showWindow(dialog);
    },
  };
}
export const save = (name, text) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
};
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What stays behind, by kind of card, said where you'd wonder. */
const STAYS = {
  ai: 'Its answers stay with you.',
  made: 'Any key you let it use stays with you.',
  hook: 'Its address stays with you. Theirs gets a new one.',
  send: 'Its address stays with you. They give theirs one of their own.',
  api: 'Its address and what it sends go along, your key and your yes don’t.',
  job: 'Its goal stays with you. They write one of their own.',
  timer: 'It goes off at this hour where they are.',
  usage: 'What you used stays with you.',
  source: 'Nothing in it goes along. They choose one of their own.',
  records: 'Its rows and columns stay with you. Theirs starts empty.',
  pd: 'Sounds it plays from your computer stay there.',
};

/** Said of a private card (src/boards/boardfile-marks.js), where it goes out and where it comes in. */
const PRIVATE_OUT = 'Private here. Whoever gets this file can read it, and so can their AIs.',
  PRIVATE_IN = 'Private: none of your AIs read it here. You can change that on the card.';

/** Show what a board's file would hold, and save it. Answers an error in words, or ''. */
export async function openExport({ el, fill, iconButton, label, dress, board, restore }) {
  const at = `/boards/${encodeURIComponent(board.id)}/file`,
    r = await call(at);
  if (!r.ok) return r.error;
  const { doc, notes, skipped, saves } = r,
    all = doc.boards.flatMap((b) => b.cards),
    closed = all.filter((c) => c.private),
    include = new Set(all.filter((c) => !c.private).map((c) => c.id)); // a private one only when it's ticked
  // What custom cards saved goes along only for the ones ticked here. What's to be looked at in it counts from then on.
  const could = Object.keys(saves),
    saved = new Set(),
    bare = { ...notes };
  const take = (ids, on) => {
    for (const id of ids) {
      if (on) saved.add(id);
      else saved.delete(id);
      const n = bare[id] || { stop: '', looks: [] },
        s = on ? saves[id] : { stop: '', looks: [] };
      notes[id] = { ...n, stop: n.stop || s.stop, looks: [...n.looks, ...s.looks] };
    }
    f.marks();
    status();
  };
  const tick = (id, ids, name, again) =>
    el(
      'label',
      { class: 'share-tick' },
      el('input', {
        type: 'checkbox',
        checked: ids.every((x) => saved.has(x)) || null,
        onchange: (e) => {
          take(ids, e.target.checked);
          if (again) {
            f.choose(id);
            f.page.querySelector('.share-tick input')?.focus();
          }
        },
      }),
      el('span', {}, name),
    );
  const given = { name: doc.boards[0].name, about: '', by: '' },
    hints = Object.fromEntries(doc.boards.flatMap((b) => b.cards.filter((c) => c.hint).map((c) => [c.id, c.hint])));
  const body = () => ({
    stamp: r.stamp,
    leave: all.map((c) => c.id).filter((id) => !include.has(id)),
    private: closed.map((c) => c.id).filter((id) => include.has(id)),
    hints,
    saved: Object.fromEntries([...saved].filter((id) => include.has(id)).map((id) => [id, saves[id].stamp])),
    ...given,
  });
  const field = (key, name, { area = false, max, hint = '' } = {}) =>
    el(
      'label',
      { class: 'card-field' },
      el('span', {}, name),
      el(
        area ? 'textarea' : 'input',
        {
          value: given[key],
          maxlength: max,
          rows: area ? 3 : null,
          placeholder: hint,
          oninput: (e) => {
            given[key] = e.target.value;
          },
        },
        area ? given[key] : null,
      ),
    );
  const f = frame(
    { el, fill, iconButton },
    {
      doc,
      title: 'Export this board',
      label,
      dress,
      notes,
      include,
      first: {
        name: 'About this file',
        small: 'Its name, and what it’s for',
        mark: el('span', { class: 'badge quiet' }, icon('info')),
        show: () => [
          el('header', { class: 'share-head' }, el('h3', {}, 'About this file')),
          ...(notes.file
            ? [notes.file.stop, ...notes.file.looks.map((l) => `${l.where} has ${l.what}: ${l.at}`)]
                .filter(Boolean)
                .map((t) => el('p', { class: 'share-look' }, icon('flag'), el('span', {}, t)))
            : []),
          field('name', 'Name', { max: 60 }),
          field('about', 'What it’s for', { area: true, max: 600, hint: 'Optional' }),
          field('by', 'Made by', { max: 60, hint: 'Optional. Left empty, the file doesn’t say.' }),
          could.length
            ? el(
                'div',
                { class: 'card-field' },
                tick(
                  'first',
                  could,
                  `Take along what ${could.length === 1 ? 'its custom card' : `its ${could.length} custom cards`} saved`,
                ),
                el(
                  'p',
                  { class: 'quiet' },
                  'Without it, they start empty for whoever installs it. Each card shows what it saved, and can be ticked by itself.',
                ),
              )
            : null,
          el(
            'div',
            { class: 'share-two' },
            el(
              'div',
              {},
              el('h4', {}, 'In the file'),
              el(
                'ul',
                {},
                [
                  'Its cards, and where they sit',
                  'Their settings, and the cords',
                  'Prompts, and custom cards’ code',
                  'Its version, and tags that let a copy know where it’s from',
                ].map((t) => el('li', {}, icon('check'), t)),
              ),
            ),
            el(
              'div',
              {},
              el('h4', {}, 'Stays with you'),
              el(
                'ul',
                {},
                [
                  'Everything in your apps, notes and Records cards',
                  'Answers, past runs and usage',
                  'Keys, and webhook addresses',
                ].map((t) => el('li', {}, icon('close'), t)),
              ),
            ),
          ),
          closed.length
            ? el(
                'div',
                { class: 'share-text' },
                el('h4', {}, 'Private cards'),
                el(
                  'p',
                  { class: 'share-look' },
                  icon('lock'),
                  el(
                    'span',
                    {},
                    `Left out unless you tick them in the list: ${closed.map((c) => f.nameOf(c)).join(', ')}. Whoever gets the file can read one you tick, and so can their AIs.`,
                  ),
                ),
              )
            : null,
          skipped.length
            ? el(
                'p',
                { class: 'quiet' },
                `${count(skipped.length, 'card')} can’t go in a file: ${skipped.map((s) => s.title || label(s.kind)).join(', ')}.`,
              )
            : null,
        ],
      },
      more: [
        [
          'whole',
          {
            name: 'The whole file',
            small: 'Exactly what gets saved',
            mark: el('span', { class: 'badge quiet' }, icon('code')),
            show: () => {
              const pre = el('pre', { tabindex: '0', 'aria-label': 'The whole file' }, 'One moment…');
              call(at, 'POST', body()).then((x) => {
                pre.textContent = x.ok ? x.file : x.error;
              });
              return [
                el('header', { class: 'share-head' }, el('h3', {}, 'The whole file')),
                el('div', { class: 'share-text' }, pre),
              ];
            },
          },
        ],
      ],
      go: {
        label: 'Download',
        changed: status,
        press: async () => {
          f.button.disabled = true;
          const x = await call(at, 'POST', body());
          f.button.disabled = false;
          if (!x.ok) return f.say(x.error, true);
          save(x.name, x.file);
          f.say(`Saved as ${x.name}.`);
        },
      },
    },
  );
  function status() {
    const stops = [...include].filter((id) => notes[id]?.stop),
      looks = [...include].filter((id) => notes[id]?.looks.length);
    f.button.disabled = !!stops.length || !include.size;
    if (stops.length)
      return f.say(
        `${count(stops.length, 'card has', 'cards have')} a secret in ${stops.length === 1 ? 'it' : 'them'}. Leave ${stops.length === 1 ? 'it' : 'them'} out, or take the secret out on the board.`,
        true,
      );
    f.say(
      !include.size
        ? 'Every card is left out.'
        : looks.length
          ? `${count(looks.length, 'card')} to look at before you share it, marked with a flag.`
          : `${count(include.size, 'card')} in the file.`,
    );
  }
  f.build((c) => [
    c.private ? el('p', { class: 'share-look' }, icon('lock'), el('span', {}, PRIVATE_OUT)) : null,
    include.has(c.id) ? null : el('p', { class: 'quiet' }, 'Left out of the file.'),
    isPlace(c)
      ? el(
          'label',
          { class: 'card-field' },
          el('span', {}, 'What belongs here'),
          el('input', {
            value: hints[c.id] || '',
            maxlength: 120,
            placeholder: 'A list of tasks, say. Whoever installs it sees this.',
            oninput: (e) => {
              hints[c.id] = e.target.value;
            },
          }),
        )
      : null,
    saves[c.id]
      ? el(
          'div',
          { class: 'card-field' },
          tick(c.id, [c.id], 'Take along what it saved', true),
          f.text('What it saved', saves[c.id].text),
        )
      : c.kind === 'made'
        ? el('p', { class: 'quiet' }, 'What it saved, if anything, stays with you.')
        : null,
    STAYS[c.kind] ? el('p', { class: 'quiet' }, STAYS[c.kind]) : null,
  ]);
  status();
  f.show(restore);
  return '';
}

/**
 * Choose a board file, look at it, set it up and put it on the desk. settings(service, { asked }): open the API keys to add the one that's asked for; answers
 * its popup. notes: whether there are notes here. added({ board, boards, places }, notes): it's on the desk; notes: the file's places that get a new note.
 * sent: the id of a board that's here already, instead of choosing a file: one an agent sent (src/boards/sent.js), or a pack from the shelf. from: which shelf that
 * was ({ shelf, n, note }, ../shelf/packs.js). sealed: whether this browser can seal a custom card. Answers an error in words, or ''.
 */
export async function openInstall({
  el,
  fill,
  iconButton,
  label,
  dress,
  settings,
  notes: hasNotes,
  added,
  restore,
  sent = '',
  from = null,
  sealed = true,
}) {
  const file = sent ? { id: sent } : await choose();
  if (!file || file.error) return file?.error || '';
  let r = await call(`/files/${file.id}`);
  if (!r.ok) return r.error;
  const { doc } = r,
    cards = doc.boards.flatMap((b) => b.cards),
    plug = {},
    mind = { who: '', model: '' };
  const minded = cards.filter((c) => c.kind === 'ai' || ['claude', 'model'].includes(c.by)),
    sources = cards.filter(isPlace),
    made = cards.filter((c) => c.kind === 'made');
  const again = async () => {
    const x = await call(`/files/${file.id}`);
    if (x.ok) {
      r = x;
      f.choose('first');
    }
  };
  const addKey = (service, name, its = { title: doc.boards[0].name }) =>
    el(
      'button',
      {
        type: 'button',
        class: 'plain',
        onclick: async () => (await settings(service, { asked: its }))?.addEventListener('close', again),
      },
      icon('key'),
      name,
    );
  const choiceFor = (c) => {
    if (c.app === 'feedback') return el('span', { class: 'quiet' }, 'Stays empty');
    const can = c.app === 'note' ? (hasNotes ? [['new', 'A new note']] : []) : r.places[c.id].map((a) => [a, label(a)]);
    if (!can.length) return el('span', { class: 'quiet' }, 'Stays empty for now');
    return el(
      'select',
      {
        'aria-label': `What goes where ${label(c.app)} was`,
        onchange: (e) => {
          if (e.target.value) plug[c.id] = e.target.value;
          else delete plug[c.id];
        },
      },
      el('option', { value: '' }, 'Leave it empty'),
      can.map(([v, t]) => el('option', { value: v, selected: plug[c.id] === v || null }, t)),
    );
  };
  let opened = 0;
  let drop; // the cards on no board that go to make room, once that was read and pressed
  const wont = cards.filter((c) => r.wont?.[c.id]);
  const line = (mark, name, small, right = null) =>
    el(
      'li',
      {},
      mark,
      el('span', { class: 'share-name' }, el('b', {}, name), small ? el('small', {}, small) : null),
      right,
    );
  const section = (name, ...rows) =>
    el('section', { class: 'share-set' }, el('h4', {}, name), el('ul', {}, rows.flat(3)));
  function setUp() {
    const asked = new Set(minded.map((c) => c.who || 'claude')),
      who = r.minds.find((m) => m.id === mind.who),
      need = (mind.who ? [who] : r.minds.filter((m) => asked.has(m.id))).filter((m) => m && !m.ready);
    const models = el(
      'datalist',
      { id: 'share-models' },
      (who?.models || []).map((m) => el('option', { value: m })),
    );
    const pick = el(
      'select',
      {
        'aria-label': 'Who answers',
        onchange: (e) => {
          mind.who = e.target.value;
          mind.model = '';
          f.choose('first');
          f.page.querySelector('select')?.focus();
        },
      },
      el(
        'option',
        { value: '' },
        `As it was: ${r.minds
          .filter((m) => asked.has(m.id))
          .map((m) => m.name)
          .join(', ')}`,
      ),
      r.minds.map((m) =>
        el('option', { value: m.id, selected: m.id === mind.who || null }, m.ready ? m.name : `${m.name} (not ready)`),
      ),
    );
    const quiet = (name) => el('span', { class: 'badge quiet' }, icon(name));
    return [
      el(
        'header',
        { class: 'share-head' },
        el('h3', {}, r.sentBy ? `“${doc.boards[0].name}”` : doc.boards[0].name),
        el(
          'small',
          {},
          r.sentBy
            ? `Sent by ${r.sentBy}, one of your AIs`
            : from
              ? `Release ${from.n}, from ${from.shelf}`
              : doc.by
                ? `Made by ${doc.by}, it says`
                : 'It doesn’t say who made it',
        ),
      ),
      from?.note ? el('p', { class: 'share-look' }, icon('flag'), el('span', {}, from.note)) : null,
      doc.about ? el('p', { class: 'share-about' }, r.sentBy ? `It says: “${doc.about}”` : doc.about) : null,
      section(
        'What it asks for',
        labelRows({ el, icon }, packLabels(doc, { sealed, without: r.wont || {} })),
        el('li', { class: 'quiet' }, 'Hetu reads this from the board itself. Its maker can’t leave anything out.'),
      ),
      minded.length
        ? section(
            'Who answers',
            line(
              quiet('spark'),
              count(minded.length, 'card asks', 'cards ask') + ' an AI',
              need.length
                ? `Needs ${need.map((m) => (m.id === 'client' ? 'your computer to be connected' : `a key for ${m.company}`)).join(' and ')}`
                : 'Ready',
              pick,
            ),
            who && !who.model
              ? line(
                  quiet('tune'),
                  'Which model',
                  '',
                  el(
                    'span',
                    {},
                    el('input', {
                      value: mind.model,
                      list: 'share-models',
                      placeholder: 'Its name',
                      'aria-label': 'Which model',
                      oninput: (e) => {
                        mind.model = e.target.value.trim();
                      },
                    }),
                    models,
                  ),
                )
              : null,
            need
              .filter((m) => m.service && m.id !== 'client')
              .map((m) =>
                line(quiet('key'), `${m.company} key`, 'You can also add it later', addKey(m.service, 'Add it')),
              ),
          )
        : null,
      sources.length
        ? section(
            'Plug in your own',
            sources.map((c) => line(f.badge(c), label(c.app), c.hint || '', choiceFor(c))),
          )
        : null,
      made.length
        ? section(
            'Someone else’s code',
            made.map((c) =>
              line(
                f.badge(c),
                f.nameOf(c),
                'Sealed off, and asks before it first runs',
                el(
                  'button',
                  { type: 'button', class: 'plain', onclick: () => f.choose(c.id, true) },
                  icon('code'),
                  'Read it',
                ),
              ),
            ),
            r.guest
              ? null
              : r.services.map((s) =>
                  line(
                    quiet('key'),
                    s.host,
                    s.key
                      ? 'A card asks for your key. It gets none unless you allow it there.'
                      : 'A card asks for a key you don’t have yet',
                    s.key ? null : addKey('', 'Add it', { title: s.by, host: s.host, ...s.way, code: true }),
                  ),
                ),
          )
        : null,
      wont.length
        ? section(
            'Won’t work for you here',
            wont.map((c) => line(f.badge(c), f.nameOf(c), r.wont[c.id])),
          )
        : null,
    ];
  }
  const f = frame(
    { el, fill, iconButton },
    {
      doc,
      title: 'Install a board',
      label,
      dress,
      notes: r.notes,
      first: {
        name: 'Set it up',
        small: 'Who answers, and what to plug in',
        mark: el('span', { class: 'badge quiet' }, icon('tune')),
        show: setUp,
      },
      go: {
        label: 'Add this board',
        press: async () => {
          if (sent && performance.now() - opened < 600) return; // meant for “Look at it”
          if (mind.who && !mind.model && !r.minds.find((m) => m.id === mind.who)?.model) {
            f.choose('first');
            f.page.querySelector('[list]')?.focus();
            return f.say('Say which model answers, or leave it as it was.', true);
          }
          f.button.disabled = true;
          f.say('Adding it…');
          const news = Object.keys(plug).filter((k) => plug[k] === 'new');
          const x = await call(`/files/${file.id}/install`, 'POST', {
            plug: Object.fromEntries(Object.entries(plug).filter(([, v]) => v !== 'new')),
            ...(mind.who ? { mind } : {}),
            ...(drop ? { drop } : {}),
            tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          });
          f.button.disabled = false;
          drop = x.spare;
          f.button.textContent = drop ? 'Delete and add' : 'Add this board';
          if (!x.ok) return f.say(x.error, true);
          f.dialog.close();
          added(x, news.map((k) => x.places[k]).filter(Boolean));
        },
      },
    },
  );
  f.build((c) => [
    c.private ? el('p', { class: 'share-look' }, icon('lock'), el('span', {}, PRIVATE_IN)) : null,
    isPlace(c) && c.hint ? el('p', {}, c.hint) : null,
  ]);
  f.say('Nothing on it runs until you start it.');
  f.show(restore);
  opened = performance.now();
  return '';
}
