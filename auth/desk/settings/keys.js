// API keys, in a window of their own: every key at the left, and the chosen one beside it, with what it was used for today and by
// which cards. A key typed here goes to the server once and is never shown again: the server answers with its name, where it's sent
// and its last four characters (src/people/keys.js). On the open board it stays in the browser (local-ai.js).
import { api, OPEN } from '../shared/api.js';
import { googleWay } from './google-way.js';
import { icon } from '../shared/icons.js';
import { KEYS, SERVICES as KNOWN } from '../custom/services.js';
import { dollars } from '../agents/usage.js';
import { keyboard, PAUSES } from './safe.js';
import { openWindow } from './window.js';
import { startIn } from '../shared/typing.js';

// hue: the colour of its mark, a letter, or an icon for what can be anything.
const SERVICES = [
  {
    id: 'anthropic',
    name: 'Anthropic',
    hue: 40,
    about: 'Answers your Semantic cards, unless you choose another AI on a card.',
    get: 'https://platform.claude.com/settings/keys',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    hue: 170,
    about: 'For Semantic cards you set to OpenAI, and other cards that use it.',
    get: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    hue: 250,
    about:
      'For Semantic cards you set to Gemini, and other cards that use it. With a free key, Google may use what you send to improve its products.',
    get: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    hue: 295,
    about: 'One key for models from many companies. What you send goes through OpenRouter to the one you choose.',
    get: 'https://openrouter.ai/settings/keys',
  },
  {
    id: 'brave',
    name: 'Brave Search',
    hue: 20,
    about:
      'Searches the web for Web search cards and for Semantic cards you let search. A search costs about half a cent, and checking the key takes one.',
    get: 'https://api-dashboard.search.brave.com/app/keys',
  },
  {
    id: 'github',
    name: 'GitHub',
    hue: 330,
    about:
      'Lets Repo and Source cards read private repos. Make a fine-grained token for only those repos, with “Contents: Read-only”. For Source cards also “Pull requests” and “Actions”, both read-only. Nothing more: Hetu can’t check that.',
    get: 'https://github.com/settings/personal-access-tokens/new',
  },
  {
    id: 'router',
    name: 'Another router',
    icon: 'branch',
    about:
      'Anything on the internet that speaks the OpenAI chat format, such as LiteLLM. What you send goes to that address.',
  },
  { id: 'other', name: 'Another service', icon: 'globe', about: 'Its documentation says how it wants the key.' },
];
/** For cards that only an owner has: the server takes these from an owner alone (FOR_ALL in src/people/keys.js). */
const OWNERS = ['github', 'router', 'other'];
/** The AIs and the search service, whose use is counted in dollars. The rest is counted in calls. */
const PRICED = ['anthropic', 'openai', 'gemini', 'openrouter', 'brave'];
const call = async (path, method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/keys${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
/**
 * What the form starts with when a card asks for a key: { which, old, name, host, how, field }. asked: { service } or { host, how, field }, where a host, and how
 * its key is sent, may come from anyone's code. So a service is known by its exact address alone, and a name is made from the address, never taken from the card.
 * GitHub's token is for the Repo card only: another card that asks there gets a key of its own.
 */
export function startWith({ service = '', host = '', how = '', field = '' }, keys) {
  if (!host)
    return {
      which: service,
      old: (service !== 'router' && service !== 'other' && keys.find((k) => k.service === service)) || null,
    };
  const known = Object.keys(KNOWN).find((id) => id !== 'github' && KNOWN[id].host === host);
  // A key that's there but can't be opened gets a new one in its place.
  const old =
    keys.find((k) => k.host === host && k.service !== 'github' && (known ? k.service === known : true)) || null;
  if (known || old) return { which: known || old.service, old };
  // One key a name: a name that's taken would put this key in the other one's place.
  const short = host.replace(/^(api|www)\.(?=[^.]+\.)/, ''),
    taken = (name) => keys.some((k) => k.name.toLowerCase() === name);
  let name = short.length > 60 ? `…${short.slice(-59)}` : short; // the end says whose it is
  for (let n = 2; taken(name); n++) name = `${host.length > 55 ? `…${host.slice(-54)}` : host} ${n}`;
  return { which: 'other', old: null, name, host, how: ['bearer', 'header', 'query'].includes(how) ? how : '', field };
}
const midnight = () => new Date().setHours(0, 0, 0, 0);
const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (ms) =>
  new Date(ms).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
const when = (ms) => (ms >= midnight() ? time(ms) : day(ms));
const nameOf = (k) => SERVICES.find((s) => s.id === k.service && s.hue !== undefined)?.name || k.name;
/** The same for a service whose key is gone. */
const shortOf = (x) => SERVICES.find((s) => s.id === x.place && s.hue !== undefined)?.name || x.name;
/** A colour for a service that isn't listed, always the same for the same name. */
const hueOf = (text) => [...text].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 360, 7);
/** How a key does: { text, bad }. Every service but the last two was asked about its key when it was saved. */
export const doing = (k) =>
  !k.works
    ? { text: 'Can’t be opened', bad: true }
    : k.refusedAt
      ? { text: `Refused ${when(k.refusedAt)}`, bad: true }
      : k.usedAt || !['router', 'other'].includes(k.service)
        ? { text: 'Works' }
        : { text: 'Not used yet', new: true };
/** Every card with something to do with a key: those that used it today, those plugged in to it and those that were allowed it, most used first. cardAt(id): { title, board } of a card, or nothing if it's gone. */
export function cardsOf(k, cords, cardAt) {
  const all = new Map(),
    row = (id) => {
      if (!all.has(id)) all.set(id, { id, ...cardAt(id) });
      return all.get(id);
    };
  for (const [id, u] of Object.entries(k.use?.cards || {})) if (cardAt(id)) row(id).use = u;
  for (const c of cords) if (c.key === k.id && cardAt(c.card)) row(c.card).plugged = true;
  for (const c of k.cards || []) Object.assign(row(c.card), { title: cardAt(c.card)?.title || c.title, allowed: true });
  return [...all.values()].sort(
    (a, b) =>
      (b.use?.cost || 0) - (a.use?.cost || 0) ||
      (b.use?.calls || 0) - (a.use?.calls || 0) ||
      a.title.localeCompare(b.title),
  );
}

/**
 * Opens the window. owner: whether they're an owner, who has more services. google: whether Google may be asked through their computers. id: begin with this key. service: begin with adding this one's key, or replacing it.
 * asked: a card asks for the key, and its owner pressed that: { title, service or host, how, field (startWith), code: its code names the address, any: another service will do,
 * saved({ id, service, text }): it's there, and this window has closed }. Then the form has only what that key needs, filled in.
 * cardAt(id): { title, board } of a card on any board, or null. place(key): put its Key card on the open board, or null where there's none. over: it lies on Settings. changed(): a key was added or removed, or who may use one.
 */
export function openKeys({
  el,
  fill,
  iconButton,
  owner = true,
  google = owner,
  id = '',
  service = '',
  asked = null,
  cardAt = () => null,
  place = null,
  over = false,
  restore,
  changed,
}) {
  const { dialog, list, page, strip, notice, hear, parts } = openWindow({
    el,
    iconButton,
    name: 'keys-win',
    title: 'API keys',
    size: 'settings-win',
    over,
    restore,
    unsaved: typed,
    about: OPEN
      ? 'For Semantic cards. This page sends a key only to the address it’s for. It isn’t in a copy you save to a file. On a computer you share, don’t have it remembered.'
      : 'For cards that use a paid or private service. A saved key is encrypted, never shown again, and sent only to the address it’s for. Cards don’t see it: Hetu’s server sends their requests.',
  });
  /** A key that was pasted and not saved. */
  function typed() {
    const key = busy ? null : page.querySelector('.key-key');
    return key?.value
      ? {
          title: 'Save this key?',
          text: 'It isn’t saved yet. If you close now, you’ll have to paste it again.',
          go: () => {
            key.form.requestSubmit();
            return false;
          },
        }
      : null; // the form says how it went
  }
  const { info, words, line, knob } = parts;
  let keys = null,
    cords = [],
    left = [],
    chosen = '',
    busy = false; // chosen: a key's id, 'left:' and a place, or '' for adding one. left: switches still on though their key is gone: { place, name }
  const mark = (s) =>
    s.icon
      ? el('span', { class: 'key-mark' }, icon(s.icon))
      : el(
          'span',
          { class: 'key-mark', style: { '--hue': s.hue }, 'aria-hidden': 'true' },
          s.name.slice(0, 1).toUpperCase(),
        );
  const markOf = (k) => {
    const name = nameOf(k),
      s = SERVICES.find((x) => x.id === k.service);
    return mark({ name, hue: s?.hue ?? hueOf(name) });
  };
  const say = (text) => el('p', { class: 'quiet win-note' }, text);

  // ---------- the list ----------
  const add = el(
    'button',
    { type: 'button', class: 'win-item win-last', onclick: () => adding() },
    icon('plus'),
    el('span', {}, 'Add a key'),
  );
  function drawList() {
    fill(
      list,
      (keys || []).map((k) => {
        const d = doing(k),
          b = el(
            'button',
            { type: 'button', class: 'win-item', 'data-key': k.id, onclick: () => show(k.id) },
            markOf(k),
            el(
              'span',
              {},
              el('b', {}, nameOf(k)),
              el('small', { class: d.bad ? 'bad' : null }, d.bad ? d.text : k.ends ? `…${k.ends}` : k.host),
            ),
          );
        if (k.id === chosen) b.setAttribute('aria-current', 'page');
        return b;
      }),
      left.map((x) => {
        const at = `left:${x.place}`;
        return el(
          'button',
          {
            type: 'button',
            class: 'win-item',
            'data-key': at,
            'aria-current': chosen === at ? 'page' : null,
            onclick: () => showLeft(x),
          },
          mark({ icon: 'key' }),
          el('span', {}, el('b', {}, shortOf(x)), el('small', {}, 'No key saved')),
        );
      }),
      add,
    );
    if (chosen || !keys) add.removeAttribute('aria-current');
    else add.setAttribute('aria-current', 'page');
    list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const focusOn = (key) => (list.querySelector(`[data-key="${key}"]`) || add).focus();

  // ---------- one key ----------
  function show(key, { said = '' } = {}) {
    const k = keys.find((x) => x.id === key);
    if (!k) return adding();
    chosen = k.id;
    drawList();
    const d = doing(k),
      name = nameOf(k),
      at = `${k.host}${k.base || ''}`;
    const {
      node: under,
      say: tell,
      back,
    } = line(el('small', { title: at }, `${k.ends ? `…${k.ends} · ` : ''}sent only to ${at}`));
    const figure = (value, text) => el('div', {}, el('b', {}, value), el('small', {}, text));
    const calls = k.use?.calls || 0;
    const figures = OPEN
      ? [
          figure(k.addedAt ? day(k.addedAt) : '–', 'added'),
          figure(
            k.kept === 'browser' ? 'This browser' : 'This tab',
            k.kept === 'browser' ? 'remembers it' : 'until you close it',
          ),
        ]
      : [
          PRICED.includes(k.service)
            ? figure(calls ? dollars(k.use.cost).replace('under ', '< ') : '$0.00', 'today')
            : figure(day(k.addedAt), 'added'),
          figure(calls.toLocaleString('en-US'), calls === 1 ? 'call today' : 'calls today'),
          figure(k.usedAt ? when(k.usedAt) : 'Never', 'last used'),
        ];
    const trouble = !k.works
      ? 'This came back from a backup, so Hetu can’t open it. Replace it with a new one.'
      : k.refusedAt
        ? `${name} didn’t take this key the last time. Replace it if it has ended.`
        : '';
    const foot = el('div', { class: 'win-foot' });

    function card(c) {
      const amount = el(
        'small',
        {},
        c.use?.calls
          ? c.use.cost > 0
            ? dollars(c.use.cost)
            : `${c.use.calls.toLocaleString('en-US')} ${c.use.calls === 1 ? 'call' : 'calls'}`
          : 'Not used today',
      );
      const stop =
        c.allowed && !c.plugged
          ? words(
              'Stop',
              async (e) => {
                const b = e.currentTarget;
                b.disabled = true;
                b.setAttribute('aria-busy', 'true');
                const r = await call(`/${k.id}/cards/${c.id}`, 'DELETE');
                if (!r.ok) {
                  b.disabled = false;
                  b.removeAttribute('aria-busy');
                  tell(r.error || 'That didn’t work, so it may still use the key. Try again.', { bad: true });
                  return;
                }
                changed();
                await refresh();
                if (chosen === k.id) show(k.id, { said: `${c.title} can’t use it any more.` });
                focusOn(k.id);
              },
              { 'aria-label': `Stop ${c.title} using ${name}`, title: 'It may use this key. Stop takes that back.' },
            )
          : null;
      return el(
        'li',
        {},
        el(
          'span',
          { class: 'key-user' },
          el('span', { title: c.title }, c.title),
          c.board ? el('small', {}, c.board) : null,
        ),
        amount,
        stop,
      );
    }
    const users = OPEN ? [] : cardsOf(k, cords, cardAt);
    const usual = (focus = '') => {
      // Not GitHub's: only the Repo card uses that one, and a Key card can't stand for it.
      const pluggable = !OPEN && k.service !== 'github',
        problem = el('small', { class: 'bad', hidden: true });
      const only = pluggable
        ? [
            knob({
              id: 'key-only',
              on: !!k.only,
              failed: (text) => {
                problem.textContent = text;
                problem.hidden = !text;
              },
              set: async (on) => {
                const r = await call(`/${k.id}/only`, 'PUT', { on });
                if (r.ok) {
                  k.only = on;
                  changed();
                }
                return r.ok;
              },
            }),
            el('label', { for: 'key-only' }, 'Only where plugged in'),
            info(
              'key-only-tip',
              'About only where plugged in',
              'When on, only cards joined to this key’s card by a cord can use it, on all your boards. It stays on when you replace the key.',
            ),
            problem,
          ]
        : null;
      const change = iconButton('pencil', `Replace ${name}`, () => adding({ old: k })),
        remove = iconButton('trash', `Remove ${name}`, ask);
      foot.className = 'win-foot';
      fill(
        foot,
        only,
        el('span', { class: 'win-gap' }),
        pluggable && place && k.works
          ? el(
              'button',
              {
                type: 'button',
                class: 'plain key-place',
                title: 'Put this key’s card on the board, to plug it in',
                'aria-label': 'Put its Key card on this board',
                onclick: () => {
                  dialog.close();
                  place(k);
                },
              },
              icon('plus'),
              el('span', {}, 'Key card'),
            )
          : null,
        change,
        remove,
      );
      if (focus) remove.focus();
    };
    function ask() {
      const problem = el('span', { class: 'win-ask' }, 'Remove this key? Cards can’t use it then.');
      const keep = words('Keep', () => usual('remove')),
        gone = words(
          'Remove',
          async () => {
            gone.disabled = keep.disabled = true;
            gone.setAttribute('aria-busy', 'true');
            const r = await call(`/${k.id}`, 'DELETE');
            if (!r.ok) {
              gone.disabled = keep.disabled = false;
              gone.removeAttribute('aria-busy');
              problem.textContent = r.error || 'That didn’t work. Try again.';
              problem.classList.add('bad');
              hear(problem.textContent);
              return;
            }
            changed();
            await refresh();
            const text = `Removed ${name}. To end the key itself, delete it on the service’s site too.`;
            if (keys[0]) show(keys[0].id);
            else adding();
            notice(text);
            focusOn(chosen);
          },
          { class: 'plain danger' },
        );
      foot.className = 'win-foot asking';
      fill(foot, problem, keep, gone);
      hear(problem.textContent);
      keep.focus();
    }
    usual();
    fill(
      page,
      el(
        'div',
        { class: 'win-rows' },
        el(
          'div',
          { class: 'key-top-row' },
          markOf(k),
          el('div', { class: 'set-what' }, el('h3', {}, name), under),
          el('span', { class: `key-state${d.bad ? ' bad' : d.new ? ' new' : ''}` }, d.text),
        ),
        trouble ? el('p', { class: 'bad win-note' }, trouble) : null,
        el('div', { class: 'key-figures' }, figures),
        OPEN
          ? null
          : el(
              'div',
              { class: 'key-users' },
              el('h4', {}, k.service === 'github' ? 'What uses it' : 'Cards'),
              k.service === 'github'
                ? say('Repo and Source cards, to read private repos.')
                : users.length
                  ? el('ul', {}, users.map(card))
                  : say(
                      k.only
                        ? 'None yet. Put its Key card on a board, and pull a cord from it to a card.'
                        : 'None today.',
                    ),
            ),
        google && !OPEN && k.service === 'gemini' && k.works
          ? googleWay({ el, fill, info, words, knob, hear, gone: () => chosen !== k.id || !dialog.open })
          : null,
      ),
      foot,
    );
    if (said) tell(said);
    else back();
  }

  /** The switch outlives its key, so that taking the key away opens nothing. Off, its place in the list is gone. */
  function showLeft(x) {
    chosen = `left:${x.place}`;
    drawList();
    const { node: under, say: tell } = line(el('small', {}, 'No key saved')),
      known = SERVICES.find((s) => s.id === x.place);
    fill(
      page,
      el(
        'div',
        { class: 'win-rows' },
        el(
          'div',
          { class: 'key-top-row' },
          mark({ icon: 'key' }),
          el('div', { class: 'set-what' }, el('h3', {}, shortOf(x)), under),
        ),
        say(
          '“Only where plugged in” is still on from the key you removed. Until it’s off, cards that aren’t plugged into a key can’t use this service.',
        ),
      ),
      el(
        'div',
        { class: 'win-foot' },
        knob({
          id: 'key-only',
          on: true,
          failed: (text) => {
            if (text) tell(text, { bad: true });
          },
          set: async () => {
            const y = await call('/left', 'PUT', { place: x.place });
            if (y.ok) {
              changed();
              await refresh();
              setTimeout(() => {
                if (chosen !== `left:${x.place}`) return;
                if (keys[0]) show(keys[0].id);
                else adding();
                focusOn(chosen);
              }, 400);
            }
            return y.ok;
          },
        }),
        el('label', { for: 'key-only' }, 'Only where plugged in'),
        el('span', { class: 'win-gap' }),
        words('Add a key', () => adding({ which: known ? known.id : 'other' })),
      ),
    );
  }

  /** Who asks, and where the key goes: the address in full, since a card's code may have named it. */
  function asks(old, which, start) {
    const known = KNOWN[which],
      to = start.host || old?.host || known?.host,
      name = known ? SERVICES.find((s) => s.id === which).name : to;
    const by = el('small', { title: asked.title }, `“${asked.title}” asks for it`);
    if (asked.any)
      return el(
        'div',
        { class: 'key-top-row' },
        mark({ icon: 'key' }),
        el('div', { class: 'set-what' }, el('h3', {}, 'Add a key'), by),
      );
    return [
      el(
        'div',
        { class: 'key-top-row' },
        known ? mark(SERVICES.find((s) => s.id === which)) : mark({ icon: which === 'router' ? 'branch' : 'globe' }),
        el(
          'div',
          { class: 'set-what' },
          el('h3', {}, name ? `${old ? 'New key' : 'Key'} for ${name}` : 'Another router'),
          by,
        ),
      ),
      !to
        ? null
        : asked.code
          ? say(
              `The card’s code names this address, ${to}. The key is sent only there. Saving it doesn’t let the card use it yet: you’re asked that next.${start.host && !start.how ? ' The card doesn’t say how the key is sent. The service’s documentation does.' : ''}`,
            )
          : say(`Sent only to ${to}.`),
    ];
  }

  // ---------- adding one, or a new one in an old one's place ----------
  function adding({ old = null, which = old?.service || 'anthropic', start = null } = {}) {
    const alone = start && !asked.any; // the form for one card's key: no other service to choose
    if (!old) chosen = '';
    drawList();
    const field = (label, control) => el('label', { class: 'card-field' }, el('span', {}, label), control);
    const input = (attrs) =>
      el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', ...attrs });
    const key = input({
      type: 'password',
      class: 'key-key',
      name: 'api-key',
      placeholder: old ? 'Paste the new key' : 'Paste the key',
      autocomplete: 'new-password',
      enterkeyhint: 'done',
      maxlength: '4096',
      'data-1p-ignore': true,
      'data-lpignore': 'true',
    });
    const name = input({ maxlength: '60' }),
      host = input({ inputmode: 'url' }),
      part = input({ maxlength: '60' });
    const how = el(
      'select',
      {},
      [
        ['bearer', 'Authorization: Bearer'],
        ['header', 'A header of its own'],
        ['query', 'In the address'],
      ].map(([v, t]) => el('option', { value: v }, t)),
    );
    const partName = el('span'),
      partField = el('label', { class: 'card-field' }, partName, part),
      howField = field('How it’s sent', how),
      keyName = el('span'),
      keyField = el('label', { class: 'card-field' }, keyName, key);
    const pauses = keyboard.pauses() ? el('p', { class: 'quiet key-pauses', tabindex: '-1' }, PAUSES) : null;
    const own = el('div', { class: 'key-other' }, field('Name', name), field('Address', host), howField, partField);
    const about = el('small'),
      under = line(about),
      stay = OPEN ? el('input', { type: 'checkbox' }) : null;
    if (stay) stay.checked = old?.kept === 'browser';
    const get = el('a', { class: 'plain', target: '_blank', rel: 'noopener noreferrer' }, 'Get a key', icon('open'));
    const save = el('button', { type: 'submit', class: 'card-go' }, 'Save'),
      cancel = start
        ? words('Cancel', () => {
            key.value = '';
            dialog.close();
          })
        : old || keys?.length
          ? words('Cancel', () => {
              key.value = '';
              show(old?.id || keys[0].id);
              focusOn(chosen);
            })
          : null;
    const kinds =
      old || alone
        ? null
        : el(
            'div',
            { class: 'key-kinds', role: 'group', 'aria-label': 'Service' },
            SERVICES.filter((s) => owner || !OWNERS.includes(s.id)).map((s) =>
              el(
                'button',
                {
                  type: 'button',
                  class: 'key-kind',
                  'data-kind': s.id,
                  onclick: () => {
                    which = s.id;
                    draw();
                    if (!own.hidden) startIn(name, page);
                    else if (!pauses) startIn(key, page);
                  },
                },
                mark(s),
                el('span', {}, s.name),
              ),
            ),
          );
    function draw() {
      const s = SERVICES.find((x) => x.id === which),
        router = which === 'router',
        mine = router || which === 'other';
      for (const b of kinds?.children || []) b.setAttribute('aria-pressed', String(b.dataset.kind === which));
      about.textContent = alone && which === 'other' ? '' : s.about;
      get.hidden = !s.get;
      if (s.get) get.href = s.get;
      own.hidden = !mine;
      name.required = host.required = mine;
      howField.hidden = router;
      name.placeholder = router ? 'My LiteLLM' : 'OpenWeather';
      host.placeholder = router ? 'https://llm.example.com/v1' : 'api.example.com';
      keyName.textContent = router ? 'Key, if it needs one' : old ? 'New key' : 'Key';
      key.required = !router;
      partField.hidden = router || how.value === 'bearer';
      part.required = which === 'other' && how.value !== 'bearer';
      partName.textContent = how.value === 'query' ? 'Name of the parameter' : 'Name of the header';
      part.placeholder = how.value === 'query' ? 'appid' : 'x-api-key';
      under.back();
    }
    if (old?.service === 'router') {
      name.value = old.name;
      name.readOnly = true;
      host.value = `https://${old.host}${old.base}`;
    }
    if (old?.service === 'other') {
      name.value = old.name;
      name.readOnly = true;
      host.value = old.host;
      how.value = old.how;
      part.value = old.field;
    }
    if (start?.host) {
      name.value = start.name;
      host.value = start.host;
      how.value = start.how || 'bearer';
      part.value = start.field;
    }
    if (alone && host.value) {
      host.readOnly = true;
      host.className = 'key-fixed';
    } // the card asks this address and no other
    how.addEventListener('change', draw);
    draw();
    /** While it's on its way, the rest waits: no other key over it. */
    const wait = (on) => {
      busy = on;
      for (const b of [save, cancel, ...list.querySelectorAll('button'), ...(kinds?.children || [])])
        if (b) b.disabled = on;
      if (on) save.setAttribute('aria-busy', 'true');
      else save.removeAttribute('aria-busy');
    };
    const form = el(
      'form',
      {
        class: 'win-form set-form',
        autocomplete: 'off',
        'aria-label': old ? `Replace ${nameOf(old)}` : 'Add a key',
        onsubmit: async (e) => {
          e.preventDefault();
          if (busy) return;
          under.say('Checking…', { stay: true });
          wait(true);
          const r = await call('', 'POST', {
            service: which,
            key: key.value,
            ...(stay ? { remember: stay.checked } : {}),
            ...(which === 'router'
              ? { name: name.value, host: host.value }
              : which === 'other'
                ? { name: name.value, host: host.value, how: how.value, field: part.value }
                : {}),
          });
          wait(false);
          if (!r.ok) {
            under.say(r.error || 'That didn’t save. Try again.', { bad: true });
            key.focus();
            return;
          }
          key.value = '';
          changed();
          await refresh();
          const service = which;
          const text = r.checked ? 'Saved, and it works.' : 'Saved. Hetu hasn’t tried it yet.',
            all = OPEN && r.kept === 'tab' ? `${text} It’s gone when you close this tab.` : text;
          if (start) {
            dialog.addEventListener('close', () => asked.saved?.({ id: r.id, service, text: all }));
            dialog.close();
            return;
          } // after the window gave the focus back
          show(r.id, { said: all });
          hear(all);
          focusOn(chosen);
        },
      },
      el(
        'div',
        { class: 'win-rows' },
        start
          ? asks(old, which, start)
          : old
            ? el('div', { class: 'key-top-row' }, markOf(old), el('h3', {}, `Replace ${nameOf(old)}`))
            : null,
        kinds,
        pauses,
        alone ? [keyField, own] : [own, keyField],
        stay ? el('label', { class: 'key-stay' }, stay, 'Remember it in this browser') : null,
        under.node,
        owner && !OPEN
          ? null
          : el(
              'p',
              { class: 'quiet win-note' },
              OPEN
                ? 'Your key stays in this browser. What your cards ask goes straight to the AI’s company, never to Hetu.'
                : 'Your key is kept encrypted on the server of whoever runs this Hetu. They could read what your cards ask and what the AI answers.',
            ),
      ),
      el('div', { class: 'win-foot' }, get, el('span', { class: 'win-gap' }), cancel, save),
    );
    fill(page, form);
    if (old) startIn(pauses || key, page);
  }

  // ---------- something to know, over both ----------
  /** Keys used on the open board before signing in stay in the browser, where nothing here uses them. */
  function leftBehind() {
    const stores = OPEN
      ? []
      : ['localStorage', 'sessionStorage'].filter((s) => {
          try {
            return window[s].getItem(KEYS) !== null;
          } catch {
            return false;
          }
        });
    if (!stores.length) return fill(strip);
    fill(
      strip,
      el('p', {}, 'An API key you used before signing in is still in this browser.'),
      words(
        'Remove it',
        () => {
          let text = 'Removed from this browser.';
          try {
            for (const s of stores) window[s].removeItem(KEYS);
          } catch {
            text = 'This browser didn’t let go of it. Clear this site’s data to remove it.';
          }
          fill(strip);
          notice(text);
          focusOn(chosen);
        },
        { class: 'plain danger' },
      ),
    );
  }

  async function refresh() {
    const r = await call(OPEN ? '' : `?since=${midnight()}`);
    if (!r.ok) {
      if (!keys) {
        fill(list);
        fill(
          page,
          el('div', { class: 'win-rows' }, el('p', { class: 'bad' }, r.error || 'Your keys can’t be read just now.')),
        );
      }
      return false;
    }
    keys = r.keys;
    cords = r.cords || [];
    left = r.left || [];
    return true;
  }
  drawList();
  add.hidden = true;
  fill(page, el('div', { class: 'win-rows' }, el('p', { class: 'quiet', 'aria-busy': 'true' }, 'Loading…')));
  leftBehind();
  refresh().then((ok) => {
    add.hidden = false;
    if (!ok || !dialog.open) return;
    if (asked) {
      const start = startWith(asked, keys);
      chosen = start.old?.id || '';
      adding({ old: start.old, which: start.which, start });
      startIn(page.querySelector('.key-pauses') || page.querySelector('.key-key'), page);
      return;
    }
    const has = service && service !== 'other' && keys.find((k) => k.service === service);
    if (has) {
      chosen = has.id;
      adding({ old: has });
    } else if (service) {
      adding({ which: service });
      startIn(page.querySelector('input:not([type=checkbox])'), page);
    } else if (keys.length) {
      show(keys.some((k) => k.id === id) ? id : keys[0].id);
      focusOn(chosen);
    } else {
      adding();
      page.querySelector('.key-kinds [aria-pressed="true"]').focus();
    }
  });
  return dialog;
}
