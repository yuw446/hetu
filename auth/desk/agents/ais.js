// The AIs connected to Hetu over the MCP, and what they're doing now: their icons among those of who's here
// (who.js), the list behind them, and the Connected AIs card. The server says it as it happens (src/agents/live.js): names, times and how a call ended, never what was said. The names
// are the programs' own words, so they're only ever put in as text.
import { api } from '../shared/api.js';
import { icon } from '../shared/icons.js';
import { colourCss } from '../cards/dress.js';
import { makeBoardGate } from './board-gate.js';
import { makeHarmlessSwitch } from './harmless-switch.js';
import { makeWho } from './who.js';
import { makeAtWork } from './at-work.js';
import { makeDoneLately, makeStopAll } from './done-lately.js';
import { makeAllowedList } from './allowed.js';
import { makeRim } from '../boards/rim.js';
import { makeDoingBar } from './doing-bar.js';
import { busyOf, wouldDo } from './ais-out.js';
import { appQuestion, askLines } from './app-asks.js';
import { makeAppSessions, makeYolo } from './app-sessions.js';
import { untilSeen } from './live-ask.js';

const DAY = 24 * 3600_000,
  LINGER = 4000; // ms a call stays in view after it's over: most take less than one
const AGAIN = [2000, 5000, 15_000, 60_000]; // ms before asking again after the line broke

/** What stands out now, from what the server said. over(call): whether it has been over for long enough. */
export function gist({ connections, calls }, over) {
  const nameOf = (conn) => connections.find((c) => c.conn === conn)?.name || 'AI',
    waits = connections.filter((c) => c.waiting);
  if (waits.length)
    return {
      is: 'ask',
      who: waits.length > 1 ? `${waits.length} AIs` : waits[0].name,
      what: waits.length > 1 ? 'wait for you' : 'waits for you',
    };
  const now = calls.filter((c) => c.state !== 'refused' && !over(c)),
    who = [...new Set(now.map((c) => c.conn))];
  if (!who.length) return { is: '', who: '', what: '' };
  return who.length > 1
    ? { is: 'on', who: `${who.length} AIs`, what: 'working' }
    : { is: 'on', who: nameOf(who[0]), what: titleOf(now[0]) };
}
/** What a call is, in words. One without a title asked for a tool that isn't there. */
export const titleOf = (c) => c.title || 'An unknown tool';
/** When it was, short: "now", "2 min", "9:12 AM", "Dec 22". */
export function ago(at, now) {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min`;
  const d = new Date(at);
  return d.toDateString() === new Date(now).toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
/** Which computers are there, and what they can do: a list of who can answer goes by it. */
const ableNow = (x) => JSON.stringify((x.computers || []).map((c) => [c.id, c.name, c.on, c.can]));
const ENDS = { failed: 'didn’t work', refused: 'refused', unknown: 'no answer' };

/** h: the desk's helpers. who: what the icons need of the desk (who.js). panel: the list they open. addCard(): put the card on the board. connect(): the steps to connect an AI.
 *  pane(id), set(id, change): a card on the board. plugged(id, outlet?): whether a cord leaves it. off(id, outlet): set off what's plugged in
 *  there on this page. titleOf(id). changed(): what a card gives out is different now. went(): a yes set off a chain. openSent(id): look at a board an AI sent. wroteNote(id): an agent changed that note.
 *  allowed: what the list of what's allowed needs of the desk (allowed.js), or false in Work, which has none. halted(at): everything was stopped then, or 0. pill(node): put a mark in the top bar. flash(text): say it for a moment. howThey(): open the board that says how agents work, answering what went wrong, or ''. Null for someone who has none. */
export function makeAis(
  h,
  {
    who: desk,
    panel,
    addCard,
    connect,
    pane = () => null,
    set = () => {},
    plugged = () => false,
    off = () => {},
    titleOf: nameOfCard = () => '',
    cards = () => [],
    changed = () => {},
    went = () => {},
    openSent = () => {},
    wroteNote = () => {},
    howThey = null,
    allowed: kit,
    halted: showHalted = () => {},
    pill = () => {},
    flash = () => {},
  },
) {
  const { el, fill, iconButton, setIcon } = h,
    views = new Set(),
    ended = new Map(); // ended: a call's number → when this page heard it was over
  let stopAll = null, // the button in the open list
    line = null,
    last = null,
    skew = 0,
    tries = 0,
    retry = 0,
    tick = 0;
  const now = () => Date.now() + skew; // the server's clock: this computer's may be wrong
  const over = (c) => c.state !== 'running' && !(ended.get(c.n) > Date.now() - LINGER);

  // ---------- hearing of it ----------
  function hear(x) {
    skew = x.now - Date.now();
    tries = 0;
    const known = new Set(x.calls.map((c) => c.n));
    for (const n of ended.keys()) if (!known.has(n)) ended.delete(n);
    for (const c of x.calls) if (c.state !== 'running' && !ended.has(c.n)) ended.set(c.n, (c.done || c.at) - skew);
    const was = last;
    last = x;
    if (x.presses?.waits.length) dispatchEvent(new CustomEvent('hetu:presses', { detail: x.presses.waits })); // harmless-press.js
    draw();
    if (was && ableNow(was) !== ableNow(x)) dispatchEvent(new Event('hetu:computers')); // lists of who can answer look again
    goneOff(was?.outs, x);
    for (const id in x.notes) if (was && x.notes[id] !== was.notes?.[id]) wroteNote(id);
  }
  /** What the server let out since the last look: on this board, the cards the page runs hear of it here. One that's long over isn't news. */
  function goneOff(was, x) {
    let news = false;
    for (const [id, o] of Object.entries(x.outs || {})) {
      const had = was?.[id];
      if (had?.call?.text !== o.call?.text || had?.busy !== o.busy) news = true;
      for (const [kind, outlet] of [
        ['call', 'trigger'],
        ['waits', 'waits'],
      ])
        if (was && o[kind] && o[kind].n !== had?.[kind]?.n && x.now - o[kind].at < 30_000 && pane(id)) off(id, outlet);
    }
    if (news) changed();
  }
  /** The text a card last gave out, undefined when this page doesn't know of one. */
  const textOf = (id) => last?.outs?.[id]?.call?.text;
  /** How busy the AIs are, 0 to 1, or null where that number may not go. */
  const level = (id) => (last && !last.lost && last.outs?.[id]?.busy ? busyOf(last.calls, now()) : null);
  /** Only while the page is in view, or a card here gives something out: a chime is for when they're looking elsewhere. Each open one holds a line to the server. */
  function listen() {
    clearTimeout(retry);
    if (document.hidden && !cards().some((id) => pane(id)?.on && plugged(id))) {
      line?.close();
      line = null;
      return;
    }
    if (line && line.readyState !== 2) return;
    const mine = (line = new EventSource('/desk/api/ais'));
    mine.onmessage = (e) => {
      if (line === mine) hear(JSON.parse(e.data));
    };
    // Without a line nothing here is known to be true any more, so it stops saying that someone is at work.
    mine.onerror = () => {
      if (line !== mine) return;
      mine.close();
      line = null;
      if (last) {
        last = { ...last, lost: true };
        draw();
      }
      retry = setTimeout(listen, AGAIN[Math.min(tries++, AGAIN.length - 1)]);
    };
  }
  const who = makeWho(h, desk, { row: rowOf, all: () => toggle(true), now }),
    rim = makeRim(h, desk),
    doing = makeDoingBar(h, desk, now),
    yolo = makeYolo(h, { place: pill, failed: flash, clock: (at) => clock(at) });
  document.addEventListener('visibilitychange', listen);
  addEventListener('online', listen);
  /** As it is now. An AI's place is only told with news, so one that's been quiet for too long leaves it here too. */
  const shown = () => {
    const x = heard();
    return x.connections.some((c) => c.at?.until <= now())
      ? { ...x, connections: x.connections.map(({ at, ...c }) => (at?.until > now() ? { ...c, at } : c)) }
      : x;
  };
  const heard = () =>
    last.lost
      ? {
          ...last,
          connections: last.connections.map(({ waiting, ...c }) => c),
          computers: [],
          pages: [],
          calls: last.calls.map((c) => (c.state === 'running' ? { ...c, state: 'unknown' } : c)),
        }
      : last;

  function draw() {
    clearTimeout(tick);
    const x = shown(),
      g = gist(x, over);
    who.show(x, g, over);
    showHalted(x.halted || 0);
    boardGate.show(x);
    harmless.show(x.presses);
    yolo.show(x.lost ? 0 : x.yolo || 0);
    stopAll?.show(!!x.halted);
    const holds = Math.min(rim.show(x, now()), doing.show(x));
    if (!x.connections.length) toggle(false);
    else if (!panel().hidden) list(x);
    for (const v of views) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        views.delete(v);
        continue;
      }
      v.refresh(x);
    }
    // Look again when the first of these goes out of view, and now and then for the times.
    const left = x.calls
      .filter((c) => c.state !== 'running' && !over(c))
      .map((c) => ended.get(c.n) + LINGER - Date.now());
    if (!document.hidden) tick = setTimeout(draw, Math.max(100, Math.min(30_000, holds, ...left)));
  }

  // ---------- the list ----------
  const many = (n, x) =>
    `${n ? n.toLocaleString() : 'No'} ${n === 1 ? 'call' : 'calls'} ${x.from ? `since ${clock(x.from)}` : 'in the last hour'}`;
  const clock = (at) => new Date(at - skew).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  function toggle(open = panel().hidden) {
    if (panel().hidden === !open) return;
    if (open) who.close();
    panel().hidden = !open;
    if (!open || !last) return;
    fill(
      panel(),
      el(
        'div',
        { class: 'spend-head' },
        el('h2', {}, 'Connected AIs'),
        iconButton('close', 'Close', () => {
          toggle(false);
          who.focus();
        }),
      ),
      el('div', { class: 'spend-body' }),
      el(
        'div',
        { class: 'spend-foot ai-foot' },
        (stopAll = makeStopAll(h, halt)).root,
        el(
          'button',
          {
            type: 'button',
            title: 'The same on the board, with the last calls',
            onclick: () => {
              toggle(false);
              addCard();
            },
          },
          icon('plus'),
          'As a card',
        ),
        howThey &&
          el(
            'button',
            {
              type: 'button',
              title: 'The steps an agent goes through for a wish, on a board you can change',
              onclick: async (e) => {
                const b = e.currentTarget,
                  no = await howThey();
                if (no) b.title = b.lastChild.textContent = no;
                else toggle(false);
              },
            },
            icon('flow'),
            el('span', {}, 'How agents work'),
          ),
        el(
          'p',
          {},
          'A pause can be undone. To disconnect them for good, go to ',
          el('a', { href: '/account' }, 'your account'),
          '.',
        ),
      ),
    );
    rows = connections();
    panel()
      .querySelector('.spend-body')
      .append(boardGate.block, harmless.root, rows.root, atWork.root, lately.root, allowed ? allowed.root : '');
    if (allowed) for (const x of [lately, allowed]) x.fresh(); // Work has neither
    stopAll.show(!!last.halted);
    list(shown());
    panel().querySelector('button').focus();
    panel().onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        toggle(false);
        who.focus();
      }
    };
  }
  let rows = null;
  const harmless = makeHarmlessSwitch(h, { send });
  const boardGate = makeBoardGate({ ...h, icon }, desk, {
    send,
    nameOf: (conn) => last?.connections.find((c) => c.conn === conn)?.name || 'An AI',
    ago: (at) => ago(at, now()),
  });
  const atWork = makeAtWork(h, { ...desk, face: (conn) => who.face(conn) }, () => toggle(false));
  const lately = makeDoneLately(h, { face: (conn) => who.face(conn), ago: (at) => ago(at, now()) });
  const allowed = kit && makeAllowedList(h, { ...kit, skew: () => skew });
  /** Stop everything that agents do, or let it go on (src/agents/halt.js). Answers an error in words, or ''. */
  const halt = (on) => send('/desk/api/halt', 'POST', { on });
  function list(x) {
    rows?.refresh(x);
    atWork.refresh();
  }

  // ---------- one row for each connection: what it does, its name, its limit and the switch ----------
  /** Send a change, and show what the server then says. Answers an error in words, or ''. */
  const change = (conn, b) => send(`/desk/api/ais/${conn}`, 'PUT', b);
  async function send(path, method, b, then = () => {}) {
    try {
      const r = await api(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }),
        x = await r.json().catch(() => ({}));
      if (!r.ok) return x.error || 'That didn’t work. Try again in a moment.';
      hear(x);
      then(x);
      return '';
    } catch {
      return 'You seem to be offline, so nothing changed.';
    }
  }
  function rowOf(conn) {
    const name = el('b', { class: 'name' }),
      small = el('small', {}),
      counts = el('small', {}),
      bad = el('small', { class: 'bad', role: 'status' }),
      asks = el('div', { class: 'ai-lets', hidden: true }),
      inApps = makeAppSessions(h, { conn, send, clock }),
      keys = (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.target.blur();
      };
    let c = null;
    const set = async (b) => {
      const why = await change(conn, b);
      bad.className = 'bad';
      bad.textContent = why;
      if (why) fields();
    };
    const label = el('input', {
      type: 'text',
      maxlength: '40',
      onkeydown: keys,
      onchange: () => set({ label: label.value }),
    });
    const limit = el('input', {
      type: 'number',
      min: '1',
      max: '2000',
      step: '1',
      inputmode: 'numeric',
      placeholder: 'No limit',
      onkeydown: keys,
      onchange: () =>
        set({ perHour: limit.value ? Math.max(1, Math.min(2000, Math.round(Number(limit.value)) || 1)) : 0 }),
    });
    const more = el(
      'div',
      { class: 'ai-more', hidden: true },
      el('label', {}, 'Name', label),
      el('label', {}, 'Calls an hour', limit),
    );
    const tune = iconButton(
      'tune',
      'Name and limit',
      () => {
        more.hidden = !more.hidden;
        tune.setAttribute('aria-expanded', String(!more.hidden));
        if (!more.hidden) label.focus();
      },
      { 'aria-expanded': 'false' },
    );
    const power = iconButton('power', 'Pause', () => set({ paused: !c.paused }));
    const root = el(
      'li',
      {},
      el('i', { 'aria-hidden': 'true' }),
      name,
      el('span', { class: 'ai-tools' }, tune, power),
      small,
      counts,
      boardGate.tick(conn),
      asks,
      inApps.root,
      bad,
      more,
    );
    let asked = '';
    /** What it asks, which waits here for their yes or no: whom it wants to let in, which the server takes only with a fresh check, and a few more of what agents may do so many times a day. */
    function letIn(x) {
      const all = (x.asked || []).filter((a) => a.conn === conn && !x.lost),
        more = (x.more || []).filter((a) => a.conn === conn && !x.lost),
        access = (x.access || []).filter((a) => a.conn === conn && !x.lost),
        sent = (x.sent || []).filter((a) => a.conn === conn && !x.lost),
        apps = (x.apps || []).filter((a) => a.conn === conn && !x.lost),
        quiet = !x.lost && !!x.quiet?.includes(conn),
        is = `${[...all, ...more, ...sent, ...access, ...apps].map((a) => a.id).join(' ')}${quiet ? ' quiet' : ''}`;
      if (is === asked) return;
      const drawn = performance.now();
      asked = is;
      asks.hidden = !is;
      const again =
        quiet &&
        el(
          'div',
          { class: 'ai-asking', 'data-asks': '' },
          el('p', { class: 'ai-would' }, 'You said no 3 times in a row, so it can’t ask to let anyone in.'),
          el(
            'div',
            { class: 'ai-bar' },
            el(
              'button',
              {
                type: 'button',
                onclick: async () => {
                  if (performance.now() - drawn < 600) return;
                  const why = await send('/desk/api/ais/asked', 'POST', { again: conn });
                  bad.className = 'bad';
                  bad.textContent = why;
                },
              },
              'Let it ask again',
            ),
          ),
        );
      /** One question. once: a third button, when the first says yes for a session. says: its lines. yes, no: what its buttons say. path: where the answer goes. go: what yes does here, when it isn't an answer yet. */
      const question = (a, path, says, yes, no, go = null, once = '') => {
        const box = el('div', { class: 'ai-asking', 'data-asks': '' }),
          answer = async (yes, session = false) => {
            if (performance.now() - drawn < 600) return; // meant for what was here a moment ago
            if (yes && go) return go();
            for (const b of box.querySelectorAll('button')) b.disabled = true;
            bad.className = 'told';
            bad.textContent = '';
            const why = await send(path, 'POST', { id: a.id, yes, ...(session ? { session } : {}) }, (r) => {
              bad.textContent = r.said || '';
            });
            if (why) {
              bad.className = 'bad';
              bad.textContent = why;
            }
            for (const b of box.querySelectorAll('button')) b.disabled = false;
          };
        fill(
          box,
          says,
          el(
            'div',
            { class: 'ai-bar' },
            el(
              'button',
              { type: 'button', class: 'card-go', onclick: () => answer(true, !!once) },
              icon(go ? 'eye' : 'check'),
              yes,
            ),
            once ? el('button', { type: 'button', onclick: () => answer(true) }, once) : null,
            el('button', { type: 'button', onclick: () => answer(false) }, icon('close'), no),
          ),
        );
        const whole = box.querySelector('[data-whole]');
        if (whole) untilSeen(el, whole, box.querySelector('.card-go'));
        return box;
      };
      fill(
        asks,
        all.map((a) => {
          const back = a.kind === 'unblock';
          return question(
            a,
            '/desk/api/ais/asked',
            [
              el(
                'p',
                { class: 'ai-wrote' },
                back ? 'Let ' : 'Invite ',
                el('b', {}, a.email),
                back ? ' back in?' : ` to ${a.app}?`,
              ),
              a.may ? el('p', { class: 'ai-would' }, 'They may invite others too.') : null,
            ],
            back ? 'Let back in' : 'Invite',
            'No',
          );
        }),
        more.map((a) => {
          const boards = a.kind === 'boards';
          return question(
            a,
            '/desk/api/ais/more',
            [
              el(
                'p',
                { class: 'ai-wrote' },
                `Let AIs ${boards ? 'make' : 'send'} ${a.more} more ${boards ? 'boards' : 'feedback tickets'}?`,
              ),
              el(
                'p',
                { class: 'ai-would' },
                `They ${boards ? 'made' : 'sent'} ${a.n} in 24 hours, the most without asking you.`,
                a.its ? [' The next would be “', el('b', {}, a.its), '”.'] : null,
              ),
            ],
            `Allow ${a.more} more`,
            'Not now',
          );
        }),
        access.map((a) => question(a, '/desk/api/ais/access', askLines(el, a), a.yes || 'Allow once', 'No')),
        apps.map((a) => question(a, '/desk/api/linked/answer', ...appQuestion(el, a, c.name))),
        sent.map((a) =>
          question(
            a,
            '/desk/api/ais/sent',
            [
              el('p', { class: 'ai-wrote' }, 'It sent you a board: “', el('b', {}, a.name), '”.'),
              el(
                'p',
                { class: 'ai-would' },
                `${a.cards} ${a.cards === 1 ? 'card' : 'cards'}. It isn’t on your desk until you add it.`,
              ),
            ],
            'Look at it',
            'No thanks',
            () => openSent(a.id),
          ),
        ),
        again,
      );
    }
    const fields = () => {
      for (const [f, v] of [
        [label, c.label || ''],
        [limit, c.perHour ? String(c.perHour) : ''],
      ])
        if (document.activeElement !== f) f.value = v;
      label.placeholder = c.label ? '' : c.name;
    };
    return {
      root,
      refresh(x) {
        c = x.connections.find((k) => k.conn === conn);
        const its = x.calls.filter((k) => k.conn === conn),
          at = its.find((k) => k.state !== 'refused' && !over(k)),
          was = its.find((k) => k.state !== 'refused');
        const full = !c.paused && c.next > now(),
          when = was && ago(was.at, now());
        root.className = `ai-row ${c.paused ? 'off' : c.waiting ? 'ask' : at ? 'on' : ''}`;
        const does = c.paused
          ? `Paused since ${ago(c.paused, now()) === 'just now' ? 'just now' : clock(c.paused)}`
          : full
            ? `At its limit until ${clock(c.next)}`
            : c.waiting
              ? 'Waits for your yes'
              : at
                ? titleOf(at)
                : was
                  ? `${titleOf(was)}, ${when}${when.endsWith('min') ? ' ago' : ''}`
                  : '';
        // One that appeared lately stands out, in case it isn't one they know.
        const count = [
          c.perHour ? `${c.hour} of ${c.perHour} ${c.perHour === 1 ? 'call' : 'calls'} an hour` : many(c.hour, x),
          c.ended ? 'Disconnected' : now() - c.since < DAY ? 'New today' : '',
        ]
          .filter(Boolean)
          .join(' · ');
        if (name.textContent !== c.name) name.textContent = c.name;
        for (const [line, says] of [
          [small, does.replace('since just now', 'just now') || 'Quiet'],
          [counts, count],
        ])
          if (line.textContent !== says) line.textContent = says;
        setIcon(power, 'power', c.paused ? `Let ${c.name} call again` : `Pause ${c.name}`);
        power.classList.toggle('held', !c.paused);
        power.setAttribute('aria-pressed', String(!c.paused));
        fields();
        letIn(x);
        inApps.refresh(x);
      },
    };
  }
  /** The rows, changed in place, so that what's being typed or pressed stays where it is. */
  function connections() {
    const all = new Map(),
      ul = el('ul', { class: 'ai-rows' }),
      apart = el('p', { class: 'ai-apart' }),
      root = el('div', { class: 'ai-list', style: { '--accent': colourCss('teal') } }, ul, apart);
    return {
      root,
      refresh(x) {
        for (const conn of all.keys())
          if (!x.connections.some((c) => c.conn === conn)) {
            all.get(conn).root.remove();
            all.delete(conn);
          }
        for (const c of x.connections) {
          if (!all.has(c.conn)) {
            const r = rowOf(c.conn);
            all.set(c.conn, r);
            ul.append(r.root);
          }
          all.get(c.conn).refresh(x);
        }
        apart.hidden = !x.others?.length;
        apart.textContent = x.others?.length
          ? `${x.others.join(' and ')} ${x.others.length > 1 ? 'are' : 'is'} also connected to an AI directly. Hetu can’t see or pause that.`
          : '';
      },
    };
  }

  // ---------- the card ----------
  function view(p) {
    const calls = el('ul', { class: 'card-list ai-calls' }),
      each = connections(),
      more = el('div', { class: 'card-more ai-each', hidden: true }, each.root),
      figure = el('b', {}, '–'),
      unit = el('span', {}),
      said = el('span', { class: 'card-said', role: 'status' });
    const tip = `tip-${p.id}`,
      info = el(
        'span',
        { class: 'card-info' },
        el(
          'button',
          {
            class: 'icon',
            type: 'button',
            'data-icon': 'info',
            'aria-label': 'About',
            'aria-expanded': 'false',
            'aria-describedby': tip,
          },
          icon('info'),
        ),
        el(
          'span',
          { class: 'card-tip', id: tip, role: 'tooltip' },
          'What the AIs you connected do in Hetu, as it happens: which tool, when, and how it ended. Not what was said. Only you see it.',
        ),
      );
    const tune = iconButton(
      'tune',
      'Each AI: pause, name and limit',
      () => {
        more.hidden = !more.hidden;
        tune.setAttribute('aria-expanded', String(!more.hidden));
      },
      { 'aria-expanded': 'false' },
    );
    const mine = () => pane(p.id) || p,
      pick = el('select', { onchange: () => set(p.id, { calls: pick.value || undefined }) }),
      starts = el('label', {}, 'Sets off cards on', pick);
    more.prepend(starts);
    const power = iconButton('power', 'Turn on', () => {
      set(p.id, { on: mine().on ? undefined : true });
      if (last) view.refresh(shown());
    });
    const question = el('div', { class: 'ai-asking', 'data-asks': '', hidden: true });
    const look = el('div', { class: 'card-look text' }, question, calls),
      bar = el(
        'div',
        { class: 'card-bar' },
        el('p', { class: 'card-figure' }, figure, ' ', unit),
        said,
        info,
        power,
        tune,
      );
    const none = el(
      'div',
      { class: 'card-off' },
      el('p', {}, 'No AI is connected to Hetu yet.'),
      el('button', { class: 'card-go', type: 'button', onclick: (e) => connect(e.currentTarget) }, 'Connect your AI'),
    );
    const view = { root: el('div', { class: 'card-root' }, look, more, bar) };
    let was = '',
      asked = '',
      gone = '',
      bye = 0;
    /** The question is over. Why nothing ran stays in its place for a while. */
    function leave() {
      question.hidden = !gone;
      fill(question, gone ? el('p', { class: 'ai-would', role: 'status' }, gone) : '');
      clearTimeout(bye);
      if (gone)
        bye = setTimeout(() => {
          gone = '';
          if (!asked) leave();
        }, 20_000);
    }
    /** What it would set off waits here for their yes: with what it would do, as an agent's use of a card does. */
    function ask(a, who) {
      view.root.closest('.pane')?.classList.toggle('asking', !!a);
      if ((a?.id || '') === asked) return;
      asked = a?.id || '';
      question.hidden = false;
      if (!a) return leave();
      gone = '';
      const no = el('p', { class: 'ai-would', role: 'status' }),
        drawn = performance.now(),
        press = async (yes) => {
          if (performance.now() - drawn < 600) return; // meant for the question that was here a moment ago
          for (const b of question.querySelectorAll('button')) b.disabled = true;
          const why = await send('/desk/api/ais/answer', 'POST', { card: p.id, id: a.id, yes });
          if (yes && !why) went();
          gone = why;
          if (asked !== a.id) return leave(); // the question went with that answer
          no.textContent = why;
          for (const b of question.querySelectorAll('button')) b.disabled = false;
        };
      fill(
        question,
        el('p', { class: 'ai-wrote' }, a.text),
        el(
          'p',
          { class: 'ai-would' },
          who && !a.text.startsWith(who) ? `${a.text.split(' ', 2).join(' ')} is ${who}. ` : '',
          wouldDo(a.need, nameOfCard),
        ),
        el(
          'div',
          { class: 'ai-bar' },
          el('button', { type: 'button', class: 'ai-yes', onclick: () => press(true) }, icon('check'), 'Yes, once'),
          el('button', { type: 'button', onclick: () => press(false) }, icon('close'), 'No'),
        ),
        no,
      );
    }
    view.refresh = (x) => {
      const off = !x.connections.length;
      if (off !== !!none.parentNode) view.root.replaceChildren(...(off ? [none] : [look, more, bar]));
      if (off) return;
      each.refresh(x);
      const q = mine().on && !x.lost ? x.outs?.[p.id]?.ask : null;
      ask(q, x.connections.find((c) => c.conn === q?.conn)?.name);
      const out = plugged(p.id);
      power.hidden = starts.hidden = !out;
      setIcon(
        power,
        'power',
        mine().on ? 'Turn off: it sets off no other cards' : 'Turn on: it sets off the cards plugged in',
      );
      power.classList.toggle('held', !!mine().on);
      const kinds = [
          ...new Set([
            ...(mine().calls && mine().calls !== 'changes' ? [mine().calls] : []),
            ...x.calls.map((c) => c.title).filter(Boolean),
          ]),
        ].sort(),
        options = JSON.stringify(kinds);
      if (pick.dataset.has !== options && document.activeElement !== pick) {
        pick.dataset.has = options;
        fill(
          pick,
          el('option', { value: '' }, 'Any call'),
          el('option', { value: 'changes' }, 'Only changes'),
          kinds.map((k) => el('option', { value: k }, k)),
        );
      }
      if (document.activeElement !== pick) pick.value = mine().calls || '';
      const name = (conn) => x.connections.find((c) => c.conn === conn)?.name || 'AI',
        asks = x.connections.filter((c) => c.waiting);
      const all = [
        ...asks.map((c) => ['ask', 'Waits for your yes', c.name, '']),
        ...x.calls
          .filter((c) => !(c.state === 'running' && asks.some((a) => a.conn === c.conn)))
          .map((c) => [
            over(c) || c.state === 'refused' ? '' : 'on',
            titleOf(c),
            name(c.conn),
            ENDS[c.state] || (c.state === 'running' ? 'now' : ago(c.at, now())),
          ]),
      ];
      // Drawn again only when it says something else, so that a reader's place in it stays.
      const is = JSON.stringify(all);
      if (is !== was) {
        was = is;
        fill(
          calls,
          all.length
            ? all.map(([cls, what, who, when]) =>
                el(
                  'li',
                  { class: cls, title: `${what}, ${who}` },
                  el('i', { 'aria-hidden': 'true' }),
                  el('span', {}, what, ' ', el('em', {}, who)),
                  el('small', {}, when),
                ),
              )
            : el('li', { class: 'none' }, el('span', {}, el('em', {}, 'No calls yet. They show here as they happen.'))),
        );
      }
      const n = x.connections.reduce((sum, c) => sum + c.hour, 0);
      figure.textContent = n.toLocaleString();
      unit.textContent = `${n === 1 ? 'call' : 'calls'} ${x.from ? `since ${clock(x.from)}` : 'in the last hour'}`;
      const paused = x.connections.filter((c) => c.paused),
        full = x.connections.filter((c) => !c.paused && c.next > now());
      said.textContent = x.lost
        ? 'Not live just now'
        : paused.length
          ? `${paused.length > 1 ? `${paused.length} AIs` : paused[0].name} paused`
          : full.length
            ? `${full.length > 1 ? `${full.length} AIs` : full[0].name} at the limit`
            : out && !mine().on
              ? 'Sets off nothing'
              : '';
    };
    views.add(view);
    if (last) view.refresh(shown());
    return view.root;
  }

  listen();
  return {
    toggle,
    halt,
    view,
    textOf,
    level,
    refresh: () => {
      listen();
      if (last) draw();
    },
    again: () => {
      if (last) draw();
    },
    /** Another card is being changed, or one is done. */
    marked: () => {
      if (panel().hidden) return;
      atWork.refresh();
      lately.refresh();
    },
    close: who.close,
    runs: doing.runs,
    face: who.face,
    ...who.cardsJobs, // placeOf and jobOf
    nameOf: (conn) => last?.connections.find((c) => c.conn === conn)?.name || '',
  };
}
