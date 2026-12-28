// Cards an agent may use as tools (the rules are in uses.js, the server's part in src/agents/uses.js). Each card that can be one has a
// round point on its right edge: hollow and out of sight until you point at the card, filled once agents may use it. A press on
// it opens what an agent would read about the card, and the switch. While a card is on, this page waits for uses and does them.
import { api } from '../shared/api.js';
import { toolOf, toolsOf, setsOff, unasked, workers, MAX_ABOUT } from './uses.js';
import { goesTo, untilSeen } from './live-ask.js';
import { openBeside } from '../cards/dress.js';
import { isItemCard } from '../cards/items-rules.js';
import { startIn } from '../shared/typing.js';
import { riskList, riskRows } from '../cards/risk-marks.js';

const WAYS = { text: 'text', list: 'as a list', number: 'a number from 0 to 1', trigger: 'a trigger' };

/**
 * desk: { board() (the open board: { id, layout }), node(id), stands(id) (the card, or the folded folder it's in), title(id), theme(),
 * rang(): an agent asks something. flush() (save the board now), use(gives, takes, among) (made.js), slide(id, value), busy(), points() (a card got a point, or lost it) }.
 */
export function makeTool({ el, fill, iconButton, icon }, desk) {
  const page = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('');
  let tools = {},
    sends = [],
    board = '',
    call = null,
    turn = 0,
    timer = 0;
  const log = new Map(); // card → the last uses, for its panel
  const asks = []; // { id, n (which question about it), card, name, by (the Semantic card that asks, if it's one), inputs, offs }
  const send = async (path, method, body, signal) => {
    try {
      const r = await api(`/desk/api/uses${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body && JSON.stringify(body),
        signal,
      });
      return { ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { ok: false, status: 0, error: 'You seem to be offline.' };
    }
  };

  // ---------- the point ----------
  function draw() {
    const { layout } = desk.board();
    let other = false; // a point that wasn't there, or one less
    for (const p of layout.panes) {
      const node = desk.node(p.id),
        t = tools[p.id];
      if (!node) continue;
      let b = node.querySelector(':scope > .agent-point');
      if (!t || p.open) {
        other ||= !!b;
        b?.remove();
        continue;
      }
      other ||= !b;
      if (!b)
        node.append(
          (b = el(
            'button',
            {
              class: 'agent-point',
              type: 'button',
              'aria-haspopup': 'dialog',
              'data-side': 'out',
              'data-port': 'agent',
              // A press of the mouse is desk.js's: it may be the start of a cord to a Semantic card. This is the keyboard's.
              onclick: (e) => {
                if (!e.detail) open(p.id);
              },
            },
            icon('pointer'),
          )),
        );
      const says = t.on
        ? 'Agents can use this card'
        : t.changed
          ? 'This card changed, so agents can’t use it until you switch it on again'
          : t.callers.length
            ? 'A tool of a Semantic card. Press to see who may use it'
            : 'Let agents use this card. Drag it to a Semantic card to let that use it';
      const was = b.className;
      b.classList.toggle('plugged', t.callers.length > 0);
      b.classList.toggle('on', t.on || t.callers.some((c) => c.on));
      b.classList.toggle('changed', t.changed || t.callers.some((c) => c.changed));
      other ||= b.className !== was; // in play mode it shows only while it's used
      if (b.getAttribute('aria-label') !== says) {
        b.title = says;
        b.setAttribute('aria-label', says);
      }
    }
    if (other) desk.points();
  }
  const lit = (id, how, on) => desk.node(desk.stands(id))?.classList.toggle(how, on);

  async function refresh() {
    const at = desk.board().id,
      r = await send(`?board=${encodeURIComponent(at)}`, 'GET');
    if (!r.ok || at !== desk.board().id) return;
    tools = r.tools;
    sends = r.sends;
    draw();
    desk.changed();
    const wanted = Object.values(tools).some((t) => t.on || t.callers.some((c) => c.on));
    if (board !== at || !wanted) {
      turn++;
      call?.abort();
      board = '';
      asks.length = 0;
      showAsk();
    }
    if (wanted && board !== at) {
      board = at;
      follow(++turn);
    }
  }
  /** Something changed on the board: look again soon, once it's saved. */
  function soon(ms = 1500) {
    clearTimeout(timer);
    timer = setTimeout(refresh, ms);
  }

  // ---------- the panel ----------
  /** A card that was only just plugged in may not be on this page yet: then it goes by the name the server gave. */
  const called = (o) =>
    o.title && !desk.board().layout.panes.some((p) => p.id === o.card) ? o.title : desk.title(o.card);
  const what = (offs) => {
    const names = (why) => [...new Set(offs.filter((o) => o.why === why).map((o) => `“${called(o)}”`))].join(', ');
    const gone = offs.filter((o) => o.why === 'deletes').flatMap((o) => o.names),
      live = new Set(offs.filter((o) => o.why === 'live').map((o) => o.card));
    offs = offs.filter((o) => o.why !== 'sends' || !live.has(o.card)); // said once
    return [
      gone.length && `deletes ${gone.length === 1 ? 'this row' : `these ${gone.length} rows`} from ${names('deletes')}`,
      names('judge') && 'was left to you by your rules for agents',
      names('ai') && `can start ${names('ai')}, which costs money`,
      names('sends') && `can send to a service through ${names('sends')}`,
      names('live') && `reaches ${names('live')}, which is Live`,
      names('agent') && `can steer ${names('agent')}, which has tools of its own`,
      ...offs
        .filter((o) => o.why === 'rows')
        .map(
          (o) =>
            `can send what’s in ${o.from.length ? o.from.map((n) => `“${n}”`).join(', ') : 'a Records card or from Invento'} to ${o.to.join(', ') || 'a service'}`,
        ),
    ]
      .filter(Boolean)
      .join(', and ');
  };
  /** caller: the Semantic card this is plugged into as a tool, whose yes is its own; none is for connected agents. */
  async function open(id, caller = '') {
    await desk.flush();
    await refresh();
    const mine = tools[id]?.callers.find((c) => c.card === caller);
    if (caller && !mine) return;
    const t = mine
        ? {
            ...tools[id],
            ...mine,
            name: mine.name ?? tools[id].name,
            about: mine.about ?? tools[id].about,
            reads: tools[id].reads.filter((x) => x !== caller),
            keeps: tools[id].keeps.filter((x) => x !== caller),
          }
        : tools[id],
      them = caller ? `“${desk.title(caller)}”` : 'agents',
      restore = () => desk.node(id)?.querySelector(':scope > .agent-point');
    if (!t) return;
    const name = el('input', { value: t.name, maxlength: 60, 'aria-label': 'Name', autocomplete: 'off' }),
      about = el('textarea', {
        maxlength: MAX_ABOUT,
        rows: 2,
        'aria-label': 'What it does',
        placeholder: 'What it does, in a line',
      });
    about.value = t.about;
    const said = el('p', { class: 'card-said bad tool-said', role: 'status' }),
      ports = (title, list) =>
        el(
          'div',
          { class: 'tool-ports' },
          el('h3', {}, title),
          el(
            'ul',
            {},
            list.length
              ? list.map((x) => el('li', {}, el('b', {}, x.label), ` ${WAYS[x.type]}`))
              : el('li', {}, 'Nothing'),
          ),
        );
    const go = el(
      'button',
      {
        type: 'button',
        class: `tool-go ${t.on ? 'tour-word' : 'tour-main'}`,
        disabled: !!t.barred,
        onclick: async () => {
          if (!t.on && !pop.still()) return; // it goes along with its card, so it may have come under the pointer
          go.disabled = true;
          const r = await send(
            `/cards/${id}`,
            'PUT',
            t.on
              ? { on: false, ...(caller ? { caller } : {}) }
              : {
                  on: true,
                  name: name.value,
                  about: about.value,
                  may: change?.checked ? 'change' : 'read',
                  seen: t.stamp,
                  ...(caller ? { caller } : {}),
                },
          );
          go.disabled = false;
          if (!r.ok) {
            said.textContent = r.error || 'That didn’t work. Try again.';
            return;
          }
          await refresh();
          if (caller) desk.allowed();
          pop.close();
        },
      },
      t.on ? `Stop ${them} using it` : `Let ${them} use it`,
    );
    const change = t.records ? el('input', { type: 'checkbox' }) : null;
    if (change) change.checked = t.may === 'change';
    for (const f of [name, about, ...(change ? [change] : [])]) f.disabled = t.on || !!t.barred;
    const wait = t.offs.length
        ? el(
            'p',
            { class: 'tool-wait' },
            icon('question'),
            el('span', {}, `Asks you each time${t.records ? ' it changes rows' : ''}: it ${what(t.offs)}.`),
          )
        : null,
      used = log.get(id) || [];
    const shows = t.reads.length
      ? el(
          'p',
          { class: 'tool-wait' },
          icon('info'),
          el(
            'span',
            {},
            `Can show ${them} what’s in ${[...new Set(t.reads.map((x) => `“${desk.title(x)}”`))].join(', ')}, since cords lead from there to this card.`,
          ),
        )
      : null;
    const keeps =
      t.keeps.length &&
      !t.reads.some((x) => {
        const p = desk.board().layout.panes.find((q) => q.id === x);
        return p?.app === 'records' || isItemCard(p);
      })
        ? el(
            'p',
            { class: 'tool-wait' },
            icon('info'),
            el(
              'span',
              {},
              `Can show ${them} rows from a Records card, or items from Invento, that ${[...new Set(t.keeps.map((x) => `“${desk.title(x)}”`))].join(', ')} may still have.`,
            ),
          )
        : null;
    const writes = t.writes.length
      ? el(
          'p',
          { class: 'tool-wait' },
          icon('info'),
          el(
            'span',
            {},
            `Can add, change and delete rows in ${t.writes.map((x) => `“${desk.title(x)}”`).join(', ')}, without asking.`,
          ),
        )
      : null;
    const lamps = t.lamps
      ? el(
          'p',
          { class: 'tool-wait' },
          icon('bulb'),
          el(
            'span',
            {},
            desk.board().layout.panes.find((p) => p.id === id)?.app === 'slider'
              ? `Leads to your real lamps, so ${them} can’t move it.`
              : `Leads to your real lamps, so ${them} can change their light by using it.`,
          ),
        )
      : null;
    // Whose computer it goes through: a yes is for that one.
    const plan = caller ? desk.onPlan(caller) : '';
    const through = plan
      ? el(
          'p',
          { class: 'tool-wait' },
          icon('info'),
          el('span', {}, `It runs on ${plan}, so what this card gives out goes to Anthropic, through that computer.`),
        )
      : null;
    const rows = change && [
      el(
        'p',
        { class: 'tool-wait' },
        icon('info'),
        el(
          'span',
          {},
          `${caller ? them : 'Agents'} can read every row here, and every column you add later.${plan ? '' : ` What’s read goes to the AI ${caller ? 'it runs' : 'they run'} on.`}`,
        ),
      ),
      // Claude Code on a computer gets only cards that don't write (src/agents/only-reads.js), so there's nothing to tick.
      (!plan || change.checked) &&
        el(
          'label',
          { class: 'tool-may' },
          change,
          el(
            'span',
            {},
            `${caller ? 'It' : 'They'} may also add rows and write over what’s in them, without asking. Deleting asks you each time.`,
          ),
        ),
    ];
    const strange = mine?.outside.length
      ? el(
          'p',
          { class: 'tool-wait' },
          icon('info'),
          el(
            'span',
            {},
            `Text from outside Hetu can reach ${them}, through ${mine.outside.map((o) => `“${called(o)}”`).join(', ')}. Whoever writes there could try to steer how it uses this card.`,
          ),
        )
      : null;
    // The Semantic cards it's plugged into, each with a yes of its own.
    const others = caller
      ? []
      : tools[id].callers.map((c) =>
          el(
            'button',
            {
              type: 'button',
              class: 'tool-hand',
              onclick: () => {
                pop.close(false);
                open(id, c.card);
              },
            },
            icon('pointer'),
            el(
              'span',
              {},
              c.on
                ? `“${desk.title(c.card)}” can use this card`
                : c.changed
                  ? `“${desk.title(c.card)}” can’t use this card: something changed`
                  : `Let “${desk.title(c.card)}” use this card…`,
            ),
          ),
        );
    // Leave the asking to a board (judge.js).
    const J = self.judge,
      now = J?.state(),
      hand =
        J && !t.barred
          ? el(
              'button',
              {
                type: 'button',
                class: 'tool-hand',
                onclick: async () => {
                  const no = await J.open();
                  if (no) said.textContent = no;
                  else pop.close(false);
                },
              },
              icon('branch'),
              el(
                'span',
                {},
                !now?.board
                  ? 'Let a board decide what needs asking…'
                  : now.mode === 'decide'
                    ? 'A board decides what needs asking'
                    : now.mode === 'watch'
                      ? 'A board is practising what needs asking'
                      : 'The board that can decide is off',
              ),
            )
          : null;
    const pop = openBeside(
      {
        el,
        title: caller ? `For ${them}` : 'For agents',
        label: `${caller ? desk.title(caller) : 'Agents'} and ${t.name}`,
        beside: restore(),
        restore,
        side: true,
        head: iconButton('close', 'Close', () => pop.close()),
      },
      t.barred
        ? el('p', { class: 'tool-wait' }, icon('info'), el('span', {}, t.barred))
        : el(
            'p',
            { class: 'dress-about' },
            caller
              ? t.on
                ? `${them} can use this card. It reads this:`
                : t.changed
                  ? `This card, or ${them} or what feeds it, changed since you said yes, so it’s off. It would read this:`
                  : `${them} is plugged into this card, and can use it once you say so here. It would read this:`
              : t.on
                ? 'Agents you connected can use this card. They read this:'
                : t.changed
                  ? 'This card changed since you switched it on, so it’s off. Agents would read this:'
                  : 'Agents you connected would read this:',
          ),
      name,
      about,
      rows || el('div', { class: 'tool-sides' }, ports('Goes in', t.inputs), ports('Comes out', t.outputs)),
      through,
      lamps,
      wait,
      strange,
      shows,
      keeps,
      writes,
      hand,
      others,
      used.length
        ? el(
            'ul',
            { class: 'tool-log' },
            used.map((u) => el('li', {}, el('time', {}, u.at), ` ${u.text}`)),
          )
        : null,
      said,
      go,
    );
    pop.root.style.setProperty('--theme', desk.theme());
    startIn(t.on ? go : name, pop.root);
  }

  // ---------- the question ----------
  const bar = el('div', {
    class: 'tour tool-ask',
    'data-asks': '',
    hidden: true,
    role: 'region',
    'aria-label': 'An agent asks to use a card',
  });
  const late = (fn) => {
    const drawn = performance.now();
    return () => {
      if (performance.now() - drawn > 600) return fn();
    };
  };
  /** What it would put in, or the rows it would delete, each in a block of its own: an agent's words can't pass for Hetu's. */
  const block = (label, text, all = false) =>
    el(
      'blockquote',
      { class: 'tool-gives' },
      label ? el('b', {}, label) : null,
      !all && text.length > 600 ? `${text.slice(0, 600)}… (${text.length} characters)` : text,
    );
  /** What could send rows out or steer a card with tools is shown whole: the server holds it to a length that fits. */
  const whole = (a) => a.offs.some((o) => ['rows', 'agent', 'live'].includes(o.why));
  const blocks = (a) => [
    ...a.offs.flatMap((o) => o.names || []).map((n) => block('', n)),
    ...(a.offs.some((o) => o.only)
      ? []
      : Object.entries(a.inputs).map(([k, v]) => block(k, v === true ? 'set off' : String(v), whole(a)))),
  ];
  /** The same in a line, for the card's own list of uses. */
  const given = (inputs) =>
    Object.entries(inputs)
      .map(([k, v]) =>
        v === true
          ? k
          : `${k}: ${typeof v === 'number' ? Math.round(v * 100) / 100 : `“${v.length > 600 ? `${v.slice(0, 600)}…” (${v.length} characters)` : `${v}”`}`}`,
      )
      .join(', ');
  function showAsk() {
    const a = asks[0],
      was = bar.dataset.use;
    for (const node of document.querySelectorAll('.tool-asked')) node.classList.remove('tool-asked');
    if (!a) {
      bar.hidden = true;
      delete bar.dataset.use;
      return;
    }
    lit(a.card, 'tool-asked', true);
    if (was === `${a.id} ${a.n}`) return;
    bar.dataset.use = `${a.id} ${a.n}`;
    bar.dataset.state = 'asked';
    bar.classList.toggle(
      'to-live',
      a.offs.some((o) => o.why === 'live'),
    );
    const press = (yes) =>
      late(async () => {
        for (const b of bar.querySelectorAll('button')) b.disabled = true;
        const r = await send('/press', 'POST', { id: a.id, n: a.n, yes });
        if (r.status && !r.cancelled) drop(a.id, a.n);
        else for (const b of bar.querySelectorAll('button')) b.disabled = false;
      });
    const live = a.offs.some((o) => o.why === 'live'),
      sends = live && a.offs.some((o) => o.why === 'live' && o.to?.length),
      all = el(
        'div',
        { class: 'tool-block', ...(live ? { tabindex: '0', 'aria-label': 'All of it' } : {}) },
        blocks(a),
      ),
      no = el(
        'button',
        { type: 'button', class: 'tour-word', onclick: press(false) },
        sends ? 'Don’t send' : 'Not now',
      ),
      yes = el(
        'button',
        { type: 'button', class: 'tour-main', onclick: press(true) },
        sends ? 'Send this once' : 'Run it once',
      );
    fill(
      bar,
      icon('pointer'),
      el(
        'div',
        { class: 'tour-says', role: 'status' },
        el('strong', {}, `${a.by ? `“${desk.title(a.by)}”` : 'An agent'} wants to use “${a.name}”`),
        el('span', {}, `It ${what(a.offs)}.${a.offs.some((o) => o.only) ? '' : ' It would put in:'}`),
        all,
        riskList(
          el,
          riskRows(a.risks || [{ kind: 'unknown', by: a.card, why: '' }], (x) =>
            x === a.card ? '' : called({ card: x }),
          ),
          a.together,
        ),
        goesTo(el, a.offs),
      ),
      no,
      yes,
    );
    bar.hidden = false;
    if (!live) return;
    untilSeen(el, all, yes);
    if (document.activeElement === document.body) no.focus({ preventScroll: true }); // never away from where they type
  }
  /** n: only that question about it, and not one that came since. */
  function drop(id, n = null) {
    const i = asks.findIndex((a) => a.id === id && (n === null || a.n === n));
    if (i >= 0) asks.splice(i, 1);
    showAsk();
  }

  // ---------- doing it ----------
  async function run({ id, card, inputs, offs: agreed }) {
    const { layout } = desk.board(),
      tool = toolOf(layout, card),
      p = layout.panes.find((x) => x.id === card);
    if (!tool) return { id, ok: false, why: 'The card isn’t there any more.' };
    const offs = setsOff(layout, card, (x) => (sends.includes(x.id) ? ['one'] : []));
    if (unasked(offs, agreed).length) return { id, offs }; // a cord only this page knows of so far
    lit(card, 'in-use', true);
    try {
      if (p.app === 'slider') {
        desk.slide(card, inputs.level);
        await new Promise((go) => setTimeout(go, 500));
        return { id, ok: true, settled: true, result: { level: inputs.level } };
      }
      const gives = Object.entries(inputs).map(([name, value]) => {
        const { card: to, port, type } = tool.inputs.find((x) => x.name === name);
        return { card: to, port, type, value };
      });
      return { id, ...(await desk.use(gives, tool.outputs, new Set(workers(layout, card).map((x) => x.id)))) };
    } catch (e) {
      console.error(e);
      return { id, ok: false, why: 'The card couldn’t be used.' };
    } finally {
      setTimeout(() => lit(card, 'in-use', false), 900);
      log.set(
        card,
        [
          {
            at: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
            text: given(inputs).slice(0, 90),
          },
          ...(log.get(card) || []),
        ].slice(0, 3),
      );
    }
  }
  async function follow(mine) {
    let done = null,
      tries = 0;
    while (mine === turn) {
      call = new AbortController();
      const r = await send('/next', 'POST', { page, board, ...(done ? { done } : {}) }, call.signal);
      if (mine !== turn) return;
      if (!r.ok) {
        await new Promise((go) => setTimeout(go, Math.min(30_000, 2000 * 2 ** tries++)));
        continue;
      }
      tries = 0;
      done = null;
      if (r.ask) {
        const i = asks.findIndex((a) => a.id === r.ask.id);
        if (i < 0) {
          asks.push(r.ask);
          desk.rang();
        } else asks[i] = r.ask;
        showAsk();
      }
      if (r.over) drop(r.over);
      if (r.run) {
        drop(r.run.id);
        done = await run(r.run);
      }
    }
  }
  addEventListener('pagehide', () => {
    if (board) navigator.sendBeacon('/desk/api/uses/next', JSON.stringify({ page, gone: true }));
  });
  /** Whether an agent, or a Semantic card, may use this card now, by itself or as part of a folder. */
  const usable = (id) =>
    Object.entries(tools).some(
      ([card, t]) =>
        (t.on || t.callers.some((c) => c.on)) && workers(desk.board().layout, card).some((w) => w.id === id),
    );
  /** The cards plugged into a Semantic card, for its prompt page: [{ card, title, on, changed, waits, barred }]. */
  const toolsFor = (caller) =>
    toolsOf(desk.board().layout, caller).map((card) => {
      const c = tools[card]?.callers.find((x) => x.card === caller);
      return {
        card,
        title: desk.title(card),
        on: !!c?.on,
        changed: !!c?.changed,
        waits: !!c?.offs?.length,
        barred: c?.barred || '',
      };
    });
  const self = { bar, refresh, soon, draw, open, toolsFor, usable };
  return self;
}
