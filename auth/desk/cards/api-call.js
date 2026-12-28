// The API call card (app 'api'): it asks a web service something and hands on the answer, or the parts of it that were taken out. It runs on the server
// (src/agents/ai-api.js, src/cards/api-calls.js), which asks before anything goes out. This only draws it; ai.js, which it's a part of, lends it the rest.
import { api as ask } from '../shared/api.js';
import { icon } from '../shared/icons.js';
import { late } from '../shared/late.js';
import { apiQuestion } from './api-ask.js';
import {
  DOES,
  LIMITS,
  blanksOf,
  freePick,
  grouped,
  inletsFor,
  pickName,
  readAt,
  readHeads,
  saidPath,
  takesBody,
  withOtherwise,
  wrongSetup,
} from './api-rules.js';

const GO = { GET: 'Ask', POST: 'Send', PUT: 'Change', PATCH: 'Change', DELETE: 'Delete' };
const KINDS = [
  ['', 'Any text'],
  ['number', 'A number'],
  ['one', 'One of a list'],
];
/** Take back the yes a card has. '' or what went wrong. */
const takeBack = async (card) => {
  try {
    const r = await ask(`/desk/api/sites/calls/${card}`, { method: 'DELETE' });
    return r.ok ? '' : (await r.json().catch(() => ({}))).error || 'That didn’t go through. Try again.';
  } catch {
    return 'You seem to be offline.';
  }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** h: the desk's helpers. x: what ai.js lends, { call, decided, cards, pane, set, flush, boardId, start, refresh, add, tell, when, ended, plugged, addKey }. */
export function apiView(h, x, p) {
  const { el, fill, iconButton } = h;
  const now = () => x.pane(p.id) || p;
  let saving = 0,
    left = {};
  /** Keep what was typed soon, and the inlets that go with it. A name half typed keeps its inlet until the field is left. */
  function keep(change, soon = 500) {
    left = { ...left, ...change };
    view.trouble = '';
    clearTimeout(saving);
    saving = setTimeout(put, soon);
    view.refresh();
  }
  function put() {
    clearTimeout(saving);
    const it = { ...now(), ...left },
      next = inletsFor(it),
      was = now().blanks || [],
      typing = [at, sends].includes(document.activeElement);
    const change = { ...left };
    if (!same(was, next) && !(typing && was.some((b) => !next.some((n) => n.port === b.port))))
      change.blanks = next.length ? next : undefined;
    left = {};
    if (Object.entries(change).some(([k, v]) => !same(now()[k], v))) x.set(p.id, change);
    view.refresh();
  }
  const keys = (field, was) => (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && field().tagName === 'INPUT') {
      e.preventDefault();
      field().blur();
    }
    if (e.key === 'Escape') {
      field().value = was();
      field().dispatchEvent(new Event('input'));
      field().blur();
    }
  };
  const plain = { autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' };

  // ---------- what it asks ----------
  const does = el(
    'select',
    { 'aria-label': 'What it does', onchange: () => (keep({ does: does.value }, 0), put()) },
    Object.entries(DOES).map(([k, d]) => el('option', { value: k }, d.name)),
  );
  const at = el('input', {
    type: 'text',
    'aria-label': 'Address',
    placeholder: 'api.example.com/v1/…',
    maxlength: String(LIMITS.address),
    inputmode: 'url',
    ...plain,
    onkeydown: keys(
      () => at,
      () => now().at || '',
    ),
    oninput: () => keep({ at: at.value.trim() || undefined }),
    onblur: () => put(),
  });
  const sends = el('textarea', {
    rows: '4',
    'aria-label': 'What it sends, as JSON',
    placeholder: '{ "text": "{{message}}" }',
    maxlength: String(LIMITS.body),
    ...plain,
    onkeydown: keys(
      () => sends,
      () => now().sends || '',
    ),
    oninput: () => keep({ sends: sends.value.trim() ? sends.value : undefined }),
    onblur: () => put(),
  });
  const keyed = el('input', {
      type: 'checkbox',
      onchange: () => {
        keep({ keyed: keyed.checked || undefined }, 0);
        put();
      },
    }),
    keyName = el('span'),
    keyRow = el('label', { class: 'api-key' }, keyed, keyName);
  const give = el(
    'button',
    {
      type: 'button',
      class: 'api-give',
      onclick: () =>
        x.addKey(
          '',
          p.id,
          async () => {
            keep({ keyed: true }, 0);
            put();
            await x.flush();
            await x.refresh();
          },
          { host: readAt(now().at).host },
        ),
    },
    icon('key'),
    'Add its key',
  );
  const fields = el('div', { class: 'card-fields' }),
    out = el('div', { class: 'ai-out api-out', 'data-outlets': '' }),
    asks = el('div', { class: 'api-asks', tabindex: '0' });
  const form = el('div', { class: 'api-form' }, el('div', { class: 'api-at' }, does, at), sends, fields, keyRow, give);

  // ---------- behind tune ----------
  const most = el('input', {
    type: 'number',
    min: '1',
    max: String(LIMITS.mostDay),
    onkeydown: (e) => e.stopPropagation(),
    onchange: () => {
      const n = Math.min(LIMITS.mostDay, Math.max(1, Math.round(Number(most.value)) || LIMITS.day));
      keep({ most: n === LIMITS.day ? undefined : n }, 0);
      put();
    },
  });
  const heads = el('input', {
    type: 'text',
    placeholder: 'api-version: 2',
    maxlength: '1000',
    ...plain,
    onkeydown: (e) => e.stopPropagation(),
    onchange: () => {
      const r = readHeads(heads.value.replace(/,\s*(?=[\w-]+\s*:)/g, '\n'));
      if (!r.error) {
        keep({ heads: r.heads.length ? r.heads : undefined }, 0);
        put();
      }
      view.trouble = r.error || '';
      view.refresh();
    },
  });
  const takes = el('div', { class: 'api-takes' }),
    back = el(
      'button',
      {
        type: 'button',
        title: 'The card asks you before it goes out again',
        onclick: async () => {
          view.trouble = await takeBack(p.id);
          await x.refresh();
          view.refresh();
        },
      },
      'Take back the yes',
    );
  const more = el(
    'div',
    { class: 'card-more', hidden: true },
    takes,
    el('label', {}, el('span', {}, 'A day at most'), most),
    el('label', {}, el('span', {}, 'Headers'), heads),
    back,
  );
  const tune = iconButton(
    'tune',
    'More settings',
    () => {
      more.hidden = !more.hidden;
      tune.setAttribute('aria-expanded', String(!more.hidden));
    },
    { 'aria-expanded': 'false' },
  );

  // ---------- the bar ----------
  const go = el('button', { type: 'button', class: 'card-go', onclick: press }, 'Ask');
  const answer = (ok, once) => (e) => late(() => decide(ok, once), view.askedAt)(e);
  const yes = el(
      'button',
      { type: 'button', class: 'card-go api-yes', onclick: (e) => answer(true, !!view.asks?.each)(e) },
      'Allow',
    ),
    once = el('button', { type: 'button', onclick: answer(true, true) }, 'Just this once'),
    no = el('button', { type: 'button', onclick: answer(false, false) }, 'Not now');
  const look = el('div', { class: 'card-look text api-look' }, form, asks, out);
  const view = {
    id: p.id,
    trouble: '',
    starting: false,
    busy: false,
    asks: null,
    shown: {},
    // What was typed a moment ago is kept before a run or a yes.
    save: async () => (put(), true),
    root: el(
      'div',
      { class: 'card-root' },
      look,
      more,
      el('div', { class: 'card-bar' }, go, yes, once, no, tune, el('span', { class: 'card-said', role: 'status' })),
    ),
  };

  async function press() {
    if ((x.cards.get(p.id)?.state || 'idle') !== 'idle') {
      const r = await x.call('/stop', 'POST', { board: x.boardId(), card: p.id });
      view.trouble = r.ok ? '' : r.error || 'It didn’t stop. Try again.';
      return x.refresh();
    }
    if (view.starting) return;
    put();
    view.trouble = wrongSetup(now());
    if (view.trouble) return view.refresh();
    view.starting = true;
    view.refresh();
    await x.flush();
    view.trouble = (await x.start(p.id)) || '';
    view.starting = false;
    view.refresh();
  }
  /** Answer the question that shows, and no other. */
  async function decide(ok, only) {
    const a = view.asks;
    if (!a || view.busy) return;
    view.busy = true;
    view.refresh();
    const r = await x.decided({ board: x.boardId(), card: p.id, chain: a.chain, yes: ok, n: a.n, once: only });
    view.trouble = r.ok ? '' : r.error || 'That didn’t go through. Try again.';
    await x.refresh();
    view.busy = false;
    view.refresh();
  }
  /** A part of the answer gets an outlet, or loses it. */
  function take(path) {
    const picks = now().picks || [],
      had = picks.find((k) => same(k.path, path));
    if (had) {
      const next = picks.filter((k) => k !== had);
      return keep({ picks: next.length ? next : undefined }, 0);
    }
    const port = freePick(picks);
    if (!port) {
      view.trouble = `A card has ${LIMITS.picks} outlets for parts. Press one to take it back.`;
      return view.refresh();
    }
    keep({ picks: [...picks, { port, name: pickName(path, picks), path }] }, 0);
  }

  // ---------- drawing ----------
  const again = (name, key, draw) => {
    const s = JSON.stringify(key);
    if (view.shown[name] === s) return;
    view.shown[name] = s;
    draw();
  };
  /** A field for each placeholder that nothing is plugged into. */
  const drawFields = (list) =>
    fill(
      fields,
      list.map(({ name, otherwise = '' }) => {
        const box = el('input', {
          type: 'text',
          value: otherwise,
          maxlength: '200',
          ...plain,
          onkeydown: keys(
            () => box,
            () => otherwise,
          ),
          onchange: () => {
            put();
            const next = withOtherwise(now(), name, box.value);
            at.value = next.at || '';
            sends.value = next.sends || '';
            keep(next, 0);
            put();
          },
        });
        return el('label', { class: 'card-field' }, el('span', {}, name), box);
      }),
    );
  /** What may fill each placeholder: any text, a number, or one of a list. */
  const drawTakes = (names, fills) =>
    fill(
      takes,
      names.map((name) => {
        const f = fills.find((k) => k.name === name);
        const save = (is, of) => {
          const rest = (now().fills || []).filter((k) => k.name !== name),
            next = !is ? rest : [...rest, is === 'number' ? { name, is } : { name, is, of }];
          keep({ fills: next.length ? next : undefined }, 0);
          put();
        };
        const list = el('input', {
          type: 'text',
          value: f?.of?.join(', ') || '',
          placeholder: 'Boston, New York',
          'aria-label': `What “${name}” can be`,
          hidden: f?.is !== 'one',
          onkeydown: (e) => e.stopPropagation(),
          onchange: () => {
            const of = list.value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
            if (of.length) save('one', of);
          },
        });
        const kind = el(
          'select',
          {
            onchange: () => {
              list.hidden = kind.value !== 'one';
              if (kind.value === 'one') list.focus();
              else save(kind.value);
            },
          },
          KINDS.map(([k, t]) => el('option', { value: k }, t)),
        );
        kind.value = f?.is || '';
        return el('div', { class: 'api-take' }, el('label', {}, el('span', {}, name), kind), list);
      }),
    );
  function drawAnswer(c, it) {
    const picks = it.picks || [],
      parts = c?.api?.parts,
      rows = [
        ...picks
          .filter((k) => !parts?.some((r) => same(r.path, k.path)))
          .map((k) => ({ path: k.path, value: c?.answeredAt ? 'Not in the answer' : '' })),
        ...(parts || []),
      ];
    if (rows.length)
      return fill(
        out,
        el('p', { class: 'api-hint' }, parts ? 'Press what you want to take out' : 'Taken out of the answer'),
        el(
          'div',
          { class: 'card-pick' },
          grouped(rows).flatMap(({ of, rows }) => [
            of ? el('p', { class: 'api-of' }, of) : null,
            ...rows.map(({ path, value }) => {
              const pick = picks.find((k) => same(k.path, path)),
                said = saidPath(path);
              return el(
                'button',
                {
                  type: 'button',
                  'aria-pressed': String(!!pick),
                  'aria-label': `${said}: ${value}`,
                  title: said,
                  ...(pick ? { 'data-outlet': pick.port } : {}),
                  onclick: () => take(path),
                },
                el('span', {}, saidPath(path.slice(-1))),
                el('small', {}, exactly(value)),
                icon(pick ? 'cord' : 'plus'),
              );
            }),
          ]),
        ),
      );
    fill(
      out,
      c?.answeredAt
        ? el('p', { class: 'send-text' }, c.answer || 'It answered without any words.')
        : el(
            'p',
            { class: 'card-empty' },
            it.at ? 'It asks you before the first time.' : 'Type a service’s address. {{city}} in it makes an inlet.',
          ),
    );
  }
  const exactly = (v) => (v.length > 40 ? `${v.slice(0, 39)}…` : v);
  // A request that's longer than the card is said yes to whole, so the card says when there's more of it.
  const below = () => look.scrollHeight - look.clientHeight - look.scrollTop > 4;
  look.addEventListener('scroll', () => view.asks && view.refresh(), { passive: true });
  new ResizeObserver(() => view.asks && view.refresh()).observe(look);

  view.refresh = () => {
    const c = x.cards.get(p.id),
      it = { ...now(), ...left },
      api = c?.api,
      asking = c?.asking || [],
      state = view.starting ? 'waiting' : c?.state || 'idle';
    x.ended(view, c);
    const before = view.asks;
    view.asks = asking[0] || null;
    if (view.asks && (view.asks.chain !== before?.chain || view.asks.n !== before.n)) {
      view.askedAt = performance.now();
      look.scrollTop = 0;
    }
    const a = view.asks,
      { host = '' } = readAt(it.at);
    for (const [field, value] of [
      [does, it.does || 'GET'],
      [at, it.at || ''],
      [sends, it.sends || ''],
      [most, String(it.most || LIMITS.day)],
      [heads, (it.heads || []).map((k) => `${k.name}: ${k.value}`).join(', ')],
    ])
      if (document.activeElement !== field && field.value !== value && !(field === heads && view.trouble))
        field.value = value;
    form.hidden = out.hidden = tune.hidden = !!a;
    asks.hidden = !a;
    if (a) more.hidden = true;
    tune.setAttribute('aria-expanded', String(!more.hidden));
    sends.hidden = !takesBody(it);
    const blanks = blanksOf(it),
      open = blanks.filter((b) => !x.plugged(p.id, it.blanks?.find((k) => k.name === b.name)?.port));
    fields.hidden = !open.length;
    if (!fields.contains(document.activeElement)) again('fields', open, () => drawFields(open));
    const names = blanks.map((b) => b.name);
    if (!takes.contains(document.activeElement))
      again('takes', [names, it.fills], () => drawTakes(names, it.fills || []));
    const here = api?.host === host;
    keyRow.hidden = !(here && api.key && !api.key.no);
    if (!keyRow.hidden) {
      keyed.checked = !!it.keyed;
      keyName.textContent = `Use your key “${api.key.name}”${api.key.ends ? `, …${api.key.ends}` : ''}`;
    }
    // Only a service that wants a key gets the button for one.
    give.hidden = !(here && host && !api.key && (it.keyed || /\(40[13]\)/.test(c?.problem || '')));
    back.hidden = !api?.yes;
    again('answer', [it.picks, c?.answer, c?.answeredAt, api?.parts, !!it.at], () => drawAnswer(c, it));
    if (a) again('ask', a, () => fill(asks, apiQuestion(h, a)));
    for (const b of [yes, once, no]) b.hidden = !a;
    once.hidden ||= !!a?.each;
    if (a)
      yes.textContent = a.each
        ? `${{ GET: 'Read', POST: 'Send', DELETE: 'Delete' }[a.does] || 'Change'} this one`
        : 'Allow';
    yes.disabled = once.disabled = no.disabled = view.busy;
    go.hidden = !!a;
    go.textContent = state === 'idle' ? GO[it.does] || 'Ask' : 'Stop';
    const pane = view.root.closest('.pane');
    pane?.classList.toggle('asking', !!a);
    pane?.classList.toggle('working', state === 'running');
    const bad = view.trouble || (state === 'idle' && !a && c?.problem) || '';
    x.tell(
      view.root,
      bad ||
        (state === 'running'
          ? 'Asking…'
          : state === 'waiting'
            ? 'Waiting its turn…'
            : a
              ? [below() ? 'More below' : '', asking.length > 1 ? `1 of ${asking.length}` : '']
                  .filter(Boolean)
                  .join(', ')
              : [c?.answeredAt && x.when(c.answeredAt), api?.today && `${api.today} of ${it.most || LIMITS.day} today`]
                  .filter(Boolean)
                  .join(', ')),
      !!bad,
    );
  };
  return x.add(view);
}
