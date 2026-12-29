// Settings: the computers paired with Hetu, and what each shares. The Hetu client runs on them (../client); src/system/clients.js
// is the server's side. What is shared is switched on at the computer itself, so there's no switch for it here.
import { api } from '../shared/api.js';

const call = async (path = '', method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/computers${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
export const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60_000);
  return m < 2
    ? 'just now'
    : m < 60
      ? `${m} minutes ago`
      : m < 48 * 60
        ? `${Math.round(m / 60)} hours ago`
        : `${Math.round(m / 1440)} days ago`;
};
/** The systems there's a client for: what to download, and the steps after that. Each command works as it is in that system's terminal. */
const at = (origin) => (origin === 'https://hetu.home.test' ? '' : ` --at ${origin}`);
const inTerminal = (me, first) => (code, origin) => [
  ['Open a terminal and put it in place:', first],
  ['Pair it. This code works once, for ten minutes:', `${me} pair ${code}${at(origin)}`],
  ['Share a model. With several, this shows a command for each. With none, it says how to get one:', `${me} share`],
  ['Start it, and leave it running:', `${me} start`],
];
const linux = (file) =>
  inTerminal(
    '"$HOME/.local/bin/hetu-client"',
    `install -D -m 755 "$HOME/Downloads/${file}" "$HOME/.local/bin/hetu-client"`,
  );
/** Where the app's icon is on that computer, to begin a sentence. Nothing for one with the client in a terminal alone. */
const dots = (c) =>
  /mac/i.test(c.system)
    ? 'On that Mac, click the five dots in the menu bar'
    : /windows/i.test(c.system)
      ? 'On that PC, click the five dots by the clock'
      : '';
export const SYSTEMS = [
  {
    id: 'mac',
    name: 'Mac with an Apple chip',
    file: 'Hetu-Client.dmg',
    steps: (code, origin) => [
      [
        'Open it and drag Hetu Client to Applications. Apple hasn’t checked this app, so your Mac would block it. To trust it and open it, run this in Terminal:',
        'xattr -dr com.apple.quarantine "/Applications/Hetu Client.app" && open "/Applications/Hetu Client.app"',
      ],
      [
        'In its Settings window, press Pair with your Hetu… and type this code, which works once, for ten minutes. If the app is there already for another Hetu, press Add another Hetu… instead:',
        `${code}${at(origin)}`,
      ],
      ['Click the five dots in the menu bar, open Settings and choose what your boards can use.'],
    ],
  },
  {
    id: 'windows',
    name: 'Windows',
    file: 'Hetu-Client-App.exe',
    steps: (code, origin) => [
      [
        'Open it from your downloads. It has no paid certificate, so Windows says that it protected your PC. If you trust it, press More info, then Run anyway. It asks whether to install itself.',
      ],
      [
        'In its Settings window, press Pair with your Hetu… and type this code, which works once, for ten minutes. If the app is there already for another Hetu, press Add another Hetu… instead:',
        `${code}${at(origin)}`,
      ],
      ['Click its icon by the clock, open Settings and choose what your boards can use.'],
    ],
  },
  {
    id: 'windows-terminal',
    name: 'Windows, in a terminal window',
    file: 'hetu-client.exe',
    steps: (code, origin) =>
      inTerminal(
        '& "$HOME\\hetu-client.exe"',
        'Unblock-File "$HOME\\Downloads\\hetu-client.exe"; Move-Item -Force "$HOME\\Downloads\\hetu-client.exe" "$HOME\\hetu-client.exe"',
      )(code, origin).map(([say, c], i) => [i ? say : 'Open PowerShell and put it in place:', c]),
  },
  { id: 'linux', name: 'Linux', file: 'hetu-client-linux-x64', steps: linux('hetu-client-linux-x64') },
  {
    id: 'arm',
    name: 'Linux on ARM, such as a Raspberry Pi',
    file: 'hetu-client-linux-arm64',
    steps: linux('hetu-client-linux-arm64'),
  },
];
/** What a computer that was paired by an older client may not do yet, in words. */
const MORE = {
  agent: 'answer in your cards’ chats and in X-ray with Claude Code',
  browser: 'open a browser for Browser cards',
  read: 'let your AI read a page you allow',
  open: 'open files in programs',
  light: 'change your lights',
  tool: 'lend tools to your AI',
  render: 'render with Blender',
  card: 'draw heavy cards for another screen',
};
const link = (s) => ({ href: `/desk/api/computers/files/${s.file}`, download: s.file });
/** The system in a browser's or a client's words for itself. */
export const systemOf = (text) =>
  SYSTEMS.find(
    (s) =>
      s.id ===
      (/mac/i.test(text)
        ? 'mac'
        : /windows/i.test(text)
          ? 'windows'
          : /linux.*(arm|aarch)/i.test(text)
            ? 'arm'
            : 'linux'),
  );

/** The part of Settings about computers: { about, add, view, close() }. The rest is Settings' own (settings.js). work: its words with Work open (work-computers.js), or null. */
export function computersPart({ el, fill, iconButton, info, words, line, hear }, work = null) {
  const list = el('div', { class: 'keys' }, el('p', { class: 'quiet' }, 'Loading…')),
    adding = el('div');
  const add = iconButton('plus', 'Add a computer', () => (work ? before() : steps()));
  let rows = null,
    open = true,
    files = null;

  function model(c, m) {
    const facts = [
      !c.on ? 'Not connected' : m.on ? 'Ready' : 'Not running',
      m.draws ? 'makes pictures' : m.sees && 'takes pictures',
    ]
      .filter(Boolean)
      .join(' · ');
    const { node: under, say } = line(el('small', { class: 'card-fade' }, facts));
    return el(
      'li',
      {},
      el('span', { class: 'set-what' }, m.name, under),
      c.on && !m.draws
        ? words(
            'Try it',
            async (e) => {
              const b = e.currentTarget;
              b.disabled = true;
              b.setAttribute('aria-busy', 'true');
              say('Asking…', { stay: true });
              const r = await call('/try', 'POST', { model: m.id });
              b.disabled = false;
              b.removeAttribute('aria-busy');
              if (r.ok) say(`Answered in ${(r.ms / 1000).toFixed(1)} s: “${r.text}”`, { stay: true });
              else say(r.error || 'That didn’t work. Try again.', { bad: true });
            },
            { 'aria-label': `Try ${m.name}` },
          )
        : null,
    );
  }

  function row(c) {
    const its = work?.stands(c);
    const facts = [
      c.on ? 'Connected' : c.seenAt ? `Last seen ${ago(c.seenAt)}` : 'Paired, not started yet',
      its?.facts,
      c.system,
      `added ${new Date(c.addedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
    ]
      .filter(Boolean)
      .join(' · ');
    const { node: under, say, back } = line(el('small', { class: 'card-fade' }, facts)),
      actions = el('div', { class: 'set-actions' });
    const usual = () => {
      actions.classList.remove('asking');
      fill(actions, iconButton('trash', `Remove ${c.name}`, ask));
    };
    const ask = () => {
      say(
        work?.gone ??
          `Remove this computer? Cards can’t use its models then.${c.keeps ? ' Boards kept there are deleted once it’s online, with changes made there offline that you haven’t brought in.' : ''}`,
        { stay: true },
      );
      actions.classList.add('asking');
      const keep = words('Keep', () => {
        back();
        usual();
        actions.firstChild.focus();
      });
      fill(
        actions,
        words(
          'Remove',
          async (e) => {
            const b = e.currentTarget;
            b.disabled = keep.disabled = true;
            b.setAttribute('aria-busy', 'true');
            const r = await call(`/${c.id}`, 'DELETE');
            if (!r.ok) {
              usual();
              say(r.error || 'That didn’t work. Try again.', { bad: true });
              actions.firstChild.focus();
              return;
            }
            // Its row says so, then goes.
            const gone = `Removed ${c.name}. It can’t connect any more.`;
            it.leaving = true;
            fill(node, el('p', { class: 'quiet card-fade' }, gone));
            hear(gone);
            add.focus();
            setTimeout(() => {
              rows.delete(c.id);
              draw();
            }, 5000);
          },
          { class: 'plain danger' },
        ),
        keep,
      );
      keep.focus();
    };
    usual();
    const old = c.version && c.latest && c.version !== c.latest;
    const node = el(
      'section',
      { class: 'key', 'aria-label': c.name },
      el('div', { class: 'set-row' }, el('div', { class: 'set-what' }, el('b', {}, c.name), under), actions),
      old
        ? el(
            'small',
            {},
            `Its client is version ${c.version}; ${c.latest} is out. `,
            el('a', link(systemOf(c.system)), 'Download it'),
          )
        : null,
      c.models.length
        ? el(
            'ul',
            { class: 'key-cards' },
            c.models.map((m) => model(c, m)),
          )
        : its
          ? its.todo && el('small', {}, its.todo)
          : c.on
            ? el(
                'small',
                {},
                dots(c)
                  ? `Shares nothing yet. ${dots(c)}, open Settings and choose a model under AI.`
                  : 'Shares nothing yet. On that computer, run hetu-client share.',
              )
            : null,
    );
    const can = (c.more ?? []).map((a) => MORE[a]).filter(Boolean);
    if (can.length) {
      const steps = el('div'),
        more = words(
          'Let it…',
          async () => {
            more.disabled = true;
            const r = await call(`/${c.id}/code`, 'POST');
            more.disabled = false;
            if (!r.ok) return say(r.error || 'That didn’t work. Try again.', { bad: true });
            const app = dots(c),
              todo = [
                app
                  ? `${app}, open Settings and press Let Hetu do more… under General.`
                  : 'Open a terminal on that computer and run this:',
                app ? r.code : `hetu-client renew ${r.code}`,
              ];
            fill(
              steps,
              el(
                'div',
                { class: 'card-fade' },
                el('small', {}, todo[0], app ? ' Type this code there. It works once, for ten minutes:' : ''),
                el('div', { class: 'copy-row' }, el('code', { tabindex: '0' }, todo[1]), copy(todo[1])),
              ),
            );
          },
          { 'aria-label': `Let ${c.name} do more` },
        );
      node.append(
        el(
          'div',
          { class: 'set-row' },
          el(
            'small',
            { class: 'set-what' },
            `It could also ${new Intl.ListFormat('en', { type: 'conjunction' }).format(can)}. What it has now stays as it is.${c.more.includes('agent') ? ' Claude Code in chats: not tried on a real Mac yet.' : ''}`,
          ),
          el('div', { class: 'set-actions' }, more),
        ),
        steps,
      );
    }
    const it = { node, say, leaving: false };
    return it;
  }

  const draw = () => {
    const nodes = [...rows.values()].map((x) => x.node);
    if (!nodes.length)
      fill(
        list,
        el(
          'p',
          { class: 'quiet card-fade' },
          work?.none ?? 'No computers yet. Add one to use an AI model that runs on it.',
        ),
      );
    else if (nodes.length !== list.children.length || nodes.some((n, i) => n !== list.children[i])) fill(list, nodes);
  };
  async function refresh() {
    const r = await call();
    if (!open) return;
    if (!r.ok) {
      if (!rows) fill(list, el('p', { class: 'bad' }, r.error || 'Your computers can’t be read just now.'));
      return;
    }
    files = r.files;
    const was = rows,
      now = new Map(),
      fresh = [];
    for (const c of r.computers) {
      // A row that says the same stays as it is: someone may be about to press something in it.
      const { seenAt, ...rest } = c,
        text = JSON.stringify(rest),
        had = was?.get(c.id);
      now.set(c.id, had && (had.leaving || had.text === text) ? had : Object.assign(row(c), { text }));
      if (was && !had) fresh.push(c);
    }
    for (const [id, x] of was ?? []) if (x.leaving) now.set(id, x);
    rows = now;
    draw();
    // One that wasn't there before has just used the code. The steps stay, because the last ones are still to do.
    for (const c of fresh)
      if (c.on) rows.get(c.id).say('Paired and connected.');
      else rows.get(c.id).say(work?.paired ?? 'Paired. Share a model there, then start it.', { stay: true });
  }

  /** In Work: what it means, and then the code. */
  function before() {
    add.hidden = true;
    const back = words('Not now', () => {
        fill(adding);
        add.hidden = false;
        add.focus();
      }),
      go = words('Go on', () => steps(go), { class: 'card-go' });
    fill(
      adding,
      el(
        'div',
        { class: 'set-form card-fade', role: 'group', 'aria-label': 'Before you add a computer' },
        el('b', { class: 'set-what' }, 'Before you add a computer'),
        work.before.map((x) => el('p', {}, x)),
        el('div', { class: 'set-actions' }, back, go),
      ),
    );
    go.focus();
  }

  async function steps(by = add) {
    by.disabled = true;
    const r = await call('/code', 'POST');
    by.disabled = false;
    if (!open) return;
    if (!r.ok) {
      const text = r.error || 'That didn’t work. Try again.';
      fill(adding, el('p', { class: 'bad card-fade' }, text));
      hear(text);
      add.hidden = false;
      add.focus();
      return;
    }
    const all = work ? SYSTEMS.filter((x) => files?.includes(x.file)) : SYSTEMS;
    if (!all.length) all.push(...SYSTEMS.slice(0, 2));
    const which = el(
        'select',
        { 'aria-label': 'Which computer' },
        all.map((x) => el('option', { value: x.id }, x.name)),
      ),
      todo = el('ol');
    const show = () => {
      const x = SYSTEMS.find((y) => y.id === which.value);
      if (files && !files.includes(x.file)) {
        fill(
          todo,
          el('li', {}, 'The client for this system isn’t on Hetu’s server just now. Try again after the next update.'),
        );
        return;
      }
      fill(
        todo,
        el('li', {}, 'On that computer, ', el('a', link(x), 'download the client'), '.'),
        (work?.steps ?? ((s) => s))(x.steps(r.code, location.origin)).map(([say, text]) =>
          el(
            'li',
            {},
            say,
            text ? el('div', { class: 'copy-row' }, el('code', { tabindex: '0' }, text), copy(text)) : null,
          ),
        ),
      );
    };
    const here = systemOf(navigator.userAgent).id;
    which.value = all.some((x) => x.id === here) ? here : all[0].id;
    which.addEventListener('change', show);
    show();
    const close = iconButton('close', 'Put the steps away', () => {
      fill(adding);
      add.hidden = false;
      add.focus();
    });
    add.hidden = true;
    fill(
      adding,
      el(
        'div',
        { class: 'set-form card-fade', role: 'group', 'aria-label': 'Add a computer' },
        el(
          'div',
          { class: 'set-row' },
          el('b', { class: 'set-what' }, 'Add a computer'),
          el('div', { class: 'set-actions' }, close),
        ),
        which,
        todo,
      ),
    );
    close.focus();
  }
  function copy(text) {
    const b = el('button', { type: 'button', 'aria-label': 'Copy' }, 'Copy');
    b.addEventListener('click', async () => {
      let done = 'Copied';
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        getSelection().selectAllChildren(b.previousSibling);
        done = 'Selected';
      }
      b.textContent = done;
      setTimeout(() => {
        b.textContent = 'Copy';
      }, 2000);
    });
    return b;
  }

  const view = el('div', { class: 'computers' }, adding, list),
    close = () => {
      open = false;
      clearInterval(timer);
    };
  // On a card (system.js) nothing closes it: it ends once it has left the page.
  let here = false;
  const timer = setInterval(() => {
    if (view.isConnected) here = true;
    else if (here) return close();
    if (!document.hidden) refresh();
  }, 4000);
  refresh();
  return {
    add,
    close,
    view,
    about: info(
      'set-computers-tip',
      'About your computers',
      work?.about ??
        'For cards that use an AI model on your own computer. A small program there calls Hetu, and shares only what you switch on at that computer.',
    ),
  };
}
