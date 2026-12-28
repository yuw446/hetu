// Connected apps, in a window of their own (window.js): every app at the left, and the chosen one beside it with which agents may use it and which of its tools.
// A sign-in happens on the app's own page and is kept on the server (src/agents/app-links.js). Nothing of it comes here. What an app says of itself is only ever put in as text.
import { api } from '../shared/api.js';
import { icon } from '../shared/icons.js';
import { appWhole } from './linked-all.js';
import { appRows } from './linked-rows.js';
import { handForm } from './linked-hand.js';
import { openWindow } from './window.js';
import { startIn } from '../shared/typing.js';

const HUES = { notion: 250, todoist: 25, gmail: 150 };
const call = async (path = '', method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/linked${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const day = (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });

/** Opens it. over: it lies on Settings. at: begin with this app, by its id, or with adding one of this kind. */
export function openLinked({ el, fill, iconButton, over = false, at = '', restore }) {
  const { dialog, list, page, hear, parts } = openWindow({
    el,
    iconButton,
    name: 'linked-win',
    title: 'Connected apps',
    size: 'settings-win',
    over,
    restore,
    about:
      'Sign in to an app once, and let the agents you choose use it. An agent never sees the sign-in, and asks you before it changes something there.',
  });
  const { info, words, line, knob } = parts;
  let state = null,
    chosen = '';
  const mark = (a) =>
    HUES[a.kind] === undefined
      ? el('span', { class: 'key-mark' }, icon('globe'))
      : el('span', { class: 'key-mark', style: { '--hue': HUES[a.kind] }, 'aria-hidden': 'true' }, a.name.slice(0, 1));
  const say = (text) => el('p', { class: 'quiet win-note' }, text);
  const find = (id) => state.apps.find((a) => a.id === id);
  /** What the server answered: the whole list as it is now, when it has it. */
  const took = (r) => {
    if (r.apps) state = r;
    return r.ok;
  };

  // ---------- the list ----------
  const add = el(
    'button',
    { type: 'button', class: 'win-item win-last', onclick: () => adding() },
    icon('plus'),
    el('span', {}, 'Connect an app'),
  );
  function drawList() {
    fill(
      list,
      (state?.apps || []).map((a) =>
        el(
          'button',
          {
            type: 'button',
            class: 'win-item',
            'data-app': a.id,
            'aria-current': a.id === chosen ? 'page' : null,
            onclick: () => show(a.id),
          },
          mark(a),
          el(
            'span',
            {},
            el('b', {}, a.name),
            el('small', { class: a.over ? 'bad' : null }, a.over ? 'Signed out' : a.host),
          ),
        ),
      ),
      add,
    );
    if (chosen) add.removeAttribute('aria-current');
    else add.setAttribute('aria-current', 'page');
  }

  // ---------- one app ----------
  function show(id, said = '') {
    const a = find(id);
    if (!a) return adding();
    chosen = id;
    drawList();
    const {
        node: under,
        say: tell,
        back,
      } = line(el('small', {}, `${a.host}${a.place && a.place !== a.host ? ` · signed in at ${a.place}` : ''}`)),
      foot = el('div', { class: 'win-foot' });
    /** A switch that saves with the server. path, body(on): what it asks for. then(on): it's kept. */
    const flip = (key, on, path, body, then = () => {}) => {
      let why = '';
      return knob({
        id: key,
        on,
        failed: (text) => (text ? tell(why || text, { bad: true }) : back()),
        set: async (next) => {
          const r = await call(`/${id}/${path}`, 'PUT', body(next));
          why = r.error || '';
          if (!took(r)) return false;
          then(next);
          return true;
        },
      });
    };
    const agents = [
      ...state.agents,
      ...a.lets
        .filter((c) => !state.agents.some((x) => x.conn === c))
        .map((conn) => ({ conn, name: 'An AI that left' })),
    ];
    const whole = appWhole({
      ...{ el, fill, words, info, flip, foot },
      now: () => find(id) ?? a,
      usual: () => usual(),
      async send(body) {
        const r = await call(`/${id}/tools`, 'PUT', body),
          at = page.querySelector('.win-rows')?.scrollTop ?? 0;
        if (chosen !== id || !dialog.open) return void took(r);
        if (!took(r)) await refresh(); // the app may have changed them
        show(id);
        if (chosen !== id) return;
        page.querySelector('.win-rows').scrollTop = at;
        page.querySelector('.app-bar button')?.focus({ preventScroll: true });
        const says = page.querySelector('.app-bar small');
        if (r.ok) return hear(says.textContent);
        says.className = 'bad';
        says.textContent = r.error || 'That didn’t save. Try again.';
        hear(says.textContent);
      },
    });
    const { agentRow, toolRow, asks } = appRows({
      ...{ el, app: a, call, took, flip, tell, back, find },
      changed: () => whole.draw(),
    });
    const mine = a.tools.map((t, i) => ({ t, i })).filter(({ t }) => t.state !== 'barred'),
      looks = mine.filter(({ t }) => t.does === 'looks'),
      alters = mine.filter(({ t }) => t.does !== 'looks'),
      out = a.tools.length - mine.length + a.lost;
    const rows = el(
      'div',
      { class: 'win-rows' },
      el(
        'div',
        { class: 'key-top-row' },
        mark(a),
        el('div', { class: 'set-what' }, el('h3', {}, a.name), under),
        el(
          'span',
          { class: `key-state${a.over ? ' bad' : a.used ? '' : ' new'}` },
          a.over ? 'Signed out' : a.used ? `Used ${day(a.used)}` : 'Not used yet',
        ),
      ),
      a.over
        ? el(
            'p',
            { class: 'bad win-note' },
            'The app ended this sign-in. What you chose below stays for when you sign in again.',
          )
        : null,
      el(
        'div',
        { class: 'key-users app-rows' },
        el('h4', {}, 'Agents that may use it'),
        agents.length ? el('ul', {}, agents.map(agentRow), whole.ahead(asks)) : say('No AI is connected to Hetu yet.'),
      ),
      mine.length ? whole.bar : null,
      el(
        'div',
        { class: 'key-users app-rows' },
        el(
          'h4',
          {},
          'What they can look up',
          a.kind === 'custom'
            ? info(
                'app-tools-tip',
                'About these tools',
                'Hetu doesn’t know this app, so an agent asks before it uses a tool, and you see everything that would be sent. You can say yes once, or for a session in that one tool. What a tool does is only the app’s word.',
              )
            : info(
                'app-tools-tip',
                'About these tools',
                `Hetu knows these tools and lets agents fill in only some of their fields, so they run without asking. ${a.more ?? `What an agent searches for goes to ${a.name}, where whoever runs the workspace may see it.`}`,
              ),
        ),
        looks.length ? el('ul', {}, looks.map(toolRow)) : say('Nothing here that only looks.'),
      ),
      el(
        'div',
        { class: 'key-users app-rows' },
        el(
          'h4',
          {},
          'What they can change',
          info(
            'app-changes-tip',
            'About changes',
            'An agent asks before it changes something. You can say yes once, or for a session. Deleting for good, sharing, paying and sending to people asks every time.',
          ),
        ),
        a.reads && alters.length
          ? el(
              'p',
              { class: 'quiet win-note' },
              'This sign-in only reads. ',
              words('Sign in for changes', () => signIn({ again: id, changes: true }, a.name, () => show(id))),
            )
          : null,
        alters.length ? el('ul', {}, alters.map(toolRow)) : say('Nothing here that changes something.'),
        out
          ? say(
              `${out} more ${out === 1 ? 'tool stays' : 'tools stay'} out, since Hetu hasn’t checked ${out === 1 ? 'it' : 'them'} or can’t read ${out === 1 ? 'it' : 'them'}.`,
            )
          : null,
      ),
    );
    const look = iconButton('reload', 'Look for new tools', async () => {
      look.disabled = true;
      look.setAttribute('aria-busy', 'true');
      const r = await call(`/${id}/look`, 'POST');
      if (chosen !== id || !dialog.open) return;
      if (took(r)) return show(id, 'Up to date.');
      await refresh();
      show(id);
      page.querySelector('.set-line small.card-fade').hidden = true;
      complain(r.error);
    });
    /** Says what went wrong on the page as it's drawn now. */
    const complain = (text) => {
      const at = page.querySelector('.key-top-row .set-line');
      fill(at, el('small', { class: 'bad' }, text || 'That didn’t work. Try again.'));
      hear(text || 'That didn’t work. Try again.');
    };
    const usual = () => {
      foot.classList.remove('asking', 'app-asking');
      fill(
        foot,
        look,
        el('span', { class: 'win-gap' }),
        a.over
          ? words('Sign in again', () => signIn({ again: id }, a.name, () => show(id)), { class: 'card-go' })
          : null,
        words('Disconnect', ask, { class: 'plain danger' }),
      );
    };
    function ask() {
      const keep = words('Keep', () => {
        usual();
        foot.querySelector('.danger').focus();
      });
      const go = words(
        'Disconnect',
        async () => {
          go.disabled = keep.disabled = true;
          go.setAttribute('aria-busy', 'true');
          const r = await call(`/${id}`, 'DELETE');
          if (!took(r)) {
            usual();
            return tell(r.error || 'That didn’t work. Try again.', { bad: true });
          }
          const text = `${a.name} is disconnected.${r.ended ? '' : ' Hetu forgot the sign-in, but the app didn’t confirm that it ended it. Look in the app’s own settings.'}`;
          chosen = '';
          if (state.apps[0]) show(state.apps[0].id);
          else adding();
          hear(text);
          if (r.ended) return;
          fill(page.querySelector('.app-note') ?? el('span'), text);
        },
        { class: 'plain danger' },
      );
      fill(foot, el('span', { class: 'win-ask' }, 'Disconnect? Agents can’t use it any more.'), go, keep);
      keep.focus();
    }
    usual();
    fill(page, rows, foot);
    if (said) tell(said);
  }

  // ---------- signing in ----------
  /** Ask where to sign in, and show that before going there. body: what's asked for. */
  async function signIn(body, name, back) {
    const r = await call('/begin', 'POST', body);
    if (!r.ok) return r.error || 'That didn’t work. Try again.';
    if (!dialog.open) return '';
    const go = el('a', { class: 'card-go app-go', href: r.go }, `Go to ${r.place}`, icon('open'));
    fill(
      page,
      el(
        'div',
        { class: 'win-rows' },
        el(
          'div',
          { class: 'key-top-row' },
          mark({ name, kind: body.kind }),
          el('div', { class: 'set-what' }, el('h3', {}, `Sign in to ${name}`), el('small', {}, r.host)),
        ),
        el(
          'dl',
          { class: 'app-where' },
          el('div', {}, el('dt', {}, 'The app'), el('dd', {}, r.host)),
          el('div', {}, el('dt', {}, 'You sign in at'), el('dd', {}, r.place)),
        ),
        r.place === r.host ? null : say('These are two addresses. That’s common, but go on only if you know both.'),
        r.allows
          ? say(`Hetu asks to ${new Intl.ListFormat('en-GB').format(r.allows)}, and nothing more. ${r.note ?? ''}`)
          : null,
        r.more?.length && !r.allows
          ? say(
              `${body.changes ? 'Hetu asks for this, so that agents can change things with your yes' : 'Hetu asks for more than reading, since the app names nothing that only reads'}: ${r.more.join(', ')}`,
            )
          : null,
        r.allows
          ? null
          : say(
              body.kind
                ? `${name} has no sign-in for only looking that Hetu found, so this one could already change things. Hetu asks you before an agent does.`
                : 'The app’s page says what the sign-in allows. Hetu asks you before an agent changes anything with it.',
            ),
        say('Afterwards you come back here. No agent can use the app until you let it in.'),
      ),
      el('div', { class: 'win-foot' }, el('span', { class: 'win-gap' }), words('Cancel', back), go),
    );
    go.focus();
    return '';
  }

  // ---------- adding ----------
  function adding(kind = '') {
    chosen = '';
    drawList();
    const known = state.known,
      kinds = [
        ...known,
        {
          kind: 'custom',
          name: 'Another app',
          about: 'Anything on the internet that speaks MCP, also one of your own.',
        },
      ];
    let which = (kinds.find((k) => k.kind === kind) || kinds[0]).kind;
    const field = (label, control) => el('label', { class: 'card-field' }, el('span', {}, label), control),
      input = (attrs) =>
        el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...attrs }),
      choice = (all) =>
        el(
          'select',
          {},
          Object.entries(all).map(([value, text]) => el('option', { value }, text)),
        );
    const name = input({ maxlength: '40', placeholder: 'My pantry' }),
      url = input({ inputmode: 'url', maxlength: '500', placeholder: 'https://pantry.example.com/mcp' }),
      how = choice({ signin: 'Sign in on its page', key: 'With a key', none: 'It’s open to anyone' }),
      header = choice({ bearer: 'Authorization: Bearer', 'x-api-key': 'X-API-Key', 'api-key': 'Api-Key' }),
      key = input({
        type: 'password',
        autocomplete: 'new-password',
        maxlength: '4096',
        placeholder: 'Paste the key',
        'data-1p-ignore': true,
        'data-lpignore': 'true',
      }),
      headerField = field('How it’s sent', header),
      keyField = field('Key', key),
      own = el(
        'div',
        { class: 'key-other' },
        field('Name', name),
        field('Address', url),
        field('How to get in', how),
        headerField,
        keyField,
      ),
      hand = handForm({ el, words, field, input }),
      about = el('small'),
      under = line(about),
      save = el('button', { type: 'submit', class: 'card-go' });
    const pick = el(
      'div',
      { class: 'key-kinds', role: 'group', 'aria-label': 'App' },
      kinds.map((k) =>
        el(
          'button',
          {
            type: 'button',
            class: 'key-kind',
            'data-kind': k.kind,
            onclick: () => {
              which = k.kind;
              draw();
              if (which === 'custom') startIn(name);
            },
          },
          mark(k),
          el('span', {}, k.name),
        ),
      ),
    );
    function draw() {
      const custom = which === 'custom';
      for (const b of pick.children) b.setAttribute('aria-pressed', String(b.dataset.kind === which));
      own.hidden = !custom;
      hand.draw(kinds.find((x) => x.kind === which).byHand);
      url.required = custom;
      headerField.hidden = keyField.hidden = how.value !== 'key';
      key.required = custom && how.value === 'key';
      const k = kinds.find((x) => x.kind === which);
      about.textContent = k.about;
      save.textContent = custom && how.value !== 'signin' ? 'Connect' : 'Next';
      under.back();
    }
    how.addEventListener('change', draw);
    draw();
    const form = el(
      'form',
      {
        class: 'win-form set-form',
        autocomplete: 'off',
        'aria-label': 'Connect an app',
        onsubmit: async (e) => {
          e.preventDefault();
          if (save.disabled) return;
          save.disabled = true;
          save.setAttribute('aria-busy', 'true');
          under.say('Asking the app…', { stay: true });
          const done = (problem) => {
            save.disabled = false;
            save.removeAttribute('aria-busy');
            if (problem) under.say(problem, { bad: true });
          };
          const custom = which === 'custom',
            at = url.value.trim();
          if (!custom || how.value === 'signin')
            return done(
              await signIn(
                custom ? { url: at, name: name.value } : { kind: which, ...hand.value() },
                custom ? name.value.trim() || 'the app' : kinds.find((k) => k.kind === which).name,
                adding,
              ),
            );
          const r = await call('/add', 'POST', {
            url: at,
            name: name.value,
            ...(how.value === 'key' ? { key: key.value.trim(), header: header.value } : {}),
          });
          if (!r.ok) return done(r.error || 'That didn’t work. Try again.');
          key.value = '';
          state = r;
          if (dialog.open) show(r.added, 'Connected. Now choose who may use it, and what.');
        },
      },
      el('div', { class: 'win-rows' }, pick, own, hand.node, under.node, el('p', { class: 'quiet win-note app-note' })),
      el('div', { class: 'win-foot' }, el('span', { class: 'win-gap' }), save),
    );
    fill(page, form);
  }

  async function refresh() {
    const r = await call();
    if (r.ok) state = r;
    return r;
  }
  async function start() {
    fill(
      page,
      el('div', { class: 'win-rows' }, el('p', { class: 'quiet win-note', 'aria-busy': 'true' }, 'Getting your apps…')),
    );
    const r = await refresh();
    if (!dialog.open) return;
    if (!r.ok)
      return fill(
        page,
        el(
          'div',
          { class: 'win-rows' },
          el('p', { class: 'bad win-note' }, r.error || 'Your apps can’t be read just now.'),
          words('Try again', start),
        ),
      );
    const last = [...state.apps].sort((a, b) => b.at - a.at)[0];
    if (at && !find(at)) adding(at);
    else if (last) show(at || last.id);
    else adding();
  }
  start();
  return dialog;
}
