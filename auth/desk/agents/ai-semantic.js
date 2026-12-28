import { OPEN } from '../shared/api.js';
import { blanksIn, blanksFor } from './blanks.js';
import { promptBox } from './prompt.js';
import { makeChat } from './chat.js';
import { makeFlow } from './flow.js';
import { icon } from '../shared/icons.js';
import { lackOf } from '../boards/due.js';
import { short } from './usage.js';
import { address } from '../cards/paint.js';
import { passedThumbs, pluggedIn } from '../cards/passed-view.js';
import { watch } from '../boards/written.js';
import { calledIn } from '../cards/dress.js';
import { sayOnce } from '../shared/same.js';
import { needs, sends } from './card-says.js';
import { startIn } from '../shared/typing.js';
import { searchSwitch } from './ai-search.js';
// The Semantic card: its prompt, its answer, and its buttons.
const WHY = {
  you: 'started by you',
  said: 'you wrote to it',
  timer: 'started by a timer',
  arrival: 'started by an event',
  spot: 'started by something seen',
  heard: 'started by something said',
  hook: 'started from outside',
  card: 'started by a custom card',
  chain: 'started by the card before it',
  ais: 'started by what an AI did',
  round: 'started by a loop',
  usage: 'started by a Usage card',
  away: 'run on your computer without internet',
};

export function makeSemantic(ai) {
  const {
    call,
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
    plugged,
    joined,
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
  } = ai;
  function semanticView(p) {
    const ask = el('textarea', {
      class: 'ai-ask',
      rows: '3',
      maxlength: '4000',
      'aria-label': 'What it should do',
      placeholder: 'What should it do? It works on the text you plug in.',
    });
    // The prompt is a page of its own, behind a tab along the left edge: beside the answer on a wide card, in its place on a narrow one.
    const tab = el(
      'button',
      { type: 'button', class: 'card-tab', onclick: () => turn(page.hidden) },
      el('span', {}, 'Prompt'),
    );
    const turn = (open) => {
      view.open = open;
      set(p.id, { folded: open ? undefined : true });
      view.refresh();
      if (open) startIn(ask);
    };
    const wide = () => view.wide ?? view.root.clientWidth; // known already when all cards are brought up to date (show in ai.js)
    const narrow = () => (wide() || pane(p.id)?.w || 0) < 460; // as in card.css
    const go = iconButton('play', 'Run', undefined, { class: 'icon card-go' }),
      said = el('span', { class: 'card-said', role: 'status' });
    const past = iconButton('history', 'Content version history', () => (view.past ? closePast() : openPast()));
    const note = iconButton('note', 'Keep as a note', () => {
      const c = cards.get(p.id);
      if (c?.answer) keep({ title: calledIn(pane(p.id)) || 'From a Semantic card', body: c.answer });
    });
    const pin = iconButton('pin', 'Pin', () => {
      set(p.id, { pinned: pane(p.id)?.pinned ? undefined : true });
      view.refresh();
      flush();
    });
    const lacks = el('span'),
      giveKey = el('button', { type: 'button', onclick: () => addKey(mindOf(pane(p.id))?.service, p.id) }, 'Add a key'),
      need = el('p', { class: 'ai-need', hidden: true }, lacks, giveKey),
      barred = el('p', { class: 'ai-need', hidden: true }),
      mind = mindRow(p);
    // What its AI can't take of what's plugged in (src/agents/ai-takes.js): said above the pages, so also while the prompt is closed.
    const left = el('span'),
      other = el(
        'button',
        {
          type: 'button',
          onclick: () => {
            turn(true);
            if (mind.more.hidden) mind.open.click();
            mind.more.querySelector('select').focus({ preventScroll: true });
          },
        },
        'Choose another AI',
      ),
      leaves = el('p', { class: 'ai-need', role: 'status', hidden: true }, left, ' ', other);
    const by = el('p', { class: 'ai-looks', hidden: true }),
      empty = el('p', { class: 'ai-looks', hidden: true });
    // Each placeholder in the prompt is a block with an inlet of its own (blanks.js).
    const blankOf = (name) => pane(p.id)?.blanks?.find((b) => b.name === name),
      box = promptBox(h, ask, {
        look: (name) => {
          const b = blankOf(name);
          return !!b && plugged(p.id, b.port);
        },
      });
    const more = el(
      'button',
      {
        type: 'button',
        class: 'ai-mind ask-add',
        'data-set': '',
        title: 'Add a placeholder: a spot in the prompt with an inlet that fills it',
        onmousedown: (e) => e.preventDefault(),
        onclick: () => box.add(),
      },
      icon('plus'),
      'Placeholder',
    );
    // Evolve: runs change the last result, and a chat beside it says how (src/agents/evolve.js).
    const grows = iconButton('chat', 'Evolve', () => {
      set(p.id, { evolve: pane(p.id)?.evolve ? undefined : true });
      closePast();
      if (pane(p.id)?.evolve && view.open) turn(false);
      view.refresh();
      flush();
    });
    const pass = iconButton(
      'next',
      'Pass it on',
      async () => {
        view.trouble = await start(p.id, undefined, undefined, 'text');
        view.refresh();
      },
      { title: 'Pass this result on to the next cards, as it is' },
    );
    const talk = makeChat(h, { send: say, choose: (id) => putBack(Number(id.slice(1))) });
    const looks = el('p', { class: 'ai-looks', hidden: true });
    // The cards plugged into its tools inlet, each with a yes of its own, and how far it may go by itself.
    const kit = el('div', { class: 'ai-kit', hidden: true }),
      kitList = el('div', { class: 'card-pick' });
    const alone = el('input', {
      type: 'checkbox',
      onchange: () => {
        set(p.id, { alone: alone.checked || undefined });
        flush();
      },
    });
    const rounds = el(
      'select',
      {
        'aria-label': 'Steps a day',
        onchange: () => {
          set(p.id, { rounds: Number(rounds.value) === 30 ? undefined : Number(rounds.value) });
          flush();
        },
      },
      [5, 10, 30, 50, 100].map((n) => el('option', { value: String(n) }, String(n))),
    );
    kit.append(kitList);
    const limits = [
      el(
        'label',
        {
          title:
            'Each time it uses a card and reads what came back is a step. Each asks the AI once more, with all it has read so far, and counts as a run.',
        },
        el('span', {}, 'Steps a day'),
        rounds,
      ),
      el(
        'label',
        {
          title:
            'Timers, events and other cards may start it then. There’s nobody to ask then, so what needs your yes can’t be used, unless you let a board decide: that one can allow it.',
        },
        el('span', {}, 'Board closed'),
        el('span', { class: 'ai-alone' }, alone, 'may run'),
      ),
    ];
    mind.more.append(...limits);
    const seek = searchSwitch(ai, p, () => view.save());
    function showKit() {
      const tools = toolsOf(p.id),
        now = pane(p.id);
      kit.hidden = !tools.length || !mind.more.hidden; // a small card has room for one of the two
      for (const x of limits) x.hidden = !tools.length && !(x === limits[0] && seek.on());
      if (!tools.length) return;
      alone.checked = !!now?.alone;
      if (document.activeElement !== rounds) {
        const n = String(now?.rounds || 30);
        if (![...rounds.options].some((o) => o.value === n)) rounds.append(el('option', { value: n }, n));
        rounds.value = n;
      }
      const key = JSON.stringify(tools);
      if (view.kit === key) return;
      view.kit = key;
      fill(
        kitList,
        tools.map((t) =>
          el(
            'button',
            {
              type: 'button',
              class: t.on ? 'on' : '',
              'aria-haspopup': 'dialog',
              onclick: () => openTool(t.card, p.id),
            },
            icon('pointer'),
            el('span', {}, t.title),
            el(
              'small',
              {},
              t.barred
                ? 'can’t be used'
                : t.on
                  ? t.waits
                    ? 'asks each time'
                    : 'may use'
                  : t.changed
                    ? 'changed: allow again'
                    : 'allow…',
            ),
          ),
        ),
      );
    }
    mind.open.addEventListener('click', showKit);
    /** A tool they haven't said yes to: its card would run without it, so that's said. */
    const lacking = () => {
      const no = toolsOf(p.id).filter((t) => !t.on && !t.barred);
      return !no.length
        ? ''
        : no.length === 1
          ? `Can’t use “${no[0].title}” until you allow it`
          : `Can’t use ${no.length} of its tools until you allow them`;
    };
    const stepsOf = (c, x) => (x.ended ? x.steps : c?.steps || x.steps) || [];
    const out = el('div', { class: 'card-look text ai-out' }),
      page = el(
        'div',
        { class: 'card-page' },
        by,
        box.root,
        empty,
        looks,
        kit,
        seek.line,
        el('div', { class: 'ask-under' }, mind.open, more, seek.button),
        mind.more,
      ),
      work = el('div', { class: 'ai-work' }, out, talk.root),
      bar = el('div', { class: 'card-bar' }, go, pass, grows, past, pin, note, said);
    const view = {
      id: p.id,
      open: null,
      past: false,
      trouble: '',
      saving: 0,
      save,
      shown: null,
      root: el(
        'div',
        { class: 'card-root' },
        need,
        barred,
        leaves,
        el('div', { class: 'card-pages' }, tab, page, work),
        bar,
      ),
    };

    /** Give the placeholders their inlets. A name half typed waits; one that's gone keeps its inlet until they leave the box, so
     *  cutting it to paste it elsewhere doesn't unplug it. */
    function sockets(left) {
      if (view.fed || (!left && box.inside())) return;
      const was = pane(p.id)?.blanks || [],
        next = blanksFor(ask.value, was);
      if (!left && document.activeElement === ask && was.some((b) => !next.some((n) => n.port === b.port))) return;
      if (JSON.stringify(was) !== JSON.stringify(next)) set(p.id, { blanks: next.length ? next : undefined });
    }
    async function save() {
      clearTimeout(view.saving);
      view.saving = 0;
      if (view.fed) return true; // the typed prompt is kept as it is
      sockets(false);
      const text = ask.value,
        r = await (view.sent = saveAsk(p.id, text));
      if (!r.ok) view.trouble = `Not saved: ${r.error || 'try again'}`;
      return r.ok;
    }
    const typed = (soon = 700) => {
      view.trouble = '';
      clearTimeout(view.saving);
      view.saving = setTimeout(async () => {
        await save();
        view.refresh();
      }, soon);
      const title = titled(ask.value);
      if (title !== (pane(p.id)?.title || '')) set(p.id, { title: title || undefined });
    };
    const words = watch(ask, (was, now) =>
      wrote(p.id, 'ask', { ask: was }, { ask: now }, 'wrote in', {
        typing: true,
        about: { blanks: pane(p.id)?.blanks || [] },
      }),
    );
    ask.addEventListener('input', () => typed());
    view.put = (text) => {
      if (!view.fed) words.set(text);
    };
    /** Put in a prompt written elsewhere, ready to change or run. */
    let held = false; // the Enter that made the card may still be down: it adds no empty lines
    view.write = (text) => {
      held = true;
      words.set(text);
      typed(0);
      requestAnimationFrame(() => startIn(ask));
    };
    ask.addEventListener('blur', () => {
      sockets(true);
      view.refresh();
    });
    ask.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (!e.repeat) held = false;
      else if (held) return e.preventDefault();
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        go.click();
      }
    });
    go.addEventListener('click', async () => {
      const busy = cards.get(p.id)?.state;
      if (busy && busy !== 'idle') {
        const r = await call('/stop', 'POST', { board: boardId(), card: p.id });
        view.trouble = view.unstopped = r.ok ? '' : r.error || 'It didn’t stop. Try again.';
        await refresh();
        return view.refresh();
      }
      if (view.starting) return;
      if (narrow() && view.open && ask.value.trim()) turn(false); // on to the answer
      closePast();
      view.trouble = '';
      view.starting = true;
      ai.sending(p.id, true);
      view.refresh();
      sockets(true);
      const saved = await save();
      if (saved) view.trouble = await start(p.id);
      view.starting = false;
      ai.sending(p.id, false, !view.trouble);
      view.refresh();
    });
    async function say(text) {
      view.trouble = '';
      view.sending = text;
      ai.sending(p.id, true);
      view.refresh();
      const saved = await save();
      if (saved) view.trouble = await start(p.id, text);
      view.sending = '';
      ai.sending(p.id, false, !view.trouble);
      if (view.trouble) {
        const box = talk.root.querySelector('textarea');
        if (!box.value) {
          box.value = text;
          box.dispatchEvent(new Event('input'));
        }
      } // not lost
      view.refresh();
    }
    /** The chat: this card's runs, oldest first, with what was said about each. They're read again when one starts or ends. */
    async function readRuns(key) {
      view.read = key;
      const got = await call(`/cards/${p.id}/history`);
      if (view.read !== key) return;
      if (got.ok) view.runs = got.runs.toReversed();
      else view.read = '';
      view.refresh();
    }
    function showChat(c, state) {
      const key = [c?.run || '', state === 'running', c?.answeredAt, c?.problem].join(' '),
        runs = view.runs || [];
      if (view.read !== key) readRuns(key);
      const current = runs.findLast((x) => x.answer && x.answer === c?.answer)?.id;
      const items = runs.flatMap((x) =>
        [
          {
            id: `y${x.id}`,
            kind: 'you',
            at: x.at,
            text:
              x.why === 'said'
                ? x.ask
                : x.why === 'you'
                  ? 'Run'
                  : (WHY[x.why] || 'Run').replace(/^./, (a) => a.toUpperCase()),
            ...(x.why === 'said'
              ? {}
              : {
                  with: x.cameIn.map((i) => ({
                    name: i.title,
                    text: i.picture ? 'A picture. It isn’t kept.' : i.text,
                  })),
                }),
          },
          ...stepsOf(c, x).map((s) => ({ ...s, id: `${s.id} ${x.id}`, kind: 'step' })),
          !x.ended
            ? null
            : x.problem
              ? { id: `p${x.id}`, kind: 'problem', text: x.problem }
              : {
                  id: `a${x.id}`,
                  kind: 'answer',
                  text: x.said || (x.answer ? 'Written.' : 'Nothing changed.'),
                  note: `${when(x.ended)}${x.by ? ` · ${x.by}` : ''}${x.id === current ? ' · on the card now' : x.answer && x.steps?.length ? ' · what it did in other cards stays' : ''}`,
                  ...(x.answer && x.id !== current && state === 'idle'
                    ? { act: { icon: 'back', text: 'Go back to this' } }
                    : {}),
                },
        ].filter(Boolean),
      );
      const queue = [...(c?.saying || [])];
      if (view.sending && !queue.includes(view.sending)) queue.push(view.sending);
      queue.forEach((text, i) => items.push({ id: `q${i}`, kind: 'you', text }));
      talk.show({ items, busy: state !== 'idle', hint: c?.answer ? 'What should change?' : 'What should it make?' });
    }
    async function openPast() {
      if (narrow() && view.open) turn(false);
      view.past = true;
      view.refresh();
      fill(out, el('p', { class: 'card-empty', 'aria-busy': 'true' }, 'Loading…'));
      const r = await call(`/cards/${p.id}/history`);
      if (!view.past) return;
      fill(
        out,
        !r.ok
          ? el('p', { class: 'card-empty' }, r.error || 'The content version history can’t be read just now.')
          : !r.runs.length
            ? el('p', { class: 'card-empty' }, 'It hasn’t run yet.')
            : r.runs.map((x) =>
                el(
                  'details',
                  { class: 'ai-run' },
                  el(
                    'summary',
                    {},
                    when(x.at),
                    el(
                      'span',
                      {},
                      ` · ${WHY[x.why] || ''}${x.problem ? ` · ${x.problem}` : x.ended ? ` · ${Math.max(1, Math.round((x.ended - x.at) / 1000))} s` : ' · running'}${x.by ? ` · ${x.by}` : ''}${x.tokens ? ` · ${short(x.tokens)} tokens` : ''}`,
                    ),
                  ),
                  el('h4', {}, 'Asked'),
                  el('p', {}, x.ask),
                  x.cameIn
                    .map((c) => [
                      el('h4', {}, `Came in from ${c.title}${c.into ? ` for “${c.into}”` : ''}`),
                      c.refs
                        ? passedThumbs({ el, icon }, c.refs)
                        : c.kept
                          ? el('img', {
                              class: 'ai-saw',
                              src: address(c.kept),
                              alt: `The picture from ${c.title}`,
                              loading: 'lazy',
                              onerror: (e) => e.target.replaceWith(el('p', {}, 'This picture isn’t kept any more.')),
                            })
                          : c.picture
                            ? el('p', {}, 'A picture. It isn’t kept.')
                            : answerEl(c.text),
                    ])
                    .flat(),
                  x.steps?.length
                    ? [
                        el('h4', {}, 'What it used'),
                        x.steps.map((s) =>
                          el('details', { class: 'ai-step' }, el('summary', {}, s.text), el('pre', {}, s.detail)),
                        ),
                      ].flat()
                    : null,
                  x.answer ? [el('h4', {}, 'Answer'), answerEl(x.answer)] : null,
                  x.ended && !pane(p.id)?.pinned
                    ? el(
                        'div',
                        { class: 'ai-bar' },
                        iconButton('replay', 'Run again on this', () => again(x.id), {
                          title: 'Run again: this card, as it is now, on what came in then',
                        }),
                        x.answer
                          ? el(
                              'button',
                              {
                                type: 'button',
                                title: `Makes this the card’s answer again${x.steps?.length ? '. What it did in other cards stays' : ''}`,
                                onclick: () => putBack(x.id),
                              },
                              'Use this answer',
                            )
                          : null,
                      )
                    : null,
                ),
              ),
      );
    }
    async function again(id) {
      closePast();
      view.trouble = '';
      view.starting = true;
      ai.sending(p.id, true);
      view.refresh();
      if (await save()) view.trouble = await start(p.id, undefined, id);
      view.starting = false;
      ai.sending(p.id, false, !view.trouble);
      view.refresh();
    }
    async function putBack(id) {
      const r = await call(`/cards/${p.id}/answer`, 'PUT', { run: id });
      closePast();
      view.trouble = r.ok ? '' : r.error;
      await refresh();
    }
    function closePast() {
      if (view.past) {
        view.past = false;
        view.shown = null;
        view.refresh();
      }
    }
    const flow = makeFlow(() => view.root.isConnected && write());
    view.fit = box.fit;
    view.refresh = () => {
      const c = cards.get(p.id),
        state = view.starting ? 'waiting' : c?.state || 'idle';
      ended(view, c);
      // A plugged-in prompt shows in place of the typed one, which comes back when it's unplugged.
      const from = view.saving ? null : ai.prompts.get(p.id),
        fed = (from || [])
          .map((x) => (x.text || '').trim())
          .filter(Boolean)
          .join('\n\n'),
        was = view.fed;
      if (!view.saving) view.fed = fed;
      const text = view.fed || c?.ask;
      if (c && !view.saving && ask.value !== text && (view.fed || was || document.activeElement !== ask))
        words.set(text);
      ask.readOnly = !!view.fed;
      by.hidden = !from;
      // A prompt that got its placeholders elsewhere, or before there were any.
      if (c && !view.met) {
        view.met = true;
        if (!pane(p.id)?.blanks && blanksIn(c.ask || '').length) sockets(true);
      }
      box.draw(view.wide !== undefined);
      more.hidden = !!view.fed;
      const lone = view.fed
        ? []
        : [
            ...new Set(
              blanksIn(ask.value)
                .filter((b) => b.otherwise === undefined && !(blankOf(b.name) && plugged(p.id, blankOf(b.name).port)))
                .map((b) => b.name),
            ),
          ];
      empty.hidden = !lone.length || document.activeElement === ask;
      if (lone.length)
        empty.textContent = `Plug something into “${lone[0]}”, or write what to use instead: {{${lone[0]}: something}}`;
      if (from)
        by.textContent = fed
          ? `From ${from.map((x) => x.title).join(' and ')}, in place of the one you typed.`
          : `Nothing has come from ${from.map((x) => x.title).join(' and ')} yet, so this one is used.`;
      // Opened anew, a narrow card that has an answer shows that.
      // So does one whose first answer comes while it's open, from the card before it, unless they're writing in it.
      if (view.bare && c?.answer && view.open && narrow() && document.activeElement !== ask) view.open = false;
      if (c) view.bare = !c.answer;
      const open = view.open ?? (!!c?.fresh || (!pane(p.id)?.folded && !(narrow() && c?.answer)));
      if (c && wide()) view.open = open; // once it's on the page, at the width it really has
      page.hidden = !open;
      tab.setAttribute('aria-expanded', String(open));
      tab.title = open ? 'Close the prompt' : `Prompt: ${ask.value || 'nothing yet'}`;
      const who = mindOf(pane(p.id));
      mind.refresh();
      need.hidden = !ai.minds || !who || who.ready || who.id === 'client';
      giveKey.hidden = !!who?.away;
      if (!need.hidden) sayOnce(lacks, needs(who));
      const no = c?.keyNo || lackOf(c)?.long;
      if (no && need.hidden) sayOnce(barred, no);
      barred.hidden = !no || !need.hidden;
      barred.classList.toggle('waits', !c?.keyNo && !!no);
      // What a run with tools holds to is no trouble, so it's said quietly by the prompt, below.
      const missed = (c?.leaves || [])
        .filter((x) => x.stops || x.what !== 'tools')
        .map((x) => x.say)
        .join(' ');
      leaves.hidden = !missed;
      sayOnce(left, missed);
      // Where pictures go: for Claude Code on a plan that's Anthropic, by way of their computer.
      const goes = [
          plugged(p.id, 'image') && pluggedIn(joined(p.id)[0], who),
          c?.looks && `its style’s ${c.looks === 1 ? 'picture' : `${c.looks} pictures`}`,
          c?.kit && `what its ${c.kit === 1 ? 'tool gives' : 'tools give'} out`,
        ].filter(Boolean),
        plan = onPlan(p.id);
      looks.hidden = !goes.length || !who;
      sayOnce(looks, looks.hidden ? '' : sends(goes, plan ? 'Anthropic, through your computer' : who.company, c?.kit));
      seek.refresh(!!view.fed);
      showKit();
      const pinned = !!pane(p.id)?.pinned && !!c?.answer,
        evolve = !!pane(p.id)?.evolve && !OPEN;
      grows.hidden = OPEN;
      talk.root.hidden = !evolve || open;
      work.classList.toggle('chat-beside', !talk.root.hidden);
      setIcon(
        grows,
        'chat',
        'Evolve',
        evolve
          ? 'Evolving: each run changes this result. Press for a new answer each time'
          : 'Evolve: keep this result, and chat to change it',
      );
      grows.classList.toggle('held', evolve);
      grows.setAttribute('aria-pressed', String(evolve));
      pass.hidden = !evolve || pinned || !c?.answer || state !== 'idle' || !reaches(p.id);
      if (state !== 'idle') setIcon(go, 'stop', 'Stop');
      else if (pinned) setIcon(go, 'next', 'Pass it on', 'Pass the pinned answer on, without asking again');
      else
        setIcon(
          go,
          'play',
          'Run',
          evolve && c?.answer ? 'Run: bring the result up to date with what’s plugged in' : 'Run',
        );
      go.classList.toggle('on', state !== 'idle');
      pin.hidden = !c?.answer || state !== 'idle' || view.past;
      setIcon(
        pin,
        'pin',
        'Pin',
        pinned ? 'Unpin: ask again each time' : 'Pin this answer: chains pass it on without asking again',
      );
      pin.classList.toggle('held', pinned);
      pin.setAttribute('aria-pressed', String(pinned));
      note.hidden = !keep || !c?.answer || state !== 'idle' || view.past;
      past.hidden = evolve;
      setIcon(past, view.past ? 'back' : 'history', view.past ? 'Back to the answer' : 'Content version history');
      const bad = !!(view.trouble || (state === 'idle' && !pinned && c?.problem)),
        ahead = state === 'running' ? placeOf(p.id) : '';
      if (bad) empty.hidden = true; // said once, in the bar
      tell(
        view.root,
        view.trouble ||
          (ahead
            ? `${ahead}…`
            : state === 'running'
              ? `${ai.stage(p.id)?.says || seek.doing() || 'Thinking'}…`
              : state === 'waiting'
                ? view.starting
                  ? 'Sending…'
                  : lackOf(c)?.short || 'Waiting its turn…'
                : pinned
                  ? `Pinned, from ${when(c.answeredAt)}`
                  : c?.problem ||
                    lacking() ||
                    (c?.answeredAt ? `${when(c.answeredAt)}${c.by ? ` · ${c.by}` : ''}` : '')),
        bad,
      );
      view.root.closest('.pane')?.classList.toggle('working', state === 'running' && !ahead);
      // The last answer is dimmed from when a new one is asked for until its first words come, or until it turns out there's none.
      out.classList.toggle('stale', state === 'running' && !c.partial && !pinned);
      out.classList.toggle('asked', state === 'running' && !pinned);
      if (evolve) showChat(c, state);
      write();
    };
    /** Its answer, or as much of it as has flowed in. */
    const write = () => {
      if (view.past) return;
      const c = cards.get(p.id),
        evolve = !!pane(p.id)?.evolve && !OPEN,
        comes = !view.starting && c?.state === 'running' && !!c.partial,
        whole = comes ? c.partial : c?.answer || '',
        // An evolving card goes from its new blocks among the old ones to the whole, so there nothing is left to flow in.
        { text: answer, on } = evolve && !comes ? { text: whole, on: false } : flow(whole, comes, c?.run),
        writing = comes || on,
        began = writing && !view.writing;
      if (began && !evolve) out.style.setProperty('--was', `${out.offsetHeight}px`);
      else if (!writing) out.style.removeProperty('--was');
      view.writing = writing;
      if (answer === view.shown && (writing || !view.partly)) return; // the same as before: leave the scrolling and selection alone
      // A long answer takes longer to lay out, so it's done less often while it's being written.
      const now = performance.now();
      if (writing && !began && now < view.next) {
        view.later ||= setTimeout(() => {
          view.later = 0;
          write();
        }, view.next - now);
        return;
      }
      view.shown = answer;
      view.partly = writing && evolve && !!c.answer; // with blocks of the last version still in it
      // It follows the writing for as long as its end is in sight. Someone who scrolled up to read stays there.
      const at = began && !evolve ? 0 : out.scrollTop,
        follow = !evolve && (began || (writing && out.scrollHeight - at - out.clientHeight < 32));
      if (began) view.marks = [];
      if (writing && evolve && c.answer) grow(out, partly(answer, c.answer));
      else if (answer) grow(out, answerEl(answer), writing ? view.marks : null);
      else fill(out, el('p', { class: 'card-empty' }, 'The answer shows here.'));
      out.scrollTop = follow ? out.scrollHeight : at;
      view.next = performance.now() + Math.min(1000, 4 * (performance.now() - now));
    };
    const root = add(view);
    if (ai.given.has(p.id)) {
      view.write(ai.given.get(p.id));
      ai.given.delete(p.id);
    }
    return root;
  }

  return { semanticView };
}
