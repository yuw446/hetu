// The code of one part of a repository, in a panel beside its board (repo.js opens it, and only then is this file loaded). It
// shows the real files, as they were at the board's commit, and says whether they've changed on GitHub since. A file that
// needs nothing else can also run: in a sealed page of its own (src/custom/code-run.js), once Fran has let that repo's code run.
import { makeCode } from '../custom/code.js';
import { safe, keyboard } from '../settings/safe.js';
import { startIn } from '../shared/typing.js';

const LATE = 2000,
  SLACK = 2500; // ms the code may take, and what the page around it gets on top
const NOW = { same: 'same on GitHub', changed: 'newer on GitHub', gone: 'gone on GitHub' };
const TEXT = /^(?:text|str|string|s|said|line|input|raw|query|name|word)$/i;
/** What was typed, as code would have it: 12, true, null and [1, 2] as they look, anything else as text. */
export const typed = (s) => {
  const t = s.trim();
  if (!t) return undefined;
  try {
    return JSON.parse(t);
  } catch {
    return s;
  }
};
/** What a field starts with: what the code itself would take, or today for one that's called that. */
export const startOf = (a, now = new Date()) =>
  a.value ??
  (a.name === 'today'
    ? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    : '');
/** The answer of the sealed page, which could be anything: { rows } or { error }. */
export function answerOf(said) {
  let a;
  try {
    a = JSON.parse(said);
  } catch {
    /* as below */
  }
  if (typeof a?.error === 'string') return { error: `The code stopped: ${a.error.slice(0, 500)}` };
  if (!Array.isArray(a?.rows)) return { error: 'It gave no answer that can be shown.' };
  return {
    rows: a.rows
      .slice(0, 40)
      .filter((r) => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string')
      .map(([k, v]) => [k.slice(0, 80), v.slice(0, 1500)]),
  };
}
const okKey = (from) => `hetu-code-ok:${from.repo}:${from.commit}`;
const allowed = (from) => {
  try {
    return !!localStorage.getItem(okKey(from));
  } catch {
    return false;
  }
};

/**
 * part: { name, code: [{ file, lines, run? }], line? }, line being where to start in its one file. from: { repo, commit }, or null for a card's own code, which isn't on GitHub and doesn't run here. load(file) → { ok, text, now, runner, error },
 * runner being the sealed page's address. closed(): it's shut. add(range), for X-ray: what's highlighted goes into its question, and asked() → the stretches that are in it. Answers { root, close(), mark() }.
 */
export function openCode({ el, fill, iconButton, icon, openMenu }, { part, from, load, put, closed, add, asked }) {
  const files = new Map(); // file → what load() answered
  let at = '',
    frame = null,
    wire = null,
    ready = null,
    n = 0,
    waiting = null,
    ok = !safe.on() && !!from && allowed(from),
    turn = 0;

  const code = makeCode(
    { el, fill, icon, iconButton, openMenu },
    {
      label: `Code of ${part.name}`,
      fixed: true,
      add:
        add &&
        ((r) => {
          add(r);
          code.letGo();
        }),
    },
  );
  const mark = () => {
    if (asked && files.has(at)) code.ask(asked());
  };
  const can = part.code.filter((x) => x.run),
    other = part.code.filter((x) => !x.run),
    option = (x) => el('option', { value: x.file }, x.file);
  const pick = el(
    'select',
    { 'aria-label': 'File', onchange: () => open(pick.value) },
    ...(can.length && other.length
      ? [
          el('optgroup', { label: 'Can run here' }, can.map(option)),
          el('optgroup', { label: 'To read' }, other.map(option)),
        ]
      : part.code.map(option)),
  );
  const link = el(
    'a',
    {
      class: 'icon',
      target: '_blank',
      rel: 'noopener noreferrer',
      'aria-label': 'Open this file on GitHub',
      title: 'Open this file on GitHub',
    },
    icon('open'),
  );
  const said = el('span', { class: 'card-said', role: 'status' }),
    bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true });
  const run = el('section', { class: 'code-run', 'aria-label': 'Run it', hidden: true }),
    seat = el('div', { class: 'code-run-frame', 'aria-hidden': 'true' });
  const tip = el(
    'span',
    { class: 'card-tip', id: 'code-tip', role: 'tooltip' },
    !from
      ? 'This is the card’s code as it runs now. It’s only to read here.'
      : 'This is the repo’s own code, at the commit the board was made from. A file can run here when all it does is work on what it’s given. It runs sealed in this browser, for 2 seconds at most: no network, no files, nothing of Hetu’s. A number, true or [1, 2] is taken as such, and anything else as text.',
  );
  const root = el(
    'aside',
    { class: 'editor', 'aria-label': `Code of ${part.name}` },
    el(
      'header',
      { class: 'pane-bar' },
      el('span', { class: 'badge' }, icon('code')),
      el('h2', { class: 'title' }, part.name),
      from ? el('small', {}, from.commit.slice(0, 7)) : null,
      el(
        'span',
        { class: 'tools' },
        from ? link : null,
        iconButton('close', 'Close the code', () => close()),
      ),
    ),
    el('div', { class: 'code-file' }, pick),
    el('div', { class: 'card-swap' }, code.root),
    run,
    bad,
    seat,
    el(
      'div',
      { class: 'card-bar' },
      ...code.tools,
      el(
        'span',
        { class: 'card-info' },
        iconButton('info', 'About', undefined, { 'aria-expanded': 'false', 'aria-describedby': 'code-tip' }),
        tip,
      ),
      said,
    ),
  );
  const trouble = (text) => {
    bad.textContent = text;
    bad.hidden = !text;
  };

  async function get(file) {
    if (!files.has(file)) {
      const r = await load(file);
      if (!r.ok) return r;
      files.set(file, r);
    }
    return files.get(file);
  }
  async function open(file) {
    const mine = ++turn,
      x = part.code.find((y) => y.file === file);
    at = file;
    pick.value = file;
    trouble('');
    drop();
    run.hidden = true;
    code.set('');
    if (from)
      link.href = `https://github.com/${from.repo}/blob/${from.commit}/${file.split('/').map(encodeURIComponent).join('/')}`;
    said.textContent = 'Reading';
    said.title = '';
    said.classList.remove('bad');
    const r = await get(file);
    if (mine !== turn) return;
    if (!r.ok) {
      said.textContent = '';
      return trouble(r.error);
    }
    code.set(r.text, false, file);
    mark();
    said.textContent = [x.run ? '' : 'Only to read', NOW[r.now]].filter(Boolean).join(', ');
    said.title = x.run ? '' : 'It needs a server, a page, a package or more than text, so it can’t run here.';
    said.classList.toggle('bad', r.now === 'changed' || r.now === 'gone');
    if (x.run) draw(x.run);
    if (part.line) code.show(part.line);
  }

  // ---------- running it ----------
  /** Take the sealed page out, with whatever runs in it. */
  function drop() {
    wire?.close();
    frame?.remove();
    wire = frame = ready = null;
    waiting?.({ late: true });
    waiting = null;
  }
  function seal() {
    if (ready) return ready;
    frame = el('iframe', {
      src: files.get(at).runner,
      title: 'Where the code runs',
      sandbox: 'allow-scripts',
      referrerpolicy: 'no-referrer',
      tabindex: '-1',
    });
    const mine = keyboard.page(frame, { stop: drop, out: drop });
    ready = new Promise((done) => {
      const hello = (e) => {
        if (e.source !== mine.contentWindow || e.origin !== 'null' || e.data?.hetu !== 'code-run' || !e.ports[0])
          return;
        removeEventListener('message', hello);
        wire = e.ports[0];
        wire.onmessage = ({ data }) => {
          if (data?.n === n) {
            const go = waiting;
            waiting = null;
            go?.(data);
          }
        };
        done();
      };
      addEventListener('message', hello);
    });
    fill(seat, frame);
    return ready;
  }
  /** Have it do one thing: { rows } or { error }. */
  async function ask(how, fn, args) {
    const got = await Promise.all(how.files.map(get)),
      no = got.find((r) => !r.ok);
    if (no) return { error: no.error };
    const imports = new Map(how.imports),
      job = {
        files: how.files.map((file, i) => ({ file, text: got[i].text, imports: imports.get(file) || [] })),
        fn,
        args,
      };
    const answer = await new Promise((done) => {
      waiting?.({ late: true });
      waiting = done;
      const mine = ++n;
      // The page ends it in time. If the page itself says nothing, it's taken out.
      setTimeout(() => {
        if (mine === n && waiting === done) drop();
      }, LATE + SLACK);
      seal().then(() => {
        if (mine === n && waiting === done) wire.postMessage({ n: mine, job, ms: LATE });
      });
    });
    return answer.late
      ? { error: 'It took more than 2 seconds, so it was stopped.' }
      : answer.failed
        ? { error: 'It stopped by itself.' }
        : answerOf(answer.said);
  }

  function draw(how) {
    run.hidden = false;
    if (!ok) {
      const go = el(
        'button',
        {
          type: 'button',
          class: 'editor-save',
          onclick: () => {
            ok = true;
            if (!safe.on())
              try {
                localStorage.setItem(okKey(from), '1');
              } catch {}
            draw(how);
            startIn(run.querySelector('input'), run);
          },
        },
        'Let it run',
      );
      return fill(
        run,
        el(
          'div',
          { class: 'code-run-ask', 'data-asks': '' },
          el(
            'p',
            {},
            `This file can run by itself. It’s code from ${from.repo}, and runs sealed off: no network, no files, and only what you type.`,
          ),
          go,
        ),
      );
    }
    const start = how.does.find((d) => TEXT.test(d.args[0].name)) || how.does[0];
    const which = el(
      'select',
      { 'aria-label': 'What it does', onchange: () => fields(which.value) },
      how.does.map((d) => el('option', { value: d.name }, d.name)),
    );
    const go = iconButton('play', 'Run it', null, { class: 'icon card-go' }),
      put = el('div', { class: 'card-fields' }),
      out = el('dl', { class: 'code-run-out', role: 'status' });
    go.type = 'submit';
    let now = start;
    function fields(name) {
      now = how.does.find((d) => d.name === name);
      which.value = name;
      trouble('');
      fill(out);
      const one = (a) =>
        el(
          'label',
          { class: 'card-field' },
          el('span', {}, a.name),
          (a.input = el('input', {
            type: 'text',
            value: startOf(a),
            autocomplete: 'off',
            autocapitalize: 'off',
            spellcheck: 'false',
          })),
        );
      now = { ...now, args: now.args.map((a) => (a.fields ? { fields: a.fields.map((f) => ({ ...f })) } : { ...a })) };
      fill(put, now.args.flatMap((a) => a.fields || [a]).map(one));
      const line =
        files
          .get(at)
          .text.split('\n')
          .findIndex((l) => l.startsWith('export') && new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`).test(l)) + 1;
      if (line) code.show(line);
    }
    async function press(e) {
      e.preventDefault();
      if (go.getAttribute('aria-busy')) return;
      go.setAttribute('aria-busy', 'true');
      trouble('');
      const read = (a) => typed(a.input.value),
        mine = turn,
        r = await ask(
          how,
          now.name,
          now.args.map((a) =>
            a.fields
              ? Object.fromEntries(a.fields.map((f) => [f.name, read(f)]).filter(([, v]) => v !== undefined))
              : read(a),
          ),
        );
      go.removeAttribute('aria-busy');
      if (mine !== turn || !root.isConnected) return;
      if (r.error) {
        fill(out);
        return trouble(r.error);
      }
      fill(
        out,
        r.rows.flatMap(([k, v], i) => [
          k ? el('dt', {}, k) : null,
          el('dd', { class: `${k ? '' : 'wide'}${i ? '' : ' first'}` }, v),
        ]),
      );
    }
    fill(
      run,
      el(
        'form',
        { onsubmit: press, onkeydown: (e) => e.stopPropagation() },
        el('div', { class: 'code-run-top' }, which, go),
        put,
      ),
      out,
    );
    fields(start.name);
  }

  function close() {
    if (!root.isConnected) return;
    turn++;
    drop();
    root.remove();
    closed();
  }
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    else code.keys(e);
    e.stopPropagation();
  });
  put(root);
  open((can[0] || part.code[0]).file);
  return { root, close, mark };
}
