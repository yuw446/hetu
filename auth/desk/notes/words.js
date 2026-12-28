// Words in a note that stand for things. The names Hetu knows (from Invento, erb and the garden) are marked faintly where a note is read or
// written. A press shows the thing beside the word, or the choice where one name fits several, and from there it goes on the board as a card.
// An Entry card is one such thing on a board, with what mentions it. A [[link]] to a note also tells which version it was made at, and can be kept on it.
// The names come from Hetu's graph (src/cards/words.js).
import { openBeside } from '../cards/dress.js';
import { changes } from '../custom/difference.js';
import { APP_OF, KINDS, cardAt, cardUrl, lookUp, makeFinder } from './words-rules.js';

const EVERY = 60_000,
  SKIP = 'a, button, code, pre, .word, .wiki, .note-file, .notes-meta, .notes-from, input',
  MARK = 'hetu-word';
const norm = (s) =>
  String(s || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const kindOf = (x) => x.kind || KINDS[x.type]?.[0] || 'Card',
  iconFor = (x) => x.icon || KINDS[x.type]?.[1] || 'board';
const when = (iso) =>
  new Date(iso).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(new Date(iso).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  });
/** Short: the time if it's today, or else the day. */
const day = (iso) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], {
        month: 'short',
        day: 'numeric',
        ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
      });
};
const bare = (text) =>
  String(text || '')
    .split('\n')
    .filter((l) => l.trim())
    .join('\n')
    .replace(/[#*_`]+|\[\[|(?:@v\d{1,6})?\]\]/g, '');
const times = (n) => (n === 1 ? '1 mention' : `${n} mentions`);

/** h: the desk's helpers. desk: { card(id): a card on any board, as { id, type: 'card', label, kind, about, icon, made, says }, or null; cards(): those a word can be linked to; find(thing): where it is on a board, as { board, card }, or null; go(board, card); add(thing): put it on the open
 *  board; write(title): a new note called that, on the board; may(): whether this board takes cards now; name(id, title): call an Entry card that;
 *  quick: the quick view of a link (quick-look.js) }. */
export function makeWords(h, desk) {
  const { el, fill, icon, iconButton } = h,
    pages = new Set(),
    writing = new Map(),
    views = new Set(); // the notes being read and written, and the Entry cards
  let things = null,
    byId = new Map(),
    byUrl = new Map(),
    byTitle = new Map(),
    find = () => [],
    asked = 0,
    coming = null;

  async function names() {
    asked = Date.now();
    try {
      const r = await fetch('/desk/api/words', { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) return;
      const now = (await r.json()).things;
      if (JSON.stringify(now) === JSON.stringify(things)) return;
      things = now;
      byId = new Map(now.map((x) => [x.id, x]));
      byUrl = new Map(now.filter((x) => x.url).map((x) => [x.url, x.id]));
      byTitle = new Map();
      for (const x of now)
        if (x.type === 'note' || x.type === 'thought') {
          const k = norm(x.label);
          byTitle.set(k, [...(byTitle.get(k) || []), x.id]);
        }
      find = makeFinder(now.filter((x) => x.names.length));
    } catch {
      return;
    } // the notes stay as they are, unmarked
    for (const ref of pages) {
      const p = ref.deref();
      if (p?.isConnected) draw(p);
      else pages.delete(ref);
    }
    glow();
  }
  const ready = () => {
    if (!coming && Date.now() - asked > EVERY)
      coming = names().finally(() => {
        coming = null;
      });
    return coming;
  };

  /** A thing by its id in the graph; a card on a board is as it is on the desk now. */
  const of = (id) => (id.startsWith('desk:card:') ? desk.card(id.slice(10)) : byId.get(id));

  // ---------- a note that's read ----------
  const word = (text, ids, link) => {
    const press = (e) => {
      e.preventDefault();
      e.stopPropagation();
      open(e.currentTarget, ids(), link ? { title: link.title, link } : {});
    };
    return {
      role: 'button',
      tabindex: '0',
      'aria-haspopup': 'dialog',
      onclick: press,
      onkeydown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') press(e);
      },
    };
  };
  const wire = (node, attrs) => {
    for (const [k, v] of Object.entries(attrs))
      if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
  };
  function draw(page) {
    const own = page.wordsOwn;
    for (const w of page.querySelectorAll('.wiki:not([role])')) {
      const v = Number(w.dataset.v) || 0,
        title = v ? w.firstChild.data : w.textContent,
        ids = () => byTitle.get(norm(title)) || [],
        link = { page, title, v };
      wire(w, word(title, ids, link));
      peeks(w, ids, link);
    }
    for (const a of page.querySelectorAll('a[href]:not(.word)')) {
      const at = cardAt(a.getAttribute('href'), location.origin);
      if (!at) continue;
      // To a card on a board. One that's kept on a version of its code says which, as a [[link]] does.
      const link = { page, title: a.textContent, card: at.card, v: at.v },
        ids = () => [`desk:card:${at.card}`];
      a.classList.add('word', 'sure');
      a.setAttribute('aria-haspopup', 'dialog');
      if (at.v) a.append(el('small', {}, `v${at.v}`));
      peeks(a, ids, link);
      a.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        e.stopPropagation();
        open(a, ids(), { title: link.title, link });
      });
    }
    for (const a of page.querySelectorAll('a[href]:not(.word)'))
      if (byUrl.has(a.getAttribute('href'))) {
        const id = byUrl.get(a.getAttribute('href'));
        a.classList.add('word', 'sure');
        peeks(a, () => [id]);
        // With ⌘ or Ctrl it's still a link, which opens the app.
        a.addEventListener('click', (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          e.stopPropagation();
          open(a, [id]);
        });
        a.setAttribute('aria-haspopup', 'dialog');
      }
    const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      }),
      texts = [];
    while (walk.nextNode()) texts.push(walk.currentNode);
    for (const t of texts) {
      const all = find(t.data)
        .map((f) => ({ ...f, ids: f.ids.filter((id) => id !== own) }))
        .filter((f) => f.ids.length);
      if (!all.length) continue;
      const parts = [];
      let at = 0;
      for (const f of all) {
        const text = t.data.slice(f.start, f.end),
          a = el('a', { class: 'word' }, text);
        wire(
          a,
          word(text, () => f.ids),
        );
        peeks(a, () => f.ids);
        parts.push(t.data.slice(at, f.start), a);
        at = f.end;
      }
      t.replaceWith(...parts, t.data.slice(at));
    }
  }
  /** Mark the words of a note that's shown. own: the note's own id. keep(change): put its links to something on another version, where that may be (notes.js). */
  function mark(page, own, keep = null) {
    page.wordsOwn = own ? `pieces:note:${own}` : '';
    page.wordsKeep = keep;
    pages.add(new WeakRef(page));
    if (things) draw(page);
    ready();
  }

  // ---------- a note that's written ----------
  // Its text is the editor's own, so nothing goes into it: the browser paints the marks over it. An older browser shows none.
  const paints = !!globalThis.CSS?.highlights && !!globalThis.Highlight;
  let glowing = 0;
  function glow() {
    if (!paints) return;
    const ranges = [];
    for (const body of writing.keys()) {
      if (!body.isConnected) {
        if (body.wasHere) writing.delete(body);
        continue;
      }
      body.wasHere = true;
      const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const t = walk.currentNode;
        if (t.parentElement.closest('a, code, pre, .wiki, .note-file')) continue;
        for (const f of find(t.data)) {
          const r = new Range();
          r.setStart(t, f.start);
          r.setEnd(t, f.end);
          ranges.push(r);
        }
      }
    }
    if (ranges.length) CSS.highlights.set(MARK, new Highlight(...ranges));
    else CSS.highlights.delete(MARK);
  }
  const later = () => {
    clearTimeout(glowing);
    glowing = setTimeout(glow, 200);
  };
  function write(body) {
    if (!paints) return;
    writing.set(body, true);
    body.addEventListener('input', later);
    ready();
    later();
  }

  // ---------- the version a [[link]] was made at ----------
  // A note has its versions, and a custom card those of its code. Nothing else has here, so for anything else, and for a word that's marked by its name alone, nothing is said. The pieces service
  // finds it in the versions of the note the link is in, so the text has nothing extra, unless the link is kept on one: [[Title@v3]].
  const noteOf = (id) => (/^pieces:note:/.test(id || '') ? id.split(':')[2] : ''),
    notes = async (path) => {
      try {
        const r = await fetch(`/desk/api/notes/${path}`, { signal: AbortSignal.timeout(20_000) }),
          j = await r.json().catch(() => ({}));
        return r.ok ? j : { error: j.error || 'That didn’t come. Try again in a moment.' };
      } catch {
        return { error: 'Hetu can’t be reached. Check your connection.' };
      }
    };
  async function code(path) {
    try {
      const r = await fetch(`/desk/api/made/${path}`, { signal: AbortSignal.timeout(20_000) }),
        j = await r.json().catch(() => ({}));
      return r.ok ? j : { error: j.error || 'That didn’t come. Try again in a moment.' };
    } catch {
      return { error: 'Hetu can’t be reached. Check your connection.' };
    }
  }
  async function ofCard(link) {
    const x = desk.card(link.card),
      own = noteOf(link.page.wordsOwn);
    if (!x?.made || !own) return null;
    const a = await notes(`${own}/link?card=${link.card}`);
    if (a.error) return a;
    const b = await code(`${x.made}/link?${new URLSearchParams({ at: a.linked.at, v: String(link.v) })}`);
    return b.error ? b : { ...b, linked: { ...a.linked, ...b.linked } };
  }
  /** How a link stands, or null when there's nothing to say: { linked: { n, at }, now: { n }, changed, gone, then }. then, when it changed: what was there and what is now, line by line. */
  async function standing(link, id) {
    const s = await (link?.card
      ? ofCard(link)
      : noteOf(id) && noteOf(link?.page.wordsOwn)
        ? notes(
            `${noteOf(link.page.wordsOwn)}/link?${new URLSearchParams({ to: noteOf(id), title: link.title, v: String(link.v) })}`,
          )
        : null);
    if (!s || s.error || !s.changed || s.gone) return s;
    const made = link.card && desk.card(link.card)?.made,
      [was, now] = await Promise.all(
        made
          ? [code(`${made}/versions?n=${s.linked.n}`), code(made)]
          : [notes(`${noteOf(id)}/versions/${s.linked.n}`), notes(noteOf(id))],
      );
    if (was.error || now.error) return { ...s, then: { error: was.error || now.error } };
    const lines = made ? was.code.split('\n') : bare(was.version.body).split('\n'),
      diff = changes(lines, made ? now.code.split('\n') : bare(now.note.body).split('\n'));
    return {
      ...s,
      then: {
        lines,
        diff,
        made: !!made,
        title: !made && was.version.title !== now.note.title ? was.version.title : '',
      },
    };
  }
  /** "2 lines changed, 1 added". */
  function counts({ diff, title, made }) {
    let changed = 0,
      added = 0,
      out = 0;
    for (const c of diff) {
      const a = c.to - c.from,
        b = c.lines.length;
      changed += Math.min(a, b);
      added += Math.max(0, b - a);
      out += Math.max(0, a - b);
    }
    const all = [
      [changed, 'changed'],
      [added, 'added'],
      [out, 'taken out'],
    ]
      .filter(([n]) => n)
      .map(([n, what], i) => `${n.toLocaleString('en-US')}${i ? '' : n === 1 ? ' line' : ' lines'} ${what}`);
    return all.join(', ') || (title ? 'Renamed since' : made ? 'What plugs into it changed' : 'Changed since');
  }
  /** What a link says about itself: the version it was made at, what changed since, and its quiet buttons. s: from standing(). showing: what was there then is open now. look(): open or shut
   *  that. again(): the link was put on another version. The buttons stand from the right, so one more doesn't move the others. */
  function stands(link, s, { showing = false, accent = '', look, again }) {
    if (s.error) return el('p', { class: 'words-none' }, s.error);
    const { linked, changed, gone, then } = s,
      differs = changed && !gone,
      said = el(
        'small',
        { role: 'status' },
        gone
          ? 'That version isn’t kept any more'
          : then && !then.error
            ? counts(then)
            : changed
              ? 'Changed since'
              : 'Not changed since',
      );
    const old = iconButton('history', showing ? 'Show it as it is now' : `Show version ${linked.n}`, look);
    old.setAttribute('aria-pressed', String(showing));
    old.hidden = !differs;
    const lock = iconButton(
      link.v ? 'lock' : 'unlock',
      link.v ? `Let the link follow the ${link.card ? 'card' : 'note'}` : `Keep the link on version ${linked.n}`,
      async () => {
        const to = link.v ? 0 : linked.n;
        lock.disabled = true;
        const bad = await link.page.wordsKeep(
          link.card
            ? { was: cardUrl(link.card, location.origin, link.v), now: cardUrl(link.card, location.origin, to) }
            : { title: link.title, from: link.v, to },
        );
        lock.disabled = false;
        if (bad) {
          said.textContent = bad;
          said.className = 'bad';
        } else {
          link.v = to;
          again();
        }
      },
    );
    lock.setAttribute('aria-pressed', String(!!link.v));
    lock.hidden = !link.page.wordsKeep || (gone && !link.v);
    const open =
      showing && link.card && desk.edits()
        ? iconButton('code', `Open version ${linked.n} in the editor, to try it`, () => {
            closeAll();
            desk.edit(link.card, linked.n);
          })
        : null;
    return el(
      'div',
      { class: `words-link${differs ? ' changed' : ''}`, ...(accent ? { style: { '--accent': accent } } : {}) },
      el(
        'p',
        {},
        el(
          'span',
          {},
          link.v ? `Kept on version ${linked.n}` : linked.n ? `Linked at version ${linked.n}` : 'Linked',
          el('time', { datetime: linked.at, title: when(linked.at) }, day(linked.at)),
        ),
        said,
      ),
      open,
      old,
      lock,
    );
  }
  /** What was there then. A note: its text, with the lines that are different now marked. Code: only those lines, crossed out, and what stands there now. */
  function past({ error, lines, diff, made, title }, n) {
    if (error) return el('p', { class: 'card-said bad', role: 'status' }, error);
    const box = (kind, label, ...kids) =>
      el('div', { class: `words-old ${kind}`, tabindex: '0', role: 'region', 'aria-label': label }, ...kids);
    if (!made) {
      const gone = new Set(diff.flatMap((c) => Array.from({ length: c.to - c.from }, (_, i) => c.from + i)));
      return [
        title ? el('p', { class: 'words-none' }, `It was called “${title}”.`) : null,
        box(
          '',
          `Version ${n}`,
          lines.map((l, i) => el('p', {}, gone.has(i) ? el('mark', {}, l) : l)),
        ),
      ];
    }
    const rows = diff
        .flatMap((c, i) => [
          i ? el('p', { class: 'gap' }, '⋯') : null,
          ...lines.slice(c.from, c.to).map((l) => el('del', {}, l || ' ')),
          ...c.lines.map((l) => el('ins', {}, l || ' ')),
        ])
        .filter(Boolean),
      more = rows.length - 200;
    return rows.length
      ? box(
          'words-code',
          `What changed since version ${n}`,
          rows.slice(0, 200),
          more > 0 ? el('p', { class: 'gap' }, `And ${more.toLocaleString('en-US')} more lines.`) : null,
        )
      : null;
  }
  let closeAll = () => {};
  /** The quick view while the mouse rests on a word (quick-look.js): what it stands for, and for a link that has versions how it stands. A finger or a key opens the thing, where that's told too. */
  function peeks(w, ids, link = null) {
    desk.quick.over(w, () => {
      const things = ids()
        .map(of)
        .filter(Boolean)
        .map((x) => ({ ...x, icon: iconFor(x) }));
      const id = things.length === 1 ? things[0].id : '';
      return {
        things,
        what,
        plain: !!link?.v,
        says: async (x) => {
          const r = await ask(x.id);
          return r.error ? '' : words(r.thing);
        },
        foot:
          link && id
            ? {
                ask: () => standing(link, id),
                draw: (now, shut, again) =>
                  stands(link, now, {
                    accent: things[0].accent,
                    look: () => {
                      shut();
                      open(w, [id], { title: link.title, link, old: true });
                    },
                    again,
                  }),
              }
            : null,
      };
    });
  }

  // ---------- one thing ----------
  async function ask(id) {
    try {
      const r = await fetch(`/desk/api/words/thing?id=${encodeURIComponent(id)}`, {
          signal: AbortSignal.timeout(20_000),
        }),
        j = await r.json().catch(() => ({}));
      return r.ok ? j : { error: j.error || 'That didn’t come. Try again in a moment.', gone: r.status === 404 };
    } catch {
      return { error: 'Hetu can’t be reached. Check your connection.' };
    }
  }
  /** What it is, in a line: "Herb · guì zhī", "Item · Lamplight parts". */
  const what = (x) => [kindOf(x), x.about].filter(Boolean).join(' · ');
  /** Its own words, without what the line above says already. */
  function words(t) {
    if (t.type === 'item')
      return [
        `${t.qty} ${t.qty === 1 ? 'piece' : 'pieces'}${t.tags?.length ? `, tagged ${t.tags.join(', ')}` : ''}.`,
        t.props?.notes,
      ]
        .filter(Boolean)
        .join('\n');
    const p = t.props || {},
      lines = String(t.text || '')
        .split('\n')
        .filter((l) => l.trim());
    if (t.type === 'herb')
      return [
        [p.category, p.nature, [p.flavours].flat().filter(Boolean).join(', ')].filter(Boolean).join(' · '),
        lines.at(-1) !== p.category ? lines.at(-1) : '',
      ]
        .filter(Boolean)
        .join('\n');
    if (t.type === 'formula')
      return [p.source, ...lines.slice(-2)]
        .filter((l, i, all) => l && l !== p.pinyin && all.indexOf(l) === i)
        .join('\n');
    if (t.type === 'box') return '';
    if (t.type === 'card') return t.says || bare(t.text);
    return bare(t.text);
  }
  /** What mentions it, as rows. to(mention): when one is pressed. */
  const rows = (mentions, to) =>
    el(
      'div',
      { class: 'card-pick words-in' },
      mentions.map((m) =>
        el(
          'button',
          { type: 'button', onclick: (e) => to(m, e.currentTarget) },
          icon(iconFor(m)),
          el(
            'span',
            {},
            m.label,
            el(
              'small',
              {},
              m.says
                ? [m.says.before, el('mark', {}, m.says.word), m.says.after]
                : m.rel === 'SHOWS'
                  ? 'Shows it'
                  : m.rel === 'ABOUT'
                    ? 'Is about it'
                    : 'Links to it',
              m.board ? ` · on ${m.board}` : '',
            ),
          ),
        ),
      ),
    );
  const said = (mentions) =>
    mentions.length
      ? el('h3', { class: 'words-head' }, 'Mentioned in')
      : el('p', { class: 'words-none' }, 'Nothing mentions it yet.');
  /** Where a mention leads: its card on a board, or else what it is, beside the word. */
  function follow(m, from, show, leave) {
    const at = m.id.startsWith('desk:card:') ? desk.find({ id: m.id }) : desk.find(m);
    if (at) {
      leave?.();
      return desk.go(at.board, at.card);
    }
    if (of(m.id)) return show(m.id);
    if (m.url) window.open(m.url, '_blank', 'noopener');
  }

  /** The thing a word stands for, beside it; or the choice, when it could be several; or, for a [[Title]] nobody has written, a new note. */
  function open(beside, ids, { title = '', link = null, old = !!link?.v && !link.card } = {}) {
    desk.quick.shut();
    const all = ids.map(of).filter(Boolean),
      body = el('div', { class: 'words-body' }),
      text = title || beside.textContent;
    const back = iconButton('back', 'Back to the choices', () => choose());
    back.hidden = true;
    const pop = openBeside(
      {
        el,
        title: text,
        label: `What ${text} stands for`,
        beside,
        restore: beside,
        side: 'either',
        head: [back, iconButton('close', 'Close', () => pop.close())],
      },
      body,
    );
    pop.root.classList.add('words-pop', 'card-root');
    closeAll = () => pop.close(false);
    const head = pop.root.querySelector('h2');
    // Beside the word, inside the window when more comes in. Without room beside it, as on a phone, it's under the word or
    // over it, whichever side has more room, and grows away from it.
    const at = beside.getBoundingClientRect(),
      css = pop.root.style,
      wide = pop.root.offsetWidth,
      narrow = at.right + wide + 16 > innerWidth && at.left - wide - 16 < 0,
      over = at.top > innerHeight - at.bottom;
    css.left = `${Math.max(8, Math.min(innerWidth - wide - 8, narrow ? at.left : at.right + wide + 16 > innerWidth ? at.left - wide - 8 : at.right + 8))}px`;
    if (narrow) {
      css.top = over ? 'auto' : `${Math.max(8, at.bottom + 8)}px`;
      if (over) css.bottom = `${Math.max(8, innerHeight - at.top + 8)}px`;
      css.maxHeight = `${Math.max(160, (over ? at.top : innerHeight - at.bottom) - 16)}px`;
    }
    const settle = () => {
      if (narrow) return;
      const r = pop.root.getBoundingClientRect();
      if (r.bottom > innerHeight - 8) css.top = `${Math.max(8, innerHeight - 8 - r.height)}px`;
    };
    // It's seen once it says something, or after a moment, so it doesn't grow while they look.
    pop.root.classList.add('coming');
    const seen = () => pop.root.classList.remove('coming');
    setTimeout(seen, 400);
    let turn = 0;
    function choose() {
      seen();
      turn++;
      back.hidden = true;
      head.textContent = text;
      fill(
        body,
        el('p', { class: 'words-none' }, `${all.length} things go by this name.`),
        el(
          'div',
          { class: 'card-pick' },
          all.map((x) =>
            el(
              'button',
              { type: 'button', onclick: () => show(x.id) },
              icon(iconFor(x)),
              el('span', {}, x.label, el('small', {}, what(x))),
            ),
          ),
        ),
      );
      settle();
      body.querySelector('button').focus({ preventScroll: true });
    }
    async function show(id, was = old) {
      const mine = ++turn,
        x = of(id);
      back.hidden = all.length < 2;
      head.textContent = x.label;
      const line = el('p', { class: 'words-what' }, icon(iconFor(x)), el('span', {}, what(x))),
        rest = el(
          'div',
          { class: 'words-rest', 'aria-busy': 'true' },
          el('p', { class: 'words-none' }, 'Looking for what mentions it…'),
        );
      const on = desk.find(x),
        add = on
          ? iconButton('aim', 'Go to its card', () => {
              pop.close(false);
              desk.go(on.board, on.card);
            })
          : iconButton('pin', 'Put it on the board', () => {
              pop.close(false);
              desk.add(x);
            });
      add.disabled = !on && !desk.may();
      fill(
        body,
        line,
        rest,
        el(
          'div',
          { class: 'words-bar' },
          x.url
            ? iconButton('open', `Open in ${APP_OF[x.id.split(':')[0]]}`, () =>
                window.open(x.url, '_blank', 'noopener'),
              )
            : null,
          add,
        ),
      );
      settle();
      add.focus({ preventScroll: true });
      const [r, s] = await Promise.all([ask(id), standing(link, id)]),
        then = was && s?.then ? past(s.then, s.linked.n) : null;
      if (mine !== turn || !pop.root.isConnected) return;
      if (r.gone && x.type === 'card') {
        delete r.error;
        r.thing = {};
        r.mentions = null;
      } // the graph hears of a new card within a minute or so
      rest.removeAttribute('aria-busy');
      if (r.error) fill(rest, el('p', { class: 'card-said bad', role: 'status' }, r.error));
      else {
        const t = words(x.type === 'card' ? { ...r.thing, type: 'card', says: x.says } : r.thing),
          from = (r.mentions || []).filter((m) => !(on && m.rel === 'SHOWS'));
        fill(
          rest,
          s
            ? stands(link, s, {
                showing: !!then,
                accent: of(id)?.accent,
                look: () => show(id, !then),
                again: () => show(id, was),
              })
            : null,
          then || (t ? el('p', { class: 'words-text' }, t) : null),
          r.mentions ? said(from) : null,
          from.length ? rows(from, (m, b) => follow(m, b, show, () => pop.close(false))) : null,
        );
      }
      settle();
      seen();
    }
    if (all.length > 1) choose();
    else if (all.length) show(all[0].id);
    else {
      const make = el(
        'button',
        {
          type: 'button',
          class: 'card-go',
          onclick: () => {
            pop.close(false);
            desk.write(title);
          },
        },
        'Write it',
      );
      make.disabled = !desk.may();
      if (link?.card) {
        fill(body, el('p', { class: 'words-none' }, 'That card isn’t on a board any more.'));
        seen();
        return settle();
      }
      fill(
        body,
        el(
          'p',
          { class: 'words-none' },
          things
            ? 'There’s no note or thought by this name yet.'
            : 'Hetu’s names didn’t come yet. Try again in a moment.',
        ),
        things && title ? el('div', { class: 'words-bar' }, make) : null,
      );
      settle();
      seen();
    }
  }
  /** What mentions something that has a card of another kind already, as an item does. */
  async function mentions(beside, id) {
    if (!things) await (ready() || coming);
    open(beside, [id]);
  }

  // ---------- a card for one thing ----------
  function view(p) {
    const line = el('p', { class: 'words-what' }),
      text = el('p', { class: 'words-text' }),
      list = el('div', { class: 'words-rest' }),
      look = el('div', { class: 'card-look text words-look' }, line, text, list),
      none = el('p', { class: 'card-empty', 'aria-busy': 'true' }, 'Getting it…');
    const n = el('b', {}, '–'),
      unit = el('span', {}, 'mentions'),
      bad = el('p', { class: 'card-said bad', role: 'status', hidden: true });
    let url = '',
      drawn = '';
    const out = iconButton('open', 'Open it in its app', () => window.open(url, '_blank', 'noopener'));
    out.hidden = true;
    const root = el(
      'div',
      { class: 'card-root' },
      look,
      none,
      bad,
      el('div', { class: 'card-bar' }, el('p', { class: 'card-figure' }, n, ' ', unit), out),
    );
    look.hidden = true;
    const v = {
      root,
      async look() {
        await ready();
        const r = await ask(p.of),
          x = byId.get(p.of);
        if (r.error) {
          none.removeAttribute('aria-busy');
          if (drawn) {
            bad.textContent = r.error;
            bad.hidden = false;
          } else none.textContent = r.error;
          return;
        }
        bad.hidden = true;
        look.hidden = false;
        none.hidden = true;
        const mine = r.mentions.filter((m) => m.rel !== 'SHOWS'),
          key = JSON.stringify([r.thing, mine]);
        if (key === drawn) return;
        drawn = key;
        const t = { ...r.thing, about: x?.about };
        url = t.url || '';
        out.hidden = !url;
        fill(line, icon(iconFor(t)), el('span', {}, what(t)));
        text.textContent = words(t);
        text.hidden = !text.textContent;
        n.textContent = mine.length.toLocaleString('en-US');
        unit.textContent = times(mine.length).split(' ')[1];
        fill(list, said(mine), mine.length ? rows(mine, (m, b) => follow(m, b, () => open(b, [m.id]))) : null);
        desk.name(p.id, t.label);
      },
    };
    views.add(v);
    v.look();
    return root;
  }
  setInterval(() => {
    if (document.hidden) return;
    for (const v of views)
      if (v.root.isConnected) {
        v.seen = true;
        v.look();
      } else if (v.seen) views.delete(v);
  }, EVERY);

  /** Things to link a word to, for the writing box: [{ id, label, url, icon, about }]. */
  async function search(typed) {
    if (!things) await ready();
    else ready();
    return lookUp(
      [
        ...(things || []).filter((x) => x.url),
        ...desk.cards().map((x) => ({ ...x, names: [], url: cardUrl(x.id.slice(10), location.origin) })),
      ],
      typed,
    ).map((x) => ({ id: x.id, label: x.label, url: x.url, icon: iconFor(x), about: what(x) }));
  }
  return { mark, write, view, mentions, search };
}
