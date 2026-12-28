/* global ABOUT, CARDS, by, moves, reading, stage */
/* Notes on a friend's page, before follow.js: their words as they are now, and writing in those that may be written in (writing.js).
   What's typed goes to its owner's note at each pause. If the note changed meanwhile, or the owner took over, what this friend typed stays here until they say what to do with it. */
// eslint-disable-next-line no-unused-vars -- follow.js, which comes after it in the same script
const notes = (() => {
  const name = ABOUT.by || 'your friend',
    Name = ABOUT.by || 'Your friend',
    PAUSE = 700, // ms without a key until it's saved
    PACE = 1600; // and between two saves
  const all = CARDS.filter((c) => c.kind === 'note');
  let over = false;
  const { el, drawn } = reading;
  const button = (textContent, onclick, className = 'quiet') =>
    el('button', { type: 'button', textContent, onclick, className });
  const post = (body, more = {}) =>
    fetch('write', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      ...more,
    }).then(
      async (r) => ({ ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) }),
      () => ({ ok: false, wait: true, error: 'This page can’t reach Hetu. Are you offline?' }),
    );

  const words = (x) => (typeof x === 'string' ? x : x.text);
  const plain = (c) => (c.note?.parts || []).map(words).join('\n');

  // ---------- writing ----------
  /** A text field as high as its words. */
  const grow = (t) => {
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight}px`;
  };
  function editor(c, parts) {
    const fields = [];
    let lines = [];
    const field = (none) => {
      const t = el('textarea', { value: lines.join('\n'), rows: 1, spellcheck: true });
      t.setAttribute('aria-label', `${c.name}, your words`);
      t.addEventListener('input', () => {
        grow(t);
        typed(c);
      });
      fields.push({ t, none });
      lines = [];
      return t;
    };
    const out = [];
    parts.forEach((x, i) => {
      if (typeof x === 'string') return void lines.push(x);
      // Between two fixed lines that follow each other there's nothing to write in.
      if (lines.length || !i) out.push(field(!lines.length));
      fields.push({ cut: x.cut });
      out.push(
        el(
          'p',
          { className: 'fixed', title: `Only ${name} can change this line` },
          x.text || `Only ${name} sees this line`,
        ),
      );
    });
    out.push(field(!lines.length && parts.length > 0));
    c.fields = fields;
    for (const { t } of fields)
      if (t) for (const on of ['focus', 'blur', 'keyup', 'pointerup', 'select']) t.addEventListener(on, () => caret(c));
    c.page.replaceChildren(...out);
    c.page.classList.add('open');
    for (const { t } of fields) if (t) grow(t);
  }
  /** What goes to the server: the lines, and the numbers of those that can't be changed. */
  const sent = (c) =>
    c.fields.flatMap(({ t, none, cut }) => (t ? (none && !t.value ? [] : t.value.split('\n')) : [cut]));
  /** What this friend added since the note was last the same here and there. */
  const mineOf = (c) => {
    const had = new Set(c.base);
    return sent(c).filter((x) => typeof x === 'string' && x.trim() && !had.has(x));
  };
  const baseOf = (parts) => parts.map(words);

  // ---------- the caret ----------
  /** Where it is in the note's lines: [line, column], or null. */
  function placeOf(c) {
    let line = 0;
    for (const { t, none } of c.fields || []) {
      if (!t) line++;
      else if (t === document.activeElement) {
        const before = t.value.slice(0, t.selectionEnd).split('\n');
        return [line + before.length - 1, before.at(-1).length];
      } else if (!none || t.value) line += t.value.split('\n').length;
    }
    return null;
  }
  /** The owner sees it (carets.js), once the words before it are saved. */
  function caret(c) {
    clearTimeout(c.caretAt);
    c.caretAt = setTimeout(() => {
      const at = c.pen ? placeOf(c) : null,
        key = JSON.stringify(at);
      if (at && (c.dirty || c.saving)) return; // save() asks again
      if (over || (key === c.caretWas && !at)) return;
      c.caretWas = key;
      post({ do: 'at', card: c.id, at });
      if (at) c.caretAt = setTimeout(() => caret(c), 15_000); // it's still there
    }, 150);
  }

  async function write(c, more = []) {
    c.says = '';
    c.busy = true;
    foot(c);
    const r = await post({ do: 'take', card: c.id });
    c.busy = false;
    if (!r.ok) {
      c.says = r.error || 'That didn’t work. Try again.';
      return foot(c);
    }
    Object.assign(c, { pen: r.pen, note: r.note, base: baseOf(r.note.parts), dirty: false, state: '' });
    editor(c, r.note.parts);
    foot(c);
    if (stage.clientWidth < 720) moves.to([c]);
    const last = c.fields.findLast((x) => x.t);
    if (more.length) {
      last.t.value = [last.t.value.trimEnd(), more.join('\n')].filter(Boolean).join('\n\n');
      last.none = false;
      grow(last.t);
      typed(c, 0);
    }
    last.t.focus({ preventScroll: true });
    last.t.setSelectionRange(last.t.value.length, last.t.value.length);
    c.page.scrollTop = c.page.scrollHeight;
  }
  function typed(c, wait = PAUSE) {
    c.dirty = true;
    c.state = 'Saving…';
    foot(c);
    clearTimeout(c.timer);
    c.timer = setTimeout(() => save(c), Math.max(wait, (c.savedAt || 0) + PACE - Date.now()));
  }
  /** last: this friend is done, or somebody else writes now. */
  async function save(c, last = false) {
    clearTimeout(c.timer);
    if (!c.pen) return;
    if (c.saving) await c.saving;
    if (!c.pen) return;
    if (!c.dirty) {
      if (last) post({ do: 'done', card: c.id, pen: c.pen });
      return last ? leave(c) : undefined;
    }
    const lines = sent(c);
    c.dirty = false;
    c.saving = post({ do: 'save', card: c.id, pen: c.pen, v: c.note.v, lines, done: last });
    const r = await c.saving;
    c.saving = null;
    c.savedAt = Date.now();
    if (r.ok) {
      c.note = r.note;
      c.base = lines.map((x) => (typeof x === 'string' ? x : ''));
      c.state = c.dirty ? 'Saving…' : 'Saved';
      caret(c);
      return last ? leave(c) : foot(c);
    }
    c.dirty = true;
    // Let go after a while without a word: taken again, when nobody else has it.
    if (r.lost && !last && r.note && !r.note.pen && r.note.v === c.note.v) {
      const again = await post({ do: 'take', card: c.id });
      if (again.ok && again.note.v === c.note.v) {
        c.pen = again.pen;
        return save(c);
      }
    }
    if (r.wait && !last) {
      c.state = r.status ? 'Saving…' : r.error;
      foot(c);
      c.timer = setTimeout(() => save(c), 2000);
      return;
    }
    if (r.note) c.note = r.note;
    aside(c, r.error);
  }
  /** What they typed couldn't be saved: it stays in sight, beside the note as it is now. */
  function aside(c, why) {
    const mine = mineOf(c);
    leave(c, mine);
    if (mine.length) c.says = why || 'That couldn’t be saved.';
    foot(c);
  }
  function leave(c, mine = []) {
    clearTimeout(c.timer);
    caret(c);
    Object.assign(c, { pen: '', fields: null, dirty: false, state: '', mine: [...(c.mine || []), ...mine] });
    show(c);
  }

  // ---------- one note ----------
  function foot(c) {
    const n = c.note || {},
      mine = c.mine || [];
    let line = c.says || '',
      acts = [];
    if (c.pen) {
      line = c.state || `Your words go into ${name}’s note`;
      acts = [button('Done', () => save(c, true), 'press')];
    } else if (mine.length) {
      line = `${over ? '' : `${line || 'The note changed meanwhile.'} `}These words of yours aren’t in it${over ? '. Copy them if you want to keep them.' : ' yet.'}`;
      if (!over)
        acts = [
          button('Drop them', () => {
            c.mine = [];
            c.says = '';
            foot(c);
          }),
          n.may && !ABOUT.watches && !n.pen
            ? button('Add them at the end', () => (write(c, mine), (c.mine = [])), 'press')
            : null,
        ];
    } else if (n.pen) line = n.pen === 'owner' ? `${Name} is writing` : 'Someone is writing';
    else if (n.may && !ABOUT.watches && !over)
      if (n.long) line ||= 'Too long to write in here';
      else
        acts = [
          Object.assign(
            button('Write', () => write(c), 'quiet write'),
            { disabled: !!c.busy },
          ),
        ];
    c.own.replaceChildren(...mine.map((x) => el('p', {}, x)));
    c.own.hidden = !mine.length || !!c.pen;
    c.foot.replaceChildren(el('p', { role: 'status' }, line), ...acts.filter(Boolean));
    c.foot.hidden = !line && !acts.length;
  }
  function show(c) {
    if (!c.pen) {
      c.page.classList.remove('open');
      c.page.replaceChildren(...drawn(plain(c).split('\n')));
    }
    foot(c);
  }
  for (const c of all) {
    c.page = el('div', { className: 'paper', tabIndex: 0 });
    c.page.setAttribute('role', 'group');
    c.page.setAttribute('aria-label', c.name);
    c.own = el('div', { className: 'mine', hidden: true });
    c.foot = el('div', { className: 'foot', hidden: true });
    c.pane.append(c.page, c.own, c.foot);
    c.note = { parts: String(c.text || '').split('\n'), v: 0 };
    show(c);
  }
  addEventListener('pagehide', () => {
    for (const c of all)
      if (c.pen && !c.saving)
        post(
          c.dirty
            ? { do: 'save', card: c.id, pen: c.pen, v: c.note.v, lines: sent(c), done: true }
            : { do: 'done', card: c.id, pen: c.pen },
          { keepalive: true },
        );
  });
  return {
    writing: () => all.some((c) => c.pen),
    plain,
    /** x: the notes as they are now, by card. */
    news(x) {
      for (const [id, n] of Object.entries(x)) {
        const c = by.get(id);
        if (!c?.page) continue;
        if (c.pen) {
          // Its owner takes over: what's typed goes now. Anything else is seen at the next save.
          if (n.pen === 'owner')
            save(c, true).then(() => ((c.note = n.v >= c.note.v ? n : { ...c.note, pen: n.pen }), show(c)));
          else if (!n.may) aside(c, `${Name} doesn’t let friends write here any more.`);
          continue;
        }
        if (n.v < c.note.v) continue;
        const same = c.note.v === n.v;
        c.note = n;
        if (!n.pen) c.says = c.mine?.length ? c.says : '';
        if (same && c.page.childNodes.length) foot(c);
        else show(c);
      }
    },
    /** What's shown is over. */
    end() {
      over = true;
      for (const c of all) {
        if (c.pen) aside(c, '');
        else foot(c);
      }
    },
  };
})();
