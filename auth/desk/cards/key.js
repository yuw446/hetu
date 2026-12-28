// The Key card: a saved API key as something you plug in. A cord from it to another card means "this one may use it". The key
// itself stays on the server: the card knows its last four characters, whether it works, and what each card used it for today.
// What may use a key is decided on the server (src/cards/keycards.js); this only shows it, and says yes when the person does.
import { api } from '../shared/api.js';
import { KEY_IN, KEY_OUT } from '../cords/patch.js';
import { dollars } from '../agents/usage.js';

const NAMES = { anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Gemini', openrouter: 'OpenRouter' };
const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const midnight = () => new Date().setHours(0, 0, 0, 0);
/** What a person is asked before code that isn't theirs gets a key. */
const asking = (title, code, host, file) =>
  `“${title}” ${code.given ? 'came in a file from someone else' : 'was written by an agent'}. With this key it can read, change and delete things at ${host}, and send what’s plugged into it there.${file ? ` That includes ${file}, which is open in it.` : ''} So can whatever may use that card. You’ll be asked again if its code changes.`;
export const isKeyCord = (c) => c.in === KEY_IN && c.out === KEY_OUT;
/** What some use came to: dollars where the price is known, or else how many calls. */
export const came = (u) =>
  u?.cost > 0 ? dollars(u.cost) : `${(u?.calls || 0).toLocaleString('en-US')} ${u?.calls === 1 ? 'call' : 'calls'}`;

/**
 * h: the desk's helpers. pane(id), layout(), boardId(): the open board. set(id, change): change a Key card's pane. titleOf(pane).
 * flush(): save the board, answering once that's done. settings(service, { id }): open the API keys, to look at the one with this id, or with { asked }, to add the one this card asks for.
 * codeOf(id): a custom card's code, { by, given, held, hosts, stamp }, or null. reaches(id): the cards with something of theirs that reach one (uses.js), which a yes is given for. changed(): what may use a key is different now. named(): a card may have another name now.
 */
export function makeKey(h, { pane, layout, boardId, set, titleOf, flush, settings, codeOf, reaches, changed, named }) {
  const { el, fill, iconButton, setIcon } = h,
    views = new Set();
  let last = null,
    turn = 0,
    timer = 0; // what the server last said: { keys, cords, paused }

  async function call(path, method = 'GET', body = undefined) {
    try {
      const r = await api(`/desk/api/keys${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
      return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { ok: false, error: 'Hetu can’t be reached just now. Try again in a moment.' };
    }
  }
  /** Ask the server how things stand, while a Key card shows. */
  async function refresh() {
    clearTimeout(timer);
    for (const v of views)
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) views.delete(v);
    if (!views.size) return;
    const mine = ++turn,
      r = await call(`?since=${midnight()}`);
    if (mine !== turn) return;
    if (r.ok) {
      last = r;
      named();
    }
    for (const v of views) {
      v.trouble = r.ok ? '' : r.error;
      v.show();
    }
    timer = setTimeout(() => (document.hidden ? undefined : refresh()), 60_000);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && views.size) refresh();
  });

  const keyOf = (p) => last?.keys.find((k) => k.id === p?.key) || null;
  /** The keys a Key card can stand for: any but the one for reading GitHub, and only its own service's when it says which. */
  const choices = (p) =>
    (last?.keys || []).filter((k) => k.service !== 'github' && k.works && (!p.service || k.service === p.service));
  const short = (k) => NAMES[k.service] || k.name;
  /** A Key card's name: whose key it is. */
  function name(p) {
    const k = keyOf(p),
      its = k ? short(k) : NAMES[p.service];
    return !its ? 'Key' : /\bkey$/i.test(its) ? its : `${its} key`;
  }
  const cardsOf = (id) =>
    layout()
      .cables.filter((c) => isKeyCord(c) && c.from === id)
      .map((c) => pane(c.to))
      .filter(Boolean);
  const allowed = (p, card) =>
    !!last?.cords.some((c) => c.board === boardId() && c.via === p.id && c.card === card && c.key === p.key);

  /** Say yes to a card that's plugged in. said: Allow was pressed for code the person didn't write, with its stamp as shown then. */
  async function allow(p, card, more = {}) {
    await flush();
    const r = await call(`/cords/${p.id}`, 'PUT', { board: boardId(), card, key: p.key, ...more });
    if (r.ok) changed();
    else await refresh();
    return r;
  }

  function view(p) {
    const now = () => pane(p.id) || p,
      tip = `tip-${p.id}`;
    const tail = el('code', {}),
      says = el('span'),
      host = el('small', { class: 'key-host' }),
      top = el('div', { class: 'key-top' }, tail, says);
    const list = el('ul', { class: 'card-list', 'data-asks': '' }),
      none = el(
        'p',
        { class: 'card-empty' },
        'Nothing uses this card yet. Pull a cord from its socket to a card that may.',
      );
    const only = el('input', {
      type: 'checkbox',
      onchange: async () => {
        const on = only.checked;
        only.disabled = true;
        const r = await call(`/${now().key}/only`, 'PUT', { on });
        only.disabled = false;
        view.wrong = r.ok ? '' : r.error;
        if (!r.ok) only.checked = !on;
        if (r.ok) changed();
        else await refresh();
      },
    });
    const lock = el(
      'label',
      {
        class: 'key-only',
        title:
          'When this is on, cards on any board that aren’t plugged in can’t use the key. It stays on when you replace the key.',
      },
      only,
      el('span', {}, 'Only where plugged in'),
    );
    const bad = el('p', { class: 'card-said bad', role: 'status', hidden: true }),
      asks = el('div', { class: 'card-more key-asks', 'data-asks': '', hidden: true });
    const sum = el('b'),
      figure = el('p', { class: 'card-figure' }, sum, ' ', el('span', {}, 'today'));
    const power = iconButton('power', 'Pause', async () => {
      const on = !last?.paused.includes(p.id);
      power.setAttribute('aria-busy', 'true');
      await flush();
      const r = await call(`/paused/${p.id}`, 'PUT', { on });
      power.removeAttribute('aria-busy');
      view.wrong = r.ok ? '' : r.error;
      if (r.ok) changed();
      else await refresh();
    });
    const info = el(
      'span',
      { class: 'card-info' },
      iconButton('info', 'About', () => {}, { 'aria-expanded': 'false', 'aria-describedby': tip }),
      el('span', { class: 'card-tip', id: tip, role: 'tooltip' }),
    );
    const pick = el('select', {
      'aria-label': 'Which key',
      onchange: () => {
        const k = last.keys.find((x) => x.id === pick.value);
        if (k) {
          set(p.id, { key: k.id, service: k.service });
          view.show();
          flush().then(refresh);
        }
      },
    });
    const words = el('p'),
      start = el(
        'button',
        {
          type: 'button',
          class: 'card-go',
          onclick: () => {
            const its = now().service && !['router', 'other'].includes(now().service) ? now().service : '';
            settings(its || 'anthropic', {
              asked: {
                card: p.id,
                any: !its,
                saved: (k) => {
                  if (k.service === 'github' || !pane(p.id)) return;
                  set(p.id, { key: k.id, service: k.service });
                  view.show();
                  flush().then(refresh);
                },
              },
            });
          },
        },
        'Add your key',
      ),
      off = el('div', { class: 'card-off' }, words, pick, start);
    const look = el('div', { class: 'card-look text key-look' }, top, host, list, none, lock),
      bar = el(
        'div',
        { class: 'card-bar' },
        figure,
        power,
        iconButton('tune', 'Open in API keys', () => settings('', { id: now().key })),
        info,
      );
    const view = {
      root: el('div', { class: 'card-root' }, off, look, asks, bad, bar),
      wrong: '',
      trouble: '',
      seen: false,
    };

    /** Ask before code that isn't theirs gets a key. */
    function askFor(card, code) {
      const k = keyOf(now()),
        to = pane(card),
        fed = reaches(card); // what this question is about: a yes counts for no more than that
      const shut = () => {
        asks.hidden = true;
      };
      fill(
        asks,
        el('p', {}, asking(titleOf(to), code, k.host, to.opened?.title)),
        el(
          'div',
          { class: 'key-answer' },
          el(
            'button',
            {
              type: 'button',
              class: 'card-go',
              onclick: async (e) => {
                e.currentTarget.setAttribute('aria-busy', 'true');
                e.currentTarget.disabled = true;
                const r = await allow(now(), card, { stamp: code.stamp, said: true, fed });
                view.wrong = r.ok ? '' : r.error;
                shut();
                view.show();
              },
            },
            'Allow',
          ),
          el('button', { type: 'button', onclick: shut }, 'Not now'),
        ),
      );
      asks.hidden = false;
      asks.querySelector('button').focus({ preventScroll: true });
    }
    function row(to) {
      const x = now(),
        k = keyOf(x),
        ok = allowed(x, to.id),
        code = to.app === 'made' ? codeOf(to.id) : null,
        fed = reaches(to.id);
      const press = async (e) => {
        if (to.app === 'made' && !code) {
          view.wrong = 'Open that card first, so its code can be checked.';
          return view.show();
        }
        if (code?.held) {
          view.wrong = `“${titleOf(to)}” came in a file. Let it run on its own card first.`;
          return view.show();
        }
        if (code && !code.hosts.includes(k.host)) {
          view.wrong = `“${titleOf(to)}” doesn’t ask ${k.host}, so it has no use for this key.`;
          return view.show();
        }
        view.wrong = '';
        if (code && (code.by !== 'you' || code.given)) return askFor(to.id, code);
        e.currentTarget.disabled = true;
        const r = await allow(x, to.id, code ? { stamp: code.stamp, fed } : { fed });
        view.wrong = r.ok ? '' : r.error;
        view.show();
      };
      return el(
        'li',
        {},
        el(
          'span',
          { title: titleOf(to) },
          titleOf(to),
          last.open?.includes(to.id)
            ? el('small', { class: 'key-open' }, 'Agents or other cards can run it, and spend this key.')
            : null,
        ),
        ok
          ? el('small', {}, k.use?.cards[to.id]?.calls ? came(k.use.cards[to.id]) : 'Not used today')
          : el('button', { type: 'button', onclick: press }, 'Allow'),
      );
    }
    let drawn = '';
    view.show = () => {
      const x = now(),
        k = keyOf(x),
        has = !!k,
        paused = !!last?.paused.includes(p.id),
        can = choices(x);
      off.hidden = has;
      for (const n of [look, bar]) n.hidden = !has;
      if (!has) {
        asks.hidden = true;
        words.textContent = !last
          ? view.trouble || 'Looking for your key…'
          : x.key
            ? 'The key this card stood for isn’t saved any more.'
            : can.length
              ? 'Which key does this card stand for? It stays locked away on the server.'
              : `Stands for ${NAMES[x.service] ? `your ${NAMES[x.service]} key` : 'one of your API keys'}, which stays locked away on the server.`;
        pick.hidden = !can.length;
        start.hidden = !last || can.length > 0;
        const key = can.map((c) => c.id).join();
        if (pick.dataset.has !== key || !pick.options.length) {
          pick.dataset.has = key;
          fill(
            pick,
            el('option', { value: '' }, 'Choose a key'),
            can.map((c) => el('option', { value: c.id }, `${short(c)}${c.ends ? ` …${c.ends}` : ''}`)),
          );
        }
        bad.hidden = true;
        return;
      }
      tail.textContent = k.ends ? `…${k.ends}` : short(k);
      says.textContent = paused
        ? 'Paused'
        : !k.works
          ? 'Can’t be opened'
          : k.refusedAt
            ? `Refused ${time(k.refusedAt)}`
            : k.usedAt || !['router', 'other'].includes(k.service)
              ? 'Works'
              : 'Not used yet';
      host.hidden = !!NAMES[k.service];
      host.textContent = `Sent only to ${k.host}`;
      const users = cardsOf(p.id),
        key = JSON.stringify([
          users.map((u) => [
            u.id,
            titleOf(u),
            allowed(x, u.id),
            came(k.use?.cards[u.id]),
            last.open?.includes(u.id),
            u.app === 'made' && codeOf(u.id)?.stamp,
            reaches(u.id),
          ]),
        ]);
      if (key !== drawn) {
        drawn = key;
        fill(list, users.map(row));
      }
      list.hidden = !users.length;
      none.hidden = users.length > 0;
      if (document.activeElement !== only || !only.disabled) only.checked = !!k.only;
      look.classList.toggle('paused', paused);
      setIcon(
        power,
        'power',
        paused
          ? 'Go on: cards plugged in here may use the key again'
          : 'Pause: nothing plugged in here can use the key',
      );
      power.classList.toggle('held', !paused);
      power.setAttribute('aria-pressed', String(!paused));
      sum.textContent =
        k.use?.calls || !['anthropic', 'openai', 'gemini', 'openrouter'].includes(k.service) ? came(k.use) : '$0.00';
      info.lastChild.textContent =
        `This card is a handle. The key itself stays on Hetu’s server and goes only to ${k.host}: it’s never on the board, in a board file, or shown to an agent. A copy of the card starts with no cords. ${k.only ? '' : 'Until it’s only for what’s plugged in, taking away a cord doesn’t stop a Semantic card, which then uses the saved key.'}`.trim();
      const wrong =
        view.wrong ||
        view.trouble ||
        (!k.works
          ? 'This key came back from a backup and can’t be opened. Add it again in API keys.'
          : k.refusedAt
            ? `${short(k)} didn’t take this key. Replace it in API keys.`
            : '');
      bad.textContent = wrong;
      bad.hidden = !wrong;
    };
    views.add(view);
    view.show();
    refresh();
    return view.root;
  }
  /** Something on the board changed: a cord, or a card's name. */
  function show() {
    for (const v of views) v.show();
  }
  /** The one key a new Key card can stand for, or null when there are several, or none. */
  async function sole() {
    if (!last) {
      const r = await call('');
      if (r.ok) last = { cords: [], paused: [], ...r };
    }
    const all = choices({});
    return all.length === 1 ? all[0] : null;
  }
  return { view, show, refresh, name, sole, only: (id) => !!keyOf(pane(id))?.only };
}
