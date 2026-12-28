// Two cards for pictures of something made of parts. The Repo card takes a repository's name, says what's in it and what naming
// its parts would cost, and makes a board of them (src/repos/repo.js does the work). A Part card is one part on such a board
// (src/boards/map.js), whatever the map is of: what it's called, what it does, what's in it and what it's joined to. It shows the
// thing and doesn't run it. What it says comes from outside Hetu, so it's only ever shown as text.
import { dollars } from '../agents/usage.js';

const call = async (path, body) => {
  try {
    const r = await fetch(
      `/desk/api/${path}`,
      body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {},
    );
    const j = await r.json().catch(() => ({}));
    return {
      ...j,
      ok: r.ok,
      status: r.status,
      error: r.ok ? '' : j.error || 'That didn’t work. Try again in a moment.',
    };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const some = (n, one) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;
const day = (d) => new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric' });
/** A line of small print behind an icon (guide.md). */
const tipFor = (el, iconButton, id, name, text) => {
  const b = iconButton('info', name, null, { 'aria-expanded': 'false', 'aria-describedby': id });
  b.removeAttribute('title');
  return el('span', { class: 'card-info' }, b, el('span', { class: 'card-tip', id, role: 'tooltip' }, text));
};

/**
 * The Repo card. p: its pane. save(repo): keep its name in the pane. board(): the id of the board it's on.
 * open(id): go to a board made here on the server. update(id): go there and show what an update would change. addToken(): open Settings, ready for a GitHub token.
 */
export function repoView({ el, fill, iconButton }, p, { save, board, open, update, addToken }) {
  const field = el('input', {
    type: 'text',
    'aria-label': 'Repo on GitHub',
    placeholder: 'owner/name',
    value: p.repo || '',
    maxlength: '200',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    onkeydown: (e) => e.stopPropagation(),
  });
  const go = iconButton('search', 'Read this repo', null);
  go.type = 'submit';
  const big = el('p', { class: 'card-big' }),
    line = el('p', { class: 'card-empty' }),
    bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true });
  const ask = el('button', { type: 'button', class: 'card-go', onclick: () => make(true) }),
    free = el('button', { type: 'button', onclick: () => make(false) });
  const show = el('button', { type: 'button', class: 'card-go', onclick: () => open(s.board.id) }, 'Open the board'),
    renew = el(
      'button',
      {
        type: 'button',
        class: 'card-go',
        title: 'Free: shows what changed first, and keeps your cards where they are',
        onclick: () => update(s.before.id),
      },
      'Update it',
    ),
    token = el('button', { type: 'button', onclick: addToken }, 'Add a token');
  const said = el('span', { class: 'card-said', role: 'status' });
  const root = el(
    'div',
    { class: 'card-root' },
    el(
      'form',
      {
        class: 'repo-ask',
        onsubmit: (e) => {
          e.preventDefault();
          look();
        },
      },
      field,
      go,
    ),
    el('div', { class: 'card-answer repo-found' }, big, line),
    bad,
    el(
      'div',
      { class: 'card-bar repo-bar' },
      show,
      renew,
      ask,
      free,
      token,
      tipFor(
        el,
        iconButton,
        `tip-${p.id}`,
        'What happens to the code',
        'Hetu reads the code as text and never runs it. For the names, the AI gets the file names, what they export, their opening comments and the README’s start. Without AI, names come from the files. Any AI you connected to Hetu can read a board’s card names.',
      ),
      said,
    ),
  );
  let s = { step: '' },
    asking = 0;

  const trouble = (text) => {
    bad.textContent = text;
    bad.hidden = !text;
  };
  function draw() {
    const { step, found: f, cost, board: made, before } = s,
      busy = step === 'reading' || step === 'naming',
      read = step === 'read' || step === 'naming';
    root.closest('.pane')?.classList.toggle('working', busy);
    field.disabled = busy;
    go.disabled = busy;
    go.toggleAttribute('aria-busy', false);
    if (step === 'reading') go.setAttribute('aria-busy', 'true');
    big.textContent = made ? some(made.cards, 'card') : read ? some(f.parts, 'part') : step === 'reading' ? '…' : '';
    big.hidden = !big.textContent;
    line.textContent = made
      ? `${some(made.cords, 'cord')}${made.links > made.cords ? ` for the strongest of ${made.links} links. Each card lists all of its own.` : '.'}`
      : read
        ? `${some(f.files, 'code file')} in ${some(f.programs, 'program')}, ${some(f.lines, 'line')}.${f.cut ? (f.left?.length ? ` Too big to read: ${f.left.join(', ')}${f.left.length > 2 ? ' and maybe more' : ''}.` : ' It’s very big, so not all of it was read.') : ''}${cost ? ` Names from an AI cost ${dollars(cost.most)} at most.` : ''}${f.private ? ` Private: ${cost ? 'that AI sees file names and comments, and ' : ''}AIs connected to Hetu can read the card names.` : ''}`
        : step === 'reading'
          ? `Reading ${s.repo}`
          : step === 'failed'
            ? 'Nothing read yet.'
            : 'A repo becomes a board: a card for each part, and cords for what uses what.';
    show.hidden = !made;
    renew.hidden = !read || !!made || !before?.behind;
    ask.classList.toggle('card-go', renew.hidden);
    ask.hidden = !read || !!made;
    free.hidden = ask.hidden || !renew.hidden;
    token.hidden = !(step === 'failed' && !s.token);
    // What it costs is on the button, and the most it can cost beside it.
    ask.textContent = cost
      ? `${renew.hidden ? 'Make it' : 'New one'}, about ${dollars(cost.about)}`
      : 'Make it with AI';
    ask.title = cost
      ? `An AI names the parts, on your Anthropic key. ${dollars(cost.most)} at most.`
      : 'Add an Anthropic key in Settings first';
    free.textContent = 'Without AI';
    free.title = 'Free: names and sentences from the code itself';
    ask.disabled = busy || !cost;
    free.disabled = busy;
    ask.toggleAttribute('aria-busy', false);
    if (step === 'naming') ask.setAttribute('aria-busy', 'true');
    said.textContent =
      step === 'naming'
        ? 'Naming the parts'
        : made
          ? s.repo
          : read
            ? before
              ? `Your board is ${before.behind ? 'behind' : 'up to date'}`
              : f.commit
            : '';
    said.title = read ? `${s.repo} at ${f.commit}${before ? `. Board from ${day(before.at)}` : ''}` : '';
    trouble(s.problem || '');
  }
  async function again() {
    const mine = ++asking,
      r = await call(`repo/${p.id}`);
    if (mine !== asking) return;
    if (r.ok) {
      // Read an hour ago or before a restart, it isn't kept: then the card is as it was at first.
      s = r;
      if (r.repo && field.value !== r.repo && document.activeElement !== field) {
        field.value = r.repo;
        save(r.repo);
      }
      draw();
    } else trouble(r.error);
    if (['reading', 'naming'].includes(s.step))
      setTimeout(() => {
        if (root.isConnected) again();
      }, 1200);
  }
  async function look() {
    trouble('');
    if (!field.value.trim()) {
      trouble('Type a repo as owner/name first.');
      return field.focus();
    }
    asking++;
    go.setAttribute('aria-busy', 'true');
    const r = await call(`repo/${p.id}`, { repo: field.value });
    go.removeAttribute('aria-busy');
    if (!r.ok) return trouble(r.error);
    s = r;
    save(r.repo);
    draw();
    setTimeout(again, 400);
  }
  async function make(withAi) {
    trouble('');
    asking++;
    const b = withAi ? ask : free;
    ask.disabled = free.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const r = await call(`repo/${p.id}/board`, { ask: withAi, board: board() });
    b.removeAttribute('aria-busy');
    if (!r.ok) {
      draw();
      return trouble(r.error);
    }
    s = r;
    draw();
    if (s.step === 'naming') setTimeout(again, 1200);
    else show.focus({ preventScroll: true });
  }
  draw();
  again();
  return root;
}

const maps = new Map(); // a map never changes, so each is asked for once: id → promise
const mapFor = (id) => {
  if (!maps.has(id))
    maps.set(
      id,
      call(`maps/${id}`).then((r) => {
        if (!r.ok) maps.delete(id);
        return r;
      }),
    );
  return maps.get(id);
};
const WORDS = {
  source: ['text', 'These words are from the source itself'],
  other: ['book', 'These words are from another source'],
  ai: ['spark', 'An AI wrote these words'],
};

/**
 * The two sides of a card about a piece of code, and the button that turns it: what it says, then what's in it and what it's joined to. show(me, { parts, links }, read)
 * fills them; read: where it was read. inside.js makes its cards with this too.
 */
export function faceOf({ el, fill, iconButton }) {
  const says = el('p', {}),
    rows = el('dl', { class: 'part-facts' });
  const front = el('div', { class: 'card-look text' }, says),
    back = el('div', { class: 'card-look text', hidden: true }, rows);
  const turn = iconButton(
    'checklist',
    'What’s in it, and what it’s joined to',
    () => {
      const on = back.hidden;
      back.hidden = !on;
      front.hidden = on;
      turn.setAttribute('aria-pressed', String(on));
      turn.classList.toggle('held', on);
    },
    { 'aria-pressed': 'false' },
  );
  function show(me, { parts, links }, read = '') {
    says.textContent = me.says || 'Nothing in the source says what this is.';
    says.className = me.says ? '' : 'card-empty';
    const name = (key) => parts.find((x) => x.key === key)?.name,
      joined = (here, there) => {
        const by = new Map();
        for (const l of links) if (l[here] === me.key) by.set(l[there], [...(by.get(l[there]) || []), l]);
        return [...by].map(([key, ls]) => ({
          text: `${name(key)}${ls.some((l) => l.name) ? ` (${[...new Set(ls.map((l) => l.name).filter(Boolean))].join(', ')})` : ''}`,
          why: ls
            .map((l) => [l.source, ...(l.facts || []).map((f) => f.join(': '))].filter(Boolean).join('\n'))
            .filter(Boolean)
            .join('\n'),
        }));
      };
    const list = (label, all) =>
      all.length
        ? [
            el('dt', {}, label),
            el(
              'dd',
              {},
              all.flatMap((x, i) => [i ? ', ' : null, el('span', { title: x.why || undefined }, x.text)]),
            ),
          ]
        : [];
    fill(
      rows,
      ...list('Uses', joined('from', 'to')),
      ...list('Used by', joined('to', 'from')),
      ...me.facts.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]),
      ...(read ? [el('dt', {}, 'Read from'), el('dd', {}, read)] : []),
    );
  }
  return { front, back, turn, show };
}

/** One part of a map. openCode(part, from, load): show its code beside the board. lookInside(part, from, map, ask, load): show what it's made of, over the board; ask(want) answers one level. */
export function partView(helpers, icon, p, { openCode, lookInside }) {
  const { el, fill, iconButton } = helpers,
    { front, back, turn, show } = faceOf(helpers);
  const bar = el('div', { class: 'card-bar' }, turn),
    root = el('div', { class: 'card-root' }, el('div', { class: 'card-swap' }, front, back), bar);
  const none = (text) => {
    fill(front, el('p', { class: 'card-empty' }, text));
    turn.disabled = true;
  };
  const [id, n] = String(p.part || '').split('-');
  if (!n) {
    none('This card lost track of its part. You can close it.');
    return root;
  }
  mapFor(id).then((r) => {
    const map = r.map,
      me = map?.parts[Number(n)];
    if (!me) return none(r.error || 'This part isn’t kept any more. Make the board again.');
    show(me, map, `${map.source.name}${map.source.at ? ` at ${map.source.at}` : ''}`);
    const [mark, about] = WORDS[me.by] || WORDS.source;
    const from = map.source.code,
      load = (file) => call(`maps/${id}/${Number(n)}/code?file=${encodeURIComponent(file)}`);
    const read =
      me.code && from
        ? iconButton(
            ...(me.code.some((x) => x.run) ? ['play', 'Open its code, and run it'] : ['code', 'Open its code']),
            () => openCode(me, from, load),
          )
        : null;
    const go =
      me.code && from
        ? iconButton(
            'enter',
            'Look inside',
            () =>
              lookInside({
                part: me,
                from,
                name: map.source.name,
                ask: (want) => call(`maps/${id}/${Number(n)}/inside`, want),
                load,
                back: go,
              }),
            { 'data-act': 'inside' },
          )
        : null;
    fill(
      bar,
      turn,
      read,
      go,
      me.url
        ? el(
            'a',
            {
              class: 'icon',
              href: me.url,
              target: '_blank',
              rel: 'noopener noreferrer',
              'aria-label': `Open ${me.name} at its source`,
              title: 'Open it at its source',
            },
            icon('open'),
          )
        : null,
      me.says ? el('span', { class: 'part-by', role: 'img', 'aria-label': about, title: about }, icon(mark)) : null,
      el(
        'span',
        { class: 'card-said', title: me.size },
        me.news ? el('span', { class: `part-news is-${me.news}` }, me.news === 'new' ? 'New' : 'Changed') : null,
        me.news ? me.size.split(', ')[0] : me.size,
      ),
    );
  });
  return root;
}
