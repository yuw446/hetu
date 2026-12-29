import { makeWordsIn } from './apply-go.js';
import { renew } from './renew.js';
import { when } from '../shared/day.js';
import { api, OPEN } from '../shared/api.js';
import { backAs, blanksFor, titled } from './blanks.js';
import { FROZEN } from '../cards/frozen-rules.js';
import { WAITS } from '../cords/patch.js';
import { gaveBy } from '../cords/switch-rules.js';
import { lackOf } from '../boards/due.js';
import { makeLoopView } from './loop.js';
import { makePaint } from '../cards/paint.js';
import { wordsBack, wordsTurned } from '../boards/written.js';
import { makeSend } from '../cards/send.js';
import { jobView } from './job.js';
import { sourceView } from '../cards/source.js';
import { apiView } from '../cards/api-call.js';
import { aboutToChange } from '../boards/changed.js';
import { wordsFirst } from '../boards/rest.js';
import { asRun, followed, aiKind, paidByUse } from './board-ai.js';
import { calledIn } from '../cards/dress.js';
import { makeAnswers } from './ai-answer.js';
import { makeAiBlocks } from './ai-blocks.js';
import { makeAskSaves } from './ask-saves.js';
import { makeMinds } from './ai-mind.js';
import { get } from '../shared/parts.js';
import { makeStarters } from './ai-starters.js';
import { tellWaiting } from './waiting.js';
import { makeSemantic } from './ai-semantic.js';
import { makeSetup } from './fields.js';
import { makeWays } from './ai-ways.js';
import { makeChains } from './ai-chain.js';
import { makeDoing } from './ai-doing.js';
import { makeStages } from './stage-keeper.js';
import { takesAnew } from './left-out.js';
import { isFault } from './why.js';
// Semantic cards (app 'ai'), and the cards that set them off. A Semantic card holds what Fran asks for; the AI it's set to works on
// the text plugged into it and gives out its answer, which sets off the next Semantic card in line. A Button starts a chain by hand; a
// Timer, or an Event trigger with an app plugged into it (something new in Invento, say), starts one by itself. The chain itself runs on the
// server (src/agents/ai.js), so it goes on when this page is closed: this only shows how far it is. On the open board it runs in this page (local-ai.js).

const call = async (path, method = 'GET', body) => {
  try {
    const r = await api(`/desk/api/ai${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const LOOK = 1568,
  PIECE = 48 * 1024; // a picture's longest side, and how much of it goes in one piece

/** As makeAi, once the Button card's open code is here (basics/). */
export const bringAi = async (h, desk) => makeAi(h, { ...desk, button: await get('basics/card-button.js') });
/**
 * h: the desk's helpers { el, fill }. boardId(): the open board. pane(id): that pane, if it's on it. set(id, change):
 * change a pane and save the board. eventOf(id): what an Event trigger waits for, { app, type }, or null. flush(): save what's unsaved now. ready(): the same before a run, and '' or why it can't start yet. changed(now): an answer is new, so text moves on, shortly or now.
 * saved(): whether the board has been saved to the server.
 * freeze(id, outlet): a trigger went off: freeze a new picture on the Capture cards it goes to. Answers whether there are any.
 * pictured(id): the Semantic cards a run from this card can reach that look at a picture. still(id): that card's picture now, a canvas or a promise of one, or null. pictureFrom(id): the card it comes from.
 * reaches(id, outlet): whether a card sets off any others itself.
 * fired(id): a card's trigger went off, here or on the server; answers whether that was all there was to set off.
 * boards(): the boards a chain card can run, [{ id, name }]. open(id): go to a board.
 * counted(state): what the cards used, as the server just said (usage.js).
 * usualOf(id): who runs the AI on that card's board (board-ai.js), or null. forBoard(pane): open the choice of that; null where there's none.
 * keep({ title, body }): make a note of an answer, or null for someone without notes. known(): the server said who can answer (ready). routers: whether Settings takes other AIs' addresses. asked(boards): how many chains wait for a yes, by board.
 * change: the change to a custom card's code that waits for the owner (job.js).
 */
export function makeAi(
  h,
  {
    boardId,
    pane,
    eventOf,
    starters,
    panes,
    boards,
    open,
    set,
    flush,
    ready,
    changed,
    fired,
    freeze,
    pictured,
    still,
    joined,
    arrange,
    boxesOf,
    styleOf,
    pickStyle,
    styleWords,
    reaches,
    saved,
    keep,
    addKey,
    asked,
    counted,
    plugged,
    toolsOf,
    openTool,
    ran = () => {},
    fell = () => {},
    known = () => {},
    routers = () => true,
    placeOf = () => '',
    jobOf = () => undefined,
    usualOf = () => null,
    forBoard = null,
    wrote = () => {},
    shown = () => {},
    change = { on: () => null },
    button = null,
    takeOut = null,
  },
) {
  const { el, fill, iconButton, setIcon } = h;
  const cards = new Map(); // pane id → what the server last said of it
  const views = new Set();
  const went = new Map(); // a timer's pane id → when the server last said it went off
  let timer = 0,
    turn = 0,
    line = {},
    behind = {},
    heldBy = {}; // line: runs waiting their turn, by the card that set them off. behind: how many go before, by the card they'll run. heldBy: the card whose yes they wait for
  const { save: saveAsk, newest } = makeAskSaves({
    put: (id, ask) => call(`/cards/${id}`, 'PUT', { ask }),
    cards,
    asked: () => turn,
  });
  let painters = null; // who can make a picture, the same: [{ id, name, company, service, ready, models: [{ id, name, about, on }] }]
  let minds = null; // who can answer a card, as the server last said: [{ id, name, company, service, ready, model, models }]
  let begun = null; // the run they started last: { board, was: how each card had ended before it }, until ran() has told how it went
  const how = (c) => `${c.answeredAt || ''} ${c.problem || ''}`;
  const lists = new Map(); // an AI's id → the models it offers, once asked

  /** What a card gives out: its last answer, or undefined before the server has said. */
  const textOf = (id, outlet = 'text') => {
    const c = cards.get(id);
    if (!c) return undefined;
    if (c.loop?.going && outlet === 'prompt') return c.loop.going.prompt;
    if (pane(id)?.app === 'paint' && outlet !== 'failed') return ''; // a picture isn't text
    if (pane(id)?.app === 'route') return gaveBy(pane(id), c, outlet);
    if (pane(id)?.app === 'loop' && outlet !== 'failed') return c.way === outlet ? c.answer : '';
    if (pane(id)?.app === 'source' && outlet === 'news') return c.news || '';
    if (pane(id)?.app === 'api' && outlet !== 'failed') return c.api?.hands?.[outlet] ?? '';
    return outlet === 'failed'
      ? c.problem && c.problem !== 'Stopped.'
        ? `**${calledIn(pane(id)) || 'A card'}** didn’t finish: ${c.problem}`
        : ''
      : blocks.outOf(c.answer, outlet, pane(id));
  };

  /** How sure a Switch's decision model was, 0 to 1, or null. */
  const sureOf = (id) => (pane(id)?.by === 'model' ? (cards.get(id)?.sure ?? null) : null);

  /** The picture a Picture card shows, '' without one, undefined before the server has said. */
  const pictureOf = (id) => (cards.has(id) ? cards.get(id).answer || '' : undefined);

  // ---------- answers as they're written ----------
  let wire = null; // the open connection, { board, es }, only there while a card is at work
  const heard = new Map(); // card → { run, text }: what its AI has written so far
  function hush() {
    wire?.es.close();
    wire = null;
    heard.clear();
  }
  function listen(board) {
    if (OPEN) return; // it's all in this page, so asking often costs nothing
    if (wire?.board === board && wire.es.readyState !== 2) return;
    hush();
    const es = new EventSource(`/desk/api/ai/watch?board=${encodeURIComponent(board)}`);
    wire = { board, es };
    es.onmessage = (e) => {
      if (wire?.es !== es) return;
      if (board !== boardId()) return hush();
      const x = JSON.parse(e.data);
      if (x.look) {
        if (document.hidden && !pictured(null).length) hush();
        else refresh();
        return;
      }
      const had = heard.get(x.card);
      heard.set(x.card, { run: x.run, text: (had?.run === x.run ? had.text.slice(0, x.at) : '') + x.text });
      const c = cards.get(x.card);
      if (c && catchUp(c)) for (const v of views) if (v.id === x.card) v.refresh();
    };
  }
  // Out of sight nothing was asked, so what happened meanwhile is looked up on coming back.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && turn && views.size) refresh();
  });
  /** Bring a card's half-written answer up to what was heard, which may be ahead of what the server said when asked. */
  function catchUp(c) {
    const h = c.state === 'running' ? heard.get(c.card) : null;
    if (h?.run !== c.run || !h || h.text.length <= (c.partial || '').length) return false;
    c.partial = h.text;
    return true;
  }

  /** Ask the server how the board's cards are, and again soon while any is at work. It's done once the newest look is in, also when that overtook this one, and answers whether it got through. */
  let latest = null;
  const refresh = () => (latest = look());
  async function look() {
    clearTimeout(timer);
    if (!saved()) {
      show();
      timer = setTimeout(refresh, 3000);
      return;
    } // a new board: the server doesn't know it yet
    const id = boardId(),
      mine = ++turn,
      answered = asking(),
      r = await call(`?board=${encodeURIComponent(id)}`);
    if (mine !== turn || id !== boardId()) return mine !== turn && latest;
    if (r.ok) {
      minds = r.minds || null;
      painters = r.painters || painters;
      known();
      let news = false;
      const fallen = []; // cards whose run has just failed
      const off = []; // timers that went off, and arrivals that came, since the last look
      for (const c of r.cards) {
        newest(c, mine);
        const had = cards.get(c.card);
        if (had?.answer !== c.answer || had?.way !== c.way || had?.problem !== c.problem) news = true;
        if (had && had.ask !== c.ask) aboutToChange([c.card]);
        if (had && had.answeredAt !== c.answeredAt && ['arrival', 'hook', 'usage'].includes(pane(c.card)?.app))
          off.push(c.card);
        if (c.problem === FROZEN && !pane(c.card)?.frozen) c.problem = '';
        if (c.problem === WAITS && !pane(c.card)?.wait) c.problem = ''; // it was tried before Start, and that's pressed now
        if (
          had &&
          c.state === 'idle' &&
          isFault(c.problem) &&
          c.problem !== FROZEN &&
          (had.problem !== c.problem || had.state !== 'idle')
        )
          fallen.push({ id: c.card, problem: c.problem });
        catchUp(c);
        cards.set(c.card, c);
      }
      for (const [timer, [at, what]] of Object.entries(r.went || {})) {
        const last = went.get(timer);
        if (last && last.at !== at && last.what === what) off.push(timer);
        went.set(timer, { at, what });
      }
      for (const timer of went.keys()) if (!pane(timer)?.on) went.delete(timer); // turned on again, it starts anew
      line = r.queued || {};
      behind = r.behind || {};
      heldBy = r.held || {};
      tellWaiting(line, heldBy);
      asked(r.asking || {});
      counted(r);
      if (news) changed();
      if (fallen.length) fell(fallen);
      for (const x of off) wentOff(x);
      for (const c of r.cards) if (c.wants) answerWant(c.card, c.wants);
    }
    if (r.ok) answered();
    dispatchEvent(new Event('hetu:cards')); // for what waits for a yes (custom/access-links.js)
    show();
    // A Job card's own state is idle all along: its run is on the owner's computer.
    const atWork = (c) => c.state !== 'idle' || c.job?.on || c.job?.waits;
    const busy = r.ok && (r.cards.some(atWork) || Object.keys(r.queued || {}).length > 0);
    if (begun && begun.board !== id) begun = null;
    if (begun && r.ok && !busy && !r.asking?.[id]) {
      const ended = r.cards.filter((c) => how(c) !== begun.was.get(c.card)),
        stopped = ended.some((c) => c.problem === 'Stopped.');
      begun = null;
      if (ended.length && !stopped) ran(ended.some((c) => c.problem) ? 'problem' : 'done');
    }
    if (busy && !document.hidden) listen(id);
    else if (r.ok) hush();
    // While it's told what happens, asking is only for when that fails. A timer or something new can start a chain at any time.
    if (busy || starters() || Object.keys(r.asking || {}).length)
      timer = setTimeout(
        () => (document.hidden && !pictured(null).length ? null : refresh()),
        busy ? (OPEN ? 200 : wire?.es.readyState === 1 ? 5000 : 1200) : pictured(null).length ? 5000 : 20_000,
      );
    return r.ok;
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && views.size) refresh();
  });
  // A computer came, went or offers something else (ais.js).
  addEventListener('hetu:computers', () => {
    if (views.size) refresh();
  });
  function show() {
    for (const v of views) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        views.delete(v);
        v.gone?.();
      }
    }
    renew([...views]);
    shown();
  }
  const { sending, asking, stage } = makeStages({
    cardOf: (id) => cards.get(id),
    pane,
    inLine: placeOf,
    mine: (p) => runs(p).who === 'client',
    jobOf,
    shown,
    refresh,
  });
  const { doing, states } = makeDoing({ cards, pane, placeOf, lackOf, turns: () => ({ behind, heldBy }) });
  /** How far a run of a card gets, step by step. */
  const check = (id, board) => call(`/check?board=${encodeURIComponent(board)}&card=${encodeURIComponent(id)}`);
  const add = (v) => {
    views.add(v);
    v.refresh();
    return v.root;
  };

  /** A timer went off on the server, or something came. The cards run there, and wait for the pictures that are frozen here. */
  async function wentOff(id) {
    const frozen = freeze(id);
    freezing.add(frozen);
    fired(id);
    try {
      await frozen;
    } finally {
      freezing.delete(frozen);
    }
  }
  const freezing = new Set(),
    wanted = new Set();
  /** A card is waiting on the server for a picture. With none to give it, another page may have one. */
  async function answerWant(id, from) {
    const which = `${id} ${from}`;
    if (wanted.has(which)) return;
    wanted.add(which);
    try {
      await Promise.allSettled([...freezing]);
      const picture = await send(still(from));
      if (picture) await call('/give', 'POST', { board: boardId(), card: id, from, picture });
    } finally {
      wanted.delete(which);
    }
  }
  /** Send a picture to the server, made small enough for an AI to see it whole. Answers its id there, or '' without one. */
  async function send(given) {
    const canvas = await given;
    if (!canvas?.width) return '';
    const k = Math.min(1, LOOK / Math.max(canvas.width, canvas.height)),
      small = el('canvas', {
        width: Math.max(1, Math.round(canvas.width * k)),
        height: Math.max(1, Math.round(canvas.height * k)),
      });
    small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
    const blob = await new Promise((r) => small.toBlob(r, 'image/jpeg', 0.82));
    if (!blob) return '';
    const id = [...crypto.getRandomValues(new Uint8Array(12))].map((n) => n.toString(16).padStart(2, '0')).join(''),
      of = Math.ceil(blob.size / PIECE);
    // A few at a time, and again after a moment when the server is asked too much at once.
    const left = Array.from({ length: of }, (_, i) => i);
    const piece = async (i) => {
      for (let n = 0; n < 4; n++) {
        if (n) await new Promise((r) => setTimeout(r, 700 * n));
        const r = await api(`/desk/api/ai/pictures/${id}?piece=${i}&of=${of}`, {
          method: 'PUT',
          body: blob.slice(i * PIECE, (i + 1) * PIECE),
        }).catch(() => null);
        if (r?.ok) return true;
        if (r && r.status !== 429 && r.status < 500) return false;
      }
      return false;
    };
    const ok = await Promise.all(
      [0, 1, 2].map(async () => {
        while (left.length) if (!(await piece(left.shift()))) return false;
        return true;
      }),
    );
    return ok.every(Boolean) ? id : '';
  }

  /** Save the board and the prompts: a run goes by them as they're saved, so with one that isn't it would be an older one, and could ask a paid AI that was just switched away from. '' or why not. */
  async function prepared() {
    return (await ready()) || wordsFirst([...views].filter((v) => v.save && pane(v.id)));
  }
  /** The answer to a card that asks. A yes lets a chain go on, so that goes by the saved board too. */
  async function decided(body) {
    const no = body.yes ? await prepared() : '';
    return no ? { ok: false, error: no.replace('Not started', 'Not sent on') } : call('/decide', 'POST', body);
  }

  /** Set off a chain from a card. text: what a Look-for card saw. again: a past run to do over. outlet: which trigger of a custom card went off. The board is saved first: the server runs the board as it's saved. */
  async function start(from, text, again, outlet, loop = {}) {
    // What was seen or heard goes along the cords before the trigger does, and is kept even when it sets off no Semantic card.
    const made = !!text && ['listen', 'spot'].includes(pane(from)?.app);
    if (made) {
      cards.set(from, { problem: '', state: 'idle', ...cards.get(from), answer: text });
      changed(true);
    }
    const froze = !again && (await freeze(from, outlet)),
      only = !outlet && !again && fired(from);
    if (!made && (only || (froze && !reaches(from, outlet)))) return '';
    const no = await prepared();
    if (no) {
      if (!made) ran('problem');
      return no;
    }
    // Cards that look at the same picture share it.
    const sent = new Map(),
      pictures = {};
    for (const { card, from: at } of pictured(from)) {
      if (!sent.has(at)) sent.set(at, send(still(at)));
      pictures[`${card} ${at}`] = await sent.get(at);
    }
    const was = new Map([...cards].map(([id, c]) => [id, how(c)]));
    const r = await call('/run', 'POST', { board: boardId(), from, text, again, outlet, pictures, ...loop });
    // Left out, because a run that's still going has yet to do this card. When the card itself doesn't show that, say it.
    if (r.ok && r.skipped) {
      await refresh();
      return cards.get(from)?.state === 'idle' ? 'Not started: a run that’s still going comes back to this card.' : '';
    }
    // What a camera or a voice sets off goes on by itself, so it makes no sound.
    if (!made) {
      if (r.ok) begun = { board: boardId(), was };
      ran(r.ok ? 'start' : 'problem');
    }
    refresh();
    return r.ok ? '' : r.error || 'That didn’t start. Try again.';
  }

  const { answerEl, partly, grow } = makeAnswers({ el, fill, iconButton }),
    blocks = makeAiBlocks({ el, cards, pane, desk: takeOut });

  let prompts = new Map(); // what is plugged into each Semantic card's prompt inlet: pane id → [{ title, text }]
  /** That it didn't stop when asked no longer matters once it has ended by itself. */
  const ended = (view, c) => {
    if (view.unstopped && c?.state === 'idle') {
      if (view.trouble === view.unstopped) view.trouble = '';
      view.unstopped = '';
    }
  };
  /** A card as it runs, with its board's AI on it when it follows that; and what of the board it follows, or could. */
  const runs = (p) => p && asRun(p, usualOf(p.id)),
    follows = (p) => p && followed(p, usualOf(p.id)),
    usual = (p) => (p && usualOf(p.id)?.[aiKind(p)]) || null;
  /** What a board's choice is called: the model, or whose it is. */
  function called(kind, d) {
    const m = (kind === 'pictures' ? painters : minds)?.find((y) => y.id === d.who),
      its = (kind === 'pictures' ? m?.models : m?.named)?.find((y) => y.id === d.model);
    return (
      its?.name ||
      (d.who === 'client'
        ? 'a model that’s gone'
        : [m?.name || (d.who === 'claude' ? 'Claude' : 'one that’s gone'), kind === 'words' ? d.model : '']
            .filter(Boolean)
            .join(' · '))
    );
  }
  const mindOf = (p) => minds?.find((m) => m.id === (runs(p)?.who || 'claude')) || null;
  /** What answers for this card, by name, when that's Claude Code on their plan, on their own computer, else ''. */
  const onPlan = (id) => {
    const x = runs(pane(id));
    return (x?.who === 'client' && mindOf(pane(id))?.named?.find((y) => y.id === x.model && y.plan)?.name) || '';
  };
  const { mindRow } = makeMinds({
    call,
    pane,
    set,
    flush,
    addKey,
    routers,
    forBoard,
    el,
    fill,
    lists,
    show,
    refresh,
    runs,
    follows,
    usual,
    mindOf,
    get minds() {
      return minds;
    },
  });

  const { busyRow, buttonView, starterView } = makeStarters({
    when,
    h,
    pane,
    eventOf,
    set,
    flush,
    el,
    fill,
    iconButton,
    cards,
    refresh,
    add,
    start,
    answerEl,
    tell,
    power: (...a) => power(...a),
    button,
    get line() {
      return line;
    },
    get held() {
      return heldBy;
    },
  });
  const { setup, setupItem } = makeSetup(h, { pane, set, views });
  const { semanticView } = makeSemantic({
    call,
    setup,
    saveAsk,
    when,
    titled,
    h,
    boardId,
    pane,
    set,
    flush,
    reaches,
    keep,
    addKey,
    joined,
    plugged,
    toolsOf,
    openTool,
    placeOf,
    wrote,
    el,
    fill,
    iconButton,
    setIcon,
    cards,
    refresh,
    add,
    start,
    answerEl,
    partly,
    grow,
    ended,
    mindOf,
    mindRow,
    onPlan,
    tell,
    blocks,
    stage,
    sending,
    get minds() {
      return minds;
    },
    get prompts() {
      return prompts;
    },
    get given() {
      return given;
    },
  });

  const { askView, routeView } = makeWays({
    when,
    boardId,
    pane,
    set,
    flush,
    el,
    fill,
    iconButton,
    setIcon,
    cards,
    refresh,
    add,
    decided,
    answerEl,
    mindRow,
    tell,
    get minds() {
      return minds;
    },
  });

  const { hookView, chainView, endView } = makeChains({
    call,
    when,
    h,
    boardId,
    pane,
    boards,
    open,
    set,
    flush,
    el,
    fill,
    iconButton,
    setIcon,
    cards,
    refresh,
    add,
    start,
    answerEl,
    ended,
    busyRow,
    tell,
    power: (...a) => power(...a),
  });

  const put = new WeakMap(); // a card's root → the problem that was put away there
  /** Say how a card is doing: short, at the right of its bar, or on a line of its own above it when something's wrong. about: more, on hover. */
  function tell(root, text, bad = false, about = text) {
    // A stop by hand is what was asked for, not a problem: no red notice to close on every card of a stopped chain.
    if (text === 'Stopped.') bad = false;
    const said = root.querySelector('.card-said'),
      bar = root.querySelector('.card-bar');
    // A problem they put away stays away until something else is said here, as when the card runs again.
    if (put.get(root) !== text) put.delete(root);
    else if (bad) text = about = '';
    if (said.textContent !== text || bad !== said.classList.contains('bad')) {
      if (bad && text)
        fill(
          said,
          el('span', {}, text),
          iconButton('close', 'Put this away', () => {
            put.set(root, text);
            tell(root, text, true);
          }),
        );
      else said.textContent = text;
    }
    said.title = bad ? '' : about;
    said.classList.toggle('bad', bad);
    if (bad !== (said.parentNode !== bar)) {
      if (bad) bar.before(said);
      else bar.insertBefore(said, bar.querySelector('.card-count'));
    }
  }
  const power = (button, on) => {
    button.classList.add('card-power');
    setIcon(button, 'power', on ? 'Turn off' : 'Turn on');
    button.classList.toggle('held', !!on);
  };

  const loopView = makeLoopView(h, {
    state: (id) => cards.get(id),
    pane,
    set,
    flush,
    refresh,
    answerEl,
    when,
    tell,
    add,
    start: (id, how) => start(id, undefined, undefined, undefined, how),
    stop: async (id) => {
      await call('/stop', 'POST', { board: boardId(), card: id });
      await refresh();
    },
    decide: async (id, chain, yes, approve) => {
      const r = await decided({ board: boardId(), card: id, chain, yes, approve });
      return r.ok ? '' : r.error || 'That didn’t go through. Try again.';
    },
    history: (id) => call(`/cards/${id}/history`),
  });

  const paint = makePaint(h, {
      wrote,
      setup,
      plugged,
      joined,
      arrange,
      boxesOf,
      styleOf,
      pickStyle,
      styleWords,
      call,
      saveAsk,
      cards,
      pane,
      set,
      flush,
      addKey,
      boardId,
      start,
      refresh,
      show,
      add,
      tell,
      when,
      titled,
      answerEl,
      ended,
      placeOf,
      sending,
      painters: () => painters,
      runs,
      follows,
      usual,
      called,
      forBoard,
    }),
    lent = {
      ...{ call, decided, cards, pane, boardId, start, refresh, add, tell, when, ended },
      ...{ set, flush, answerEl, plugged, addKey },
    },
    sendCard = makeSend(h, lent);
  const view = (p) =>
    p.app === 'loop'
      ? loopView(p)
      : p.app === 'ai'
        ? semanticView(p)
        : p.app === 'paint'
          ? paint.view(p)
          : ['send', 'job'].includes(p.app)
            ? p.app === 'job'
              ? jobView(h, { ...lent, panes, change }, p)
              : sendCard.view(p)
            : p.app === 'api'
              ? apiView(h, lent, p)
              : p.app === 'source'
                ? sourceView(h, lent, p)
                : p.app === 'ask'
                  ? askView(p)
                  : p.app === 'route'
                    ? routeView(p)
                    : p.app === 'chain'
                      ? chainView(p)
                      : p.app === 'hook'
                        ? hookView(p)
                        : ['enter', 'leave'].includes(p.app)
                          ? endView(p)
                          : p.app === 'button'
                            ? buttonView(p)
                            : starterView(p);
  /** Give a new Semantic card its prompt (from the quick search). It isn't run: that's for them to press. */
  const given = new Map();
  function write(id, text) {
    const v = [...views].find((x) => x.id === id && x.write);
    if (v) v.write(text);
    else given.set(id, text);
  }
  /** Put a prompt back as it was before they wrote in it (undo). step: what wrote() was told. by(change): do that without it being a step. */
  async function rewrite(id, step, by) {
    const v = [...views].find((x) => x.id === id && x.put);
    if (v?.saving && !(await v.save())) return { error: v.trouble };
    await v?.sent;
    await refresh();
    const was = wordsBack(step.words, { ask: cards.get(id)?.ask ?? '' });
    if (!was) return { changed: true };
    const r = await saveAsk(id, was.ask, { keep: false });
    if (!r.ok) return { error: r.error };
    v?.put(was.ask);
    const had = pane(id)?.blanks || [],
      next = blanksFor(was.ask, step.blanks || had);
    // The placeholders get the inlets they had, so that their cords fit again.
    by(() => set(id, backAs(pane(id), titled(was.ask), next)));
    v?.refresh();
    changed();
    return { now: { ...step, words: wordsTurned(step.words), blanks: had } };
  }
  function setPrompts(all) {
    prompts = all;
    renew([...views].filter((v) => v.save));
  }
  /** Start was pressed on the board: what a card said about it isn't so any more. */
  function started() {
    for (const v of views) {
      if (v.trouble === WAITS) {
        v.trouble = '';
        v.refresh();
      }
      for (const n of v.root.querySelectorAll('.card-said')) if (n.textContent === WAITS) tell(v.root, '');
    }
  }
  /** Their yes to more AI runs, once the day's are used up (usage.js). The server wants a fresh check for it. */
  const allowRuns = async () => {
    const r = await call('/more', 'POST', {});
    refresh();
    return r;
  };
  /** Stop every chain on the board, or those that go through these cards. */
  const stopAll = async (only = null) => {
    const r = await call('/stop', 'POST', { board: boardId(), all: true, ...(only ? { cards: only } : {}) });
    await refresh();
    return r;
  };
  return {
    view,
    stopAll,
    doing,
    stage,
    /** The computer a card's job is at, by name, or ''. */
    onOf: (id) => jobOf(id)?.on || '',
    states,
    check,
    refresh,
    /** A board was saved, as was before and as now: ask again if its AIs may get something else of what's plugged in. */
    savedAs: (was, now) => takesAnew(was, now) && refresh(),
    allowRuns,
    setupItem,
    started,
    write,
    wordsIn: makeWordsIn({ views, cards, refresh }),
    rewrite,
    prompts: setPrompts,
    /** Whether a card's runs are paid by use, as it stands on its board. */
    paid: (p) => paidByUse(p, usualOf(p.id)),
    /** The AIs that would run these cards, by name, each once. */
    whose: (panes) => [
      ...new Set(
        panes.filter(aiKind).map((p) => {
          const x = runs(p),
            kind = aiKind(p);
          return called(kind, { who: x.who || (kind === 'pictures' ? 'gemini' : 'claude'), model: x.model });
        }),
      ),
    ],
    onPlan,
    state: (id) => cards.get(id),
    /** One of their yeses to use a card began or ended: what a card's AI gets may be another now. */
    allowed: () => refresh(),
    textOf,
    blocks,
    pictureOf,
    sureOf,
    start,
    show,
    busyRow,
    power,
    tell,
    /** Which AI a new Semantic card on the board of the card `id` needs so that it can look at a style's pictures: {} when the board's own can, else that of an AI that's
     *  ready and isn't a model on their computer, which gets a style's words only. Claude Code there, on their plan, looks at them too. */
    eyes: (id) => {
      const usually = mindOf({ app: 'ai', id });
      if (
        usually &&
        (usually.id !== 'client' || usually.named.find((y) => y.id === runs({ app: 'ai', id })?.model)?.plan)
      )
        return {};
      const m = ['claude', 'gemini', 'openai'].map((id) => minds?.find((x) => x.id === id)).find((x) => x?.ready);
      return !m || m.id === 'claude' ? { model: (m || minds?.find((x) => x.id === 'claude'))?.model } : { who: m.id };
    },
    /** Whether this person's Claude key is there, or null before the server has said. */
    ready: () => (minds ? !!minds.find((m) => m.id === 'claude')?.ready : null),
  };
}
