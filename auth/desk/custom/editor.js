// The code editor: a panel at the side of the board, next to the card whose code it is (made.js opens it, and only then
// is this file loaded). Code can be tried in that one card before it's saved. Saving makes a new version (src/custom/made.js).
//
// An agent can read the code and change it over Hetu's MCP while this is open. Its change never goes into the text by
// itself: it waits here as a suggestion, taken whole, in part or not at all. Code saved elsewhere meanwhile comes the same way.
import { makeCode } from './code.js';
import { offers, take } from './difference.js';
import { askUnsaved, holdPage } from '../shared/leaf.js';

const LOOK = 4000; // ms between looks for something new; it also tells the server that the editor is open
const PAUSE = 700,
  GUEST_PAUSE = 2500; // ms without typing before the text is kept. Longer for someone who isn't Hetu's owner: with the looks, that stays under what the server takes from them in a minute (guest-turns.js)
const lineIn = (text) => Number(/\(line (\d+)/.exec(text)?.[1]) || 0;
const when = (ms) =>
  new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * state: what store.load() answered. store: { draft(body), save(body), drop({ rev }), dropLook({ rev, n }), version(n), trying(), stop(), saved(state), docs(head), owner }, where
 * trying() runs the kept text in the card, stop() puts the saved version back and saved() opens the new one. closed(): it's shut.
 */
export function openEditor({ el, fill, icon, iconButton, setIcon, openMenu }, state, store, closed) {
  let { rev, baseCode } = state.draft,
    version = state.version,
    versions = state.versions,
    ports = state.ports,
    more = state.draft.ports;
  let offer = null,
    newer,
    tried = false,
    shut = false,
    timer = 0,
    dirty = false,
    line = 0,
    stuck = false,
    asking = null,
    looking = 0,
    lookedRev = 0; // lookedRev: what the server had it as. looking: the version that was opened from elsewhere to look at, and nothing was done with it since
  let sending = Promise.resolve(),
    going = 0; // going: how often the text is on its way to the server

  // ---------- its parts ----------
  const code = makeCode(
    { el, fill, icon, iconButton, openMenu },
    {
      label: `Code of ${state.name}`,
      changed: () => {
        looking = 0;
        dirty = true;
        clearTimeout(timer);
        timer = setTimeout(keep, store.owner ? PAUSE : GUEST_PAUSE);
        status();
      },
    },
  );
  const about = el('small'),
    said = el('span', { class: 'card-said', role: 'status' });
  const problem = el('p', { class: 'card-said bad', role: 'alert', hidden: true }),
    strip = el('div', { class: 'editor-offer card-fade', role: 'status', hidden: true });
  const review = el('div', { class: 'editor-review', hidden: true }),
    past = el('div', { class: 'editor-past', hidden: true });
  const run = iconButton('play', 'Try it', busy(tryIt), {
    class: 'icon card-go',
    title: 'Try it in the card, without saving (Ctrl or ⌘ and Enter)',
  });
  const undo = iconButton('undo', 'Back to the saved code', busy(dropIt)),
    old = iconButton('history', 'Card version history', showPast, { 'aria-expanded': 'false' });
  const book = store.owner
    ? iconButton('book', 'Docs for making cards', busy(showDocs), { 'aria-expanded': 'false' })
    : null;
  const save = el(
    'button',
    { type: 'button', class: 'editor-save', title: 'Save a new version (Ctrl or ⌘ and S)', onclick: busy(saveIt) },
    'Save',
  );
  const tip = el(
    'span',
    { class: 'card-tip', id: 'editor-tip', role: 'tooltip' },
    `While you try code, this card saves nothing, uses no API key and starts no Semantic card. What you haven’t saved is kept here when you close. ${store.owner ? 'An agent connected to Hetu can read this code, and what it changes waits here for your yes.' : 'This is your own copy, so nobody else’s card changes. Hetu keeps its last 10 versions.'}`,
  );
  const bar = el(
    'div',
    { class: 'card-bar' },
    run,
    undo,
    old,
    book,
    ...code.tools,
    el(
      'span',
      { class: 'card-info' },
      iconButton('info', 'About', undefined, { 'aria-expanded': 'false', 'aria-describedby': 'editor-tip' }),
      tip,
    ),
    said,
    save,
  );
  const middle = el('div', { class: 'editor-middle' }, el('div', { class: 'card-swap' }, code.root, review, past));
  const root = el(
    'aside',
    { class: 'editor', 'aria-label': `Code of ${state.name}` },
    el(
      'header',
      { class: 'pane-bar' },
      el('span', { class: 'badge' }, icon('code')),
      el('h2', { class: 'title' }, state.name),
      about,
      el('span', { class: 'tools' }, iconButton('close', 'Close the editor', busy(close))),
    ),
    middle,
    problem,
    strip,
    bar,
  );

  /** A press that shows it's working, and does nothing twice. */
  function busy(fn) {
    let on = false;
    return async (e) => {
      const b = e?.currentTarget;
      if (on) return;
      on = true;
      b?.setAttribute('aria-busy', 'true');
      try {
        await fn(e);
      } finally {
        on = false;
        b?.removeAttribute('aria-busy');
      }
    };
  }
  const say = (text) => {
    said.textContent = text;
  };
  const unsaved = () => code.value !== baseCode || !!more;
  function status(text) {
    about.textContent = `Version ${looking || version}`;
    undo.disabled = !unsaved();
    save.disabled = !unsaved();
    say(text ?? (unsaved() ? 'Not saved' : ''));
  }
  /** What went wrong, with the way to its line. */
  function wrong(text) {
    line = lineIn(text);
    code.unmark();
    fill(
      problem,
      text,
      line
        ? el(
            'button',
            {
              type: 'button',
              onclick: () => {
                show(code.root);
                code.goTo(line);
              },
            },
            `Go to line ${line}`,
          )
        : null,
    );
    problem.hidden = !text || !review.hidden;
    if (line && text) code.goTo(line, false);
  }
  /** One of the three things the middle can show. */
  function show(what) {
    for (const x of [code.root, review, past]) x.hidden = x !== what;
    old.setAttribute('aria-expanded', String(what === past));
    for (const b of code.tools) b.disabled = what !== code.root;
    bar.hidden = what === review;
    if (bar.hidden) problem.hidden = true;
    else problem.hidden = !problem.textContent;
    if (what === code.root) offering();
  }

  // The docs, beside the code where the editor is wide enough, and over it where it isn't. What was typed stays as it is.
  let docs = null;
  async function showDocs() {
    try {
      docs ||= await store.docs([iconButton('close', 'Back to the code', closeDocs)]);
    } catch {
      return wrong('The docs couldn’t be loaded just now. Try again in a moment.');
    }
    if (docs.root.isConnected) return closeDocs();
    middle.append(docs.root);
    middle.classList.add('with-docs');
    book.setAttribute('aria-expanded', 'true');
    docs.focus();
  }
  function closeDocs() {
    docs.root.remove();
    middle.classList.remove('with-docs');
    book.setAttribute('aria-expanded', 'false');
    code.focus();
  }

  // ---------- keeping the text ----------
  /** What was put into the text that wasn't typed here, by version or offer, until the server has noted it. */
  const brought = new Set();
  /** Send something to the server, one after the other. */
  const send = (body, how = store.draft) => {
    const words = typeof body === 'function';
    if (words) going++;
    return (sending = sending
      .then(async () => {
        const full = typeof body === 'function' ? body() : body,
          r = await how(full);
        if (r.ok) for (const x of full.mixed || []) brought.delete(x);
        // rev is of the text that's shown here. A later one in the answer to a look for news is another window's text: taking it over would let the next key here write over that.
        if (r.ok && r.draft && how === store.draft && full.code === undefined && r.draft.rev !== rev)
          return elsewhere();
        if (r.ok && r.draft) {
          rev = r.draft.rev;
          if (r.draft.ports !== undefined) more = r.draft.ports;
        }
        if (r.ok && r.version) news(r);
        return r;
      })
      .finally(() => {
        if (words) going--;
      }));
  };
  /** Another window writes this code now, and what it wrote is what's kept. This one stops keeping, and says so. */
  function elsewhere() {
    const error =
      'This code is being edited in another window too. Close the editor in one of them, then open it here again.';
    stuck = true;
    clearTimeout(timer);
    status();
    wrong(error);
    return { ok: false, status: 409, error };
  }
  const text = () => ({ rev, code: code.value, ...(brought.size ? { mixed: [...brought] } : {}) });
  async function keep() {
    clearTimeout(timer);
    if (!dirty || stuck) return true;
    dirty = false;
    const r = await send(text);
    if (r.ok) return true;
    dirty = true;
    if (r.status === 409) stuck = true;
    else if (!shut && (!r.status || r.status >= 500 || r.status === 429)) timer = setTimeout(keep, 5000);
    wrong(r.error || 'What you typed couldn’t be kept just now.');
    return false;
  }

  // ---------- trying, saving, going back ----------
  async function tryIt() {
    wrong('');
    say('Starting…');
    show(code.root);
    clearTimeout(timer);
    dirty = false;
    const r = await send(() => ({ ...text(), run: true }));
    if (!r.ok) {
      stuck ||= r.status === 409;
      dirty = r.status !== 400;
      status();
      return wrong(r.error);
    }
    tried = true;
    status(unsaved() ? 'Trying it, not saved' : 'Trying it');
    store.trying(r.draft.rev, r.kind);
  }
  async function saveIt() {
    if (!unsaved()) {
      status('Nothing new to save');
      return true;
    }
    wrong('');
    say('Saving…');
    clearTimeout(timer);
    dirty = false;
    const r = await send(text, store.save);
    if (r.status === 409 && r.newer !== undefined) {
      dirty = true;
      status();
      newer = { code: r.newer, version: r.version };
      look();
      return false;
    }
    if (!r.ok) {
      stuck ||= r.status === 409;
      dirty = true;
      status();
      wrong(r.error);
      return false;
    }
    settle(r);
    tried = false;
    status(`Saved as version ${version}`);
    store.saved(r);
    return true;
  }
  /** Take the server's word for what's saved now. */
  function settle(r) {
    looking = 0;
    ({ version, versions, ports } = r);
    ({ rev, baseCode } = r.draft);
    more = r.draft.ports;
    newer = undefined;
  }
  async function dropIt() {
    const typed = dirty;
    clearTimeout(timer);
    dirty = false;
    const r = await send(() => ({ rev }), store.drop);
    if (!r.ok) {
      if (r.status === 409) {
        stuck = true;
        dirty = typed;
      }
      return wrong(r.error);
    }
    brought.clear();
    settle(r);
    show(code.root);
    code.set(r.draft.code, true);
    clearTimeout(timer);
    dirty = false;
    wrong('');
    if (tried) {
      tried = false;
      store.stop();
    }
    status('Back to the saved code');
    offering();
  }
  /** Close it, once they have said what to do with code that isn't saved. Called twice, it asks once. */
  function close() {
    return (asking ||= mayGo().finally(() => {
      asking = null;
    }));
  }
  async function mayGo() {
    if (dirty && !stuck) await keep();
    if (shut || (stuck && !dirty)) return end(); // stuck with nothing typed since: another window has it all
    // Nothing of theirs is in it, and the version stays kept: no question, and the next time the editor opens with the card's own code.
    if (looking && !dirty) {
      const r = await send({ rev: lookedRev, n: looking }, store.dropLook);
      // Refused for other text, it's being written in another window: that stays, and nothing of this one is lost. An agent's change that waits is kept with this text, so with one it asks.
      if (shut) return;
      if (looking && !dirty && (r.ok || (r.status === 409 && !r.waits))) return end();
      if (r.waits) await send({});
    }
    if (unsaved() || dirty) {
      const answer = await askUnsaved(
        { el, iconButton },
        {
          title: 'Save your code?',
          text: `The card still runs version ${version}. ${dirty ? 'What you typed last couldn’t be kept, so closing without saving loses it.' : 'If you don’t save, your code waits here for the next time you open it.'}`,
        },
      );
      if (!answer || (answer === 'save' && !(await saveIt()))) return;
    }
    end();
  }
  /** Close it without asking, as when its card is gone. What was typed last goes along. Answers whether something isn't saved. */
  function end() {
    if (shut) return false;
    const left = unsaved(),
      last = dirty && !stuck;
    shut = true;
    clearTimeout(timer);
    clearInterval(looks);
    document.removeEventListener('visibilitychange', leaving);
    stopHold();
    if (last)
      send(() => ({ ...text(), closed: true })).then((r) => {
        if (!r.ok) send({ closed: true });
      });
    else send({ closed: true });
    if (tried) store.stop();
    root.classList.add('leaving');
    setTimeout(() => root.remove(), 200);
    closed();
    return left;
  }

  // ---------- older versions ----------
  function showPast() {
    if (!past.hidden) return show(code.root);
    fill(
      past,
      el(
        'ol',
        {},
        versions.map((v) =>
          el(
            'li',
            {},
            el(
              'button',
              { type: 'button', onclick: busy(() => bringBack(v)), 'aria-current': v.n === version ? 'true' : null },
              el('b', {}, `Version ${v.n}`),
              el(
                'small',
                {},
                `${{ you: 'You', file: 'From a file' }[v.by] || 'Claude'}, ${when(v.at)}${v.n === version ? ', now on your boards' : ''}`,
              ),
            ),
          ),
        ),
      ),
    );
    show(past);
    past.querySelector('button')?.focus();
  }
  /** only: it's only to look at, so far. */
  async function bringBack(v, only = false) {
    const r = await store.version(v.n);
    if (!r.ok) return wrong(r.error || 'That version couldn’t be opened just now.');
    brought.add(v.n);
    show(code.root);
    code.set(r.code, true);
    const put = code.value;
    wrong('');
    clearTimeout(timer);
    dirty = false;
    const k = await send(() => ({ ...text(), from: v.n }));
    if (!k.ok) {
      dirty = true;
      return wrong(k.error);
    }
    lookedRev = k.draft.rev;
    looking = only && code.value === put ? v.n : 0; // they may have typed meanwhile
    const said = typeof v.n === 'string' ? `Version ${r.version} of ${r.name}: its code` : `Version ${v.n}’s code`;
    status(v.n === version ? undefined : `${said}. Save to go back to it`);
  }

  // ---------- an agent's change, and code saved elsewhere ----------
  function news(r) {
    offer = r.offer || null;
    if (r.version !== version) {
      version = r.version;
      ports = r.ports;
      status(said.textContent || undefined);
    }
    newer = r.newer === undefined ? undefined : { code: r.newer, version: r.version };
    // Nothing typed here: the newer code simply comes in.
    if (newer && !unsaved() && !dirty) {
      const n = newer;
      newer = undefined;
      brought.add(n.version);
      code.set(n.code);
      baseCode = n.code;
      send(() => ({ ...text(), base: n.version }));
      status(`Version ${n.version} came in`);
    }
    offering();
  }
  const coming = () =>
    newer ? offers(baseCode, code.value, newer.code) : offer ? offers(offer.base, code.value, offer.code) : [];
  const listed = (side, theirs) => {
    const mine = new Set((more || ports)[side].map((p) => p.name));
    return theirs[side].filter((p) => !mine.has(p.name)).map((p) => `“${p.name}”`);
  };
  /** What a suggestion does to the card's ports, in words. */
  function portsNote(o) {
    if (!o?.ports) return '';
    const now = more || ports,
      lost = [...now.in, ...now.out]
        .filter((p) => ![...o.ports.in, ...o.ports.out].some((x) => x.name === p.name))
        .map((p) => `“${p.name}”`),
      [ins, outs] = [listed('in', o.ports), listed('out', o.ports)];
    return [
      ins.length ? `It adds the inlet ${ins.join(', ')}.` : '',
      outs.length ? `It adds the outlet ${outs.join(', ')}.` : '',
      lost.length ? `It takes away ${lost.join(', ')}, and a cord there comes out when you save.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
  /** The line that says something is waiting. */
  function offering() {
    const list = coming(),
      note = newer ? '' : portsNote(offer);
    if (offer && !newer && !list.length && !note) {
      const id = offer.id;
      offer = null;
      send({ took: id });
    } // the text has it already
    if (newer && !list.length) {
      const n = newer;
      newer = undefined;
      baseCode = n.code;
      send(() => ({ ...text(), base: n.version }));
      status();
    }
    strip.hidden = !(newer || offer) || !review.hidden;
    if (strip.hidden) return;
    const words = newer
      ? `Version ${newer.version} was saved elsewhere, with ${count(list.length, 'change')}.`
      : `Claude suggests ${list.length ? count(list.length, 'change') : 'other ports'}.`;
    if (strip.dataset.said === words) return;
    strip.dataset.said = words;
    fill(
      strip,
      el('p', {}, words),
      el('button', { type: 'button', class: 'yes', onclick: look }, 'Look'),
      newer ? null : el('button', { type: 'button', onclick: busy(() => leave(offer)) }, 'No thanks'),
    );
  }
  async function leave(o) {
    offer = null;
    show(code.root);
    const r = await send({ left: o.id });
    if (!r.ok) wrong(r.error);
    code.focus();
  }
  /** The changes one by one, each with a tick. */
  function look() {
    const n = newer,
      o = n ? null : offer,
      list = coming(),
      note = portsNote(o),
      full = code.value.split('\n');
    if (!n && !o) return;
    const row = (sign, t) =>
      el('p', { class: sign === '+' ? 'line-in' : sign === '−' ? 'line-out' : '' }, el('i', {}, sign), t || ' ');
    const ticks = list.map((x) => el('input', { type: 'checkbox', checked: !x.clash }));
    const agree = el(
      'button',
      {
        type: 'button',
        class: 'editor-save',
        onclick: busy(async () => {
          const text_ = take(
            full.join('\n'),
            list.filter((_, i) => ticks[i].checked),
          );
          looking = 0;
          brought.add(n ? n.version : o.id);
          show(code.root);
          code.set(text_, true);
          clearTimeout(timer);
          dirty = false;
          const r = await send(() => ({ ...text(), ...(n ? { base: n.version } : { took: o.id }) }));
          if (!r.ok) {
            dirty = true;
            return wrong(r.error);
          }
          if (n) {
            baseCode = n.code;
          }
          status();
          if (o) await tryIt();
        }),
      },
      n ? 'Join them' : 'Use them',
    );
    const mark = () => {
      agree.disabled = !n && !note && !ticks.some((t) => t.checked);
    };
    for (const t of ticks) t.addEventListener('change', mark);
    mark();
    fill(
      review,
      el(
        'div',
        { class: 'editor-changes', tabindex: '0' },
        el(
          'p',
          { class: 'quiet' },
          n
            ? `Version ${n.version} was saved while you were editing. Tick what to take from it. What you leave out is gone once you save.`
            : `What Claude would change in your code. Tick what you want. ${note}`,
        ),
        list.map((x, i) =>
          el(
            'section',
            {},
            el(
              'label',
              {},
              ticks[i],
              el('b', {}, `Line ${x.from + 1}`),
              x.clash ? el('span', { class: 'bad' }, 'You changed this too. Taking it undoes yours.') : null,
            ),
            el(
              'div',
              { class: 'editor-diff' },
              full.slice(Math.max(0, x.from - 2), x.from).map((t) => row(' ', t)),
              x.gone.map((t) => row('−', t)),
              x.come.map((t) => row('+', t)),
              full.slice(x.from + x.gone.length, x.from + x.gone.length + 2).map((t) => row(' ', t)),
            ),
          ),
        ),
      ),
      el(
        'div',
        { class: 'editor-answer' },
        agree,
        el(
          'button',
          {
            type: 'button',
            onclick: () => {
              show(code.root);
              code.focus();
            },
          },
          'Later',
        ),
        n ? null : el('button', { type: 'button', onclick: busy(() => leave(o)) }, 'No thanks'),
      ),
    );
    strip.hidden = true;
    show(review);
    agree.focus();
  }

  root.addEventListener('keydown', (e) => {
    e.stopPropagation(); // the board's own keys stay out of it
    if (docs?.root.contains(e.target)) {
      if (e.key === 'Escape') closeDocs();
      return;
    }
    if (e.isComposing || code.keys(e)) return;
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (review.hidden) run.click();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (review.hidden) save.click();
    } else if (e.key === 'Escape' && code.root.hidden) {
      show(code.root);
      code.focus();
    }
  });
  const looks = setInterval(() => {
    if (!stuck) send({});
  }, LOOK);
  const leaving = () => {
    if (document.visibilityState === 'hidden' && !shut) keep();
  }; // a phone may never come back to a page it left
  document.addEventListener('visibilitychange', leaving);
  const stopHold = holdPage(() => {
    const lost = dirty || stuck || going > 0;
    if (dirty) keep();
    return lost;
  }); // only for the moment before it's kept
  store.put(root);
  code.set(state.draft.code);
  status();
  if (state.draft.problem) wrong(state.draft.problem);
  news(state);
  code.focus();
  return {
    root,
    name: state.name,
    close,
    end,
    /** Bring version n back into the editor, as from the list of versions. What isn't saved stays: then it answers why not. */
    past: (n) => {
      if (unsaved() && !looking)
        return 'There’s code here that isn’t saved. Save it or undo it first, then open the older version.';
      bringBack({ n }, true).catch((e) => console.error(e));
      return '';
    },
    /** Something went wrong in the card. trying: in the code being tried, so an agent may read it. */
    problem(t, trying) {
      wrong(t);
      if (trying && t) send({ problem: t });
    },
  };
}
