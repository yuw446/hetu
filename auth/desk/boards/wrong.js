// What's wrong on the open board, in one place: the button in the top bar with how many things there are to fix, the list behind it, and
// how far one card's run gets, step by step. Several of a kind are settled with one press, and what the list had stays in its history (notice-log.js). The rules are in why.js, and an agent reads the same steps with card_check.
//
// Problems may be written by an AI company, a program or a card's own code, and names come from their computers, so all of it is only ever put
// in as text. What "Ask in chat" puts in a chat, or copies where there is none, holds none of it, because they send that as their own.
import { icon, setIcon } from '../shared/icons.js';
import { causesOf, FIXES } from '../agents/why.js';
import { clock, roughly } from '../agents/work.js';
import { askIn, canAsk } from '../agents/ask-chat.js';
import {
  ASK,
  COPY,
  askButton,
  inChat,
  kindOfProblem,
  manyInChat,
  toAgent,
  twoInChat,
  twoToAgent,
} from '../custom/broken.js';
import { ownId } from './nest.js';
import { makeNoticeLog } from './notice-log.js';

const AWAY = 'hetu-desk:put-away',
  MOST = 300, // put away, in this browser. An owner's other devices hear of it from the history (notice-log.js)
  FADES = 180, // ms, as .leaving in wrong.css
  AGAIN = 5000,
  ID = /^[\w.-]{1,120}$/;
const MARKS = { ok: 'check', no: 'close', now: 'clock', later: '' },
  SAYS = { ok: 'Fine', no: 'To fix', now: 'Under way', later: 'Not known yet' };

/** What stands ready in the chat of a card that doesn't run, or that could. An agent there sees the steps too. */
export const runInChat = (stopped) =>
  stopped
    ? 'This card doesn’t run. Look at where it stops, and tell me what to do.'
    : 'Look at whether this card can run, and tell me what to do.';
/** What goes on the clipboard. Only ids, which Hetu made, and a step's name, which is one of ours. */
export const toClaude = (card, board, stopped) =>
  ID.test(card) && ID.test(board)
    ? `A card on my Hetu desk doesn’t run. Card ${card}, board ${board}${/^[a-z]+$/.test(stopped || '') ? `, stopped at the step “${stopped}”` : ''}. Look at it with card_check and tell me what to do.`
    : '';

/**
 * desk: { button(), panel(), states(): the cards as ai.js knows them, made(): the custom cards, or null: problems() has those whose code has one,
 * changes() the cords that bring something else than before, and fine(change) takes that as right too, has(card): it's on the open board, open(): that board's id, logs(): a history is kept, check(card): the steps
 * from the server, settled(): when a problem was last put away on any device, board(card), tests(): the kept tests that fail, openTests(card), title(card), icon(card), colour(card), go(card), keys(from): open the API keys, or null, feedback }.
 */
export function makeWrong({ el, fill, iconButton }, desk) {
  const read = () => {
    try {
      const x = JSON.parse(localStorage.getItem(AWAY));
      return Array.isArray(x) ? x : [];
    } catch {
      return [];
    }
  };
  /** What one card's failure goes by when it's put away. A new one of the same card is news again. */
  const nameOf = (x) => {
    if (!x.failed && (x.problem === undefined || x.at)) return `${x.id} ${x.at || ''}`;
    if (x.failed) return `${x.id} ${x.version} test ${x.failed.map((f) => f.test).join()}`;
    const { kind, line } = kindOfProblem(x.problem);
    return `${x.id} ${x.version || ''} ${kind} ${line}`;
  };
  const log = makeNoticeLog({ el, fill }, desk),
    onlyOther = (all) => all.length > 0 && all.every((c) => c.kind === 'data');
  let away = new Set(read()),
    open = null,
    was = '',
    timer = 0,
    turn = 0,
    from = null; // open: null, 'list', 'history' or a card's id

  const isAway = (c) =>
    ['run', 'code', 'test'].includes(c.kind) &&
    c.its.every((x) => away.has(nameOf(x)) || log.isSettled({ ...c, its: [x] }));
  const every = () =>
      causesOf(desk.states(), desk.made()?.problems(), Date.now(), desk.made()?.changes(), desk.tests()),
    causes = () => every().filter((c) => !isAway(c));
  /** Settle these: a failure is put away, and what a cord brings is taken as right too. */
  const putAway = (some) => {
    log.settled(some);
    for (const c of some)
      for (const x of c.its) {
        if (c.kind === 'data') desk.made()?.fine(x);
        else away.add(nameOf(x));
      }
    away = new Set([...away].slice(-MOST));
    try {
      localStorage.setItem(AWAY, JSON.stringify([...away]));
    } catch {}
    show();
    desk.changed();
  };
  /** Whether a card's failure was put away, so its tag goes too. */
  const quiet = () =>
    new Set(
      every()
        .filter(isAway)
        .flatMap((c) => c.cards),
    );

  /** The button and, if it's open, the list. Called whenever the board's cards change. */
  function show() {
    // What was put away on another device is known before anything is said, so that nothing shows for a moment only.
    const asked = log.readSettled(
      every().filter((c) => c.kind !== 'data' && !isAway(c)),
      desk.settled(),
    );
    if (asked) return void asked.then(show).then(desk.changed);
    const all = causes(),
      b = desk.button(),
      words = `${all.length === 1 ? 'thing' : 'things'} to ${onlyOther(all) ? 'check' : 'fix'}`,
      says = `${all.length} ${words}`;
    log.shows(all);
    b.hidden = !all.length;
    b.classList.toggle('waits', all.length > 0 && all.every((c) => c.waits || c.kind === 'data'));
    if (all.length && b.dataset.says !== says) {
      b.dataset.says = says;
      b.title = says;
      b.setAttribute('aria-label', says);
      fill(b, icon('info'), el('b', {}, String(all.length)), el('span', {}, words));
    }
    if (open === 'list') list(all);
  }

  function head(title, back) {
    return el(
      'div',
      { class: 'spend-head' },
      back
        ? iconButton('back', 'Back to the list', () => {
            open = 'list';
            was = '';
            show();
            desk.panel().querySelector('button').focus();
          })
        : null,
      el('h2', {}, title),
      open === 'list' && desk.logs() ? iconButton('history', 'What cards said before', history) : null,
      iconButton('close', 'Close', () => close(true)),
    );
  }
  const chip = (id) =>
    el(
      'button',
      {
        class: 'wrong-card',
        type: 'button',
        title: `Go to ${desk.title(id)}`,
        style: { '--accent': desk.colour(id) },
        onclick: () => {
          close();
          desk.go(id);
        },
      },
      icon(desk.icon(id)),
      el('span', {}, desk.title(id)),
    );

  /** What was pressed fades out, then it's done. node: what goes. */
  async function settle(some, node) {
    node?.classList.add('leaving');
    node?.setAttribute('inert', '');
    await new Promise((r) => setTimeout(r, FADES));
    was = ''; // what stays, such as a change that came meanwhile, is drawn anew
    putAway(some);
  }
  /** This cause as a chat gets it: { card, say, of }, of for the board's (manyInChat), or null when an agent can't help. */
  function askOf(c) {
    if (c.kind === 'code') {
      const { id, problem } = c.its[0];
      return { card: id, say: inChat(problem), of: { card: ownId(id), problem } };
    }
    const x = c.kind === 'data' && tell(c) && c.its.find((y) => y.made.from && y.version);
    return x
      ? {
          card: x.id,
          say: twoInChat(ownId(x.from)),
          of: { from: ownId(x.from), to: [...new Set(c.its.map((y) => ownId(y.id)))] },
        }
      : null;
  }
  /** The same to paste to an agent, or ''. */
  function tell(c) {
    if (c.kind === 'code')
      return toAgent({ artifact: c.its[0].made, version: c.its[0].version, problem: c.its[0].problem });
    const x = c.kind === 'data' && c.its.find((y) => y.made.from && y.version);
    return x ? twoToAgent({ from: x.made.from, version: x.version, to: x.made.to }) : '';
  }
  /** Ask about one of several, in its card's chat. Where that can't be, it copies, and its icon says so and that it's done. */
  function askOne(c) {
    const { card, say } = askOf(c),
      words = tell(c);
    if (canAsk(card))
      return iconButton('chat', ASK, () => {
        close();
        askIn(card, say, true);
      });
    const b = iconButton('copy', COPY, async () => {
      const done = await navigator.clipboard.writeText(words).then(
        () => true,
        () => false,
      );
      setIcon(b, done ? 'check' : 'warn', done ? 'Copied' : 'Couldn’t copy');
      setTimeout(() => setIcon(b, 'copy', COPY), 1500);
    });
    return b;
  }
  const word = (text, onclick) => el('button', { type: 'button', onclick }, text);
  /** The kinds, each with its sign, and the words that settle one or all of it. What waits goes on by itself. */
  const PARTS = [
    {
      name: 'Didn’t work',
      sign: 'info',
      is: 'bad',
      kinds: ['run', 'code', 'test'],
      one: 'Put away',
      all: 'Put all away',
    },
    { name: 'Waiting', sign: 'clock', is: 'waits', kinds: ['wait'] },
    { name: 'Data changed', sign: 'cord', is: 'other', kinds: ['data'], one: 'It’s fine', all: 'All fine' },
  ];
  /** One kind: its buttons are for all of it, and each row has its own only when there are several. */
  function part(p, all) {
    const some = all.filter((c) => p.kinds.includes(c.kind)),
      asks = some.filter(askOf),
      one = asks.length === 1 ? askOf(asks[0]) : null; // one goes to its card's chat, several to the board's
    if (!some.length) return null;
    const root = el(
      'section',
      { class: `wrong-part ${p.is}`, 'aria-label': p.name },
      el(
        'div',
        { class: 'wrong-do wrong-all' },
        el('h3', {}, icon(p.sign), p.name),
        asks.length
          ? askButton(el, {
              card: one?.card || '',
              say: () => one?.say || manyInChat(asks.map((c) => askOf(c).of)),
              words: () => asks.map(tell).join('\n'),
              before: close,
              copy: some.length > 1 ? 'Copy all' : 'Copy', // short, so it stands on one line with the other
            })
          : null,
        p.one ? word(some.length > 1 ? p.all : p.one, () => settle(some, root)) : null,
      ),
      el(
        'ul',
        { class: 'wrong-list' },
        some.map((c) => row(c, p, some.length > 1)),
      ),
    );
    return root;
  }
  /** One cause: the cards first, then what it is. */
  function row(c, p, several) {
    const from = c.kind === 'data' && desk.has(c.its[0].from) ? c.its[0].from : '',
      asks = several && askOf(c);
    const li = el(
      'li',
      {},
      el(
        'div',
        { class: 'wrong-cards' },
        from ? chip(from) : c.kind === 'data' ? el('b', {}, c.say) : c.cards.map(chip),
      ),
      el(
        'div',
        { class: 'wrong-do wrong-one' },
        c.kind === 'run' || c.kind === 'wait' ? word('What’s wrong', () => look(c.cards[0], true)) : null,
        c.kind === 'test' ? word('Tests', () => (close(), desk.openTests(c.cards[0]))) : null,
        asks ? askOne(c) : null,
        several && p.one
          ? iconButton(c.kind === 'data' ? 'check' : 'archive', c.kind === 'data' ? 'It’s fine' : 'Put this away', () =>
              settle([c], li),
            )
          : null,
      ),
      el(
        'div',
        { class: 'wrong-say' },
        ['run', 'wait', 'test'].includes(c.kind) ? el('b', {}, c.say) : null,
        c.waits && c.since ? el('small', {}, `Waiting for ${roughly(Date.now() - c.since)}`) : null,
        c.todo ? el('p', {}, c.todo) : null,
      ),
      c.at === 'keys' && desk.keys
        ? el(
            'div',
            { class: 'wrong-do' },
            word('Open API keys', () => {
              close();
              desk.keys();
            }),
          )
        : null,
      c.kind === 'data' ? el('div', { class: 'wrong-cards' }, el('small', {}, 'Goes to'), c.cards.map(chip)) : null,
    );
    return li;
  }
  function list(all = causes()) {
    const is = JSON.stringify(
      all.map((c) => [
        canAsk(''),
        c.key,
        c.say,
        c.its.map((x) => x.d),
        c.cards.map((id) => [id, desk.title(id)]),
        c.waits && c.since ? roughly(Date.now() - c.since) : '',
      ]),
    );
    if (is === was) return;
    was = is;
    const panel = desk.panel(),
      held = panel.contains(document.activeElement),
      top = panel.scrollTop;
    fill(
      panel,
      head(!all.length ? 'Nothing to fix here' : onlyOther(all) ? 'To check on this board' : 'To fix on this board'),
      all.length
        ? PARTS.map((p) => part(p, all))
        : el('p', { class: 'spend-all' }, 'Every card on this board can go on.'),
    );
    panel.scrollTop = top;
    if (held) panel.querySelector('button')?.focus({ preventScroll: true }); // what had it was drawn anew
  }
  /** What the list had before, and what became of it (notice-log.js). */
  async function history() {
    open = 'history';
    was = '';
    const root = el('div', { class: 'wrong-past' });
    fill(desk.panel(), head('What cards said here', true), root);
    desk.panel().setAttribute('aria-label', 'What cards said here');
    desk.panel().querySelector('button').focus({ preventScroll: true });
    await log.view(root, {
      chip: (id) => (desk.has(id) ? chip(id) : null),
      nameOf: (id) => (desk.has(id) ? desk.title(id) : ''),
    });
  }

  /** How far a card's run gets. back: they came from the list. */
  async function look(card, back = false) {
    open = card;
    was = '';
    desk.panel().hidden = false;
    desk.button().setAttribute('aria-expanded', 'true');
    const title = desk.title(card),
      body = el('div', { class: 'wrong-check', 'aria-live': 'polite' }, el('p', { class: 'spend-all' }, 'Looking…'));
    const again = el(
      'button',
      {
        type: 'button',
        onclick: async () => {
          again.disabled = true;
          body.classList.add('looking');
          await Promise.all([ask(), new Promise((r) => setTimeout(r, 350))]);
          body.classList.remove('looking');
          again.disabled = false;
          again.focus({ preventScroll: true });
        },
      },
      'Check again',
    );
    const askIt = askButton(el, {
      card,
      say: () => runInChat(last?.stopped),
      words: () => toClaude(card, desk.board(card), last?.stopped),
      before: close,
    });
    const keys = desk.keys
      ? el(
          'button',
          {
            type: 'button',
            hidden: true,
            onclick: () => {
              close();
              desk.keys();
            },
          },
          'Open API keys',
        )
      : null;
    let last = null,
      drawn = '';
    fill(
      desk.panel(),
      head('How far it gets', back),
      el('div', { class: 'wrong-cards' }, chip(card)),
      body,
      el('div', { class: 'spend-foot wrong-foot' }, keys, again, askIt),
    );
    desk.panel().setAttribute('aria-label', `How far ${title} gets`);
    async function ask() {
      clearTimeout(timer);
      const mine = ++turn,
        r = await desk.check(card);
      if (mine !== turn || open !== card) return;
      if (r.ok) {
        last = r;
        draw(r);
      } else if (!last) fill(body, el('p', { class: 'spend-all' }, r.error || 'That can’t be checked just now.'));
      timer = setTimeout(() => (document.hidden ? null : ask()), AGAIN);
    }
    function draw(r) {
      const is = JSON.stringify([r.steps, r.problem]);
      if (keys) keys.hidden = !(r.stopped === 'key' || FIXES[r.fix]?.at === 'keys');
      if (is !== drawn) {
        drawn = is;
        fill(
          body,
          el(
            'ol',
            { class: `wrong-steps${['computer', 'app'].includes(r.stopped) ? ' waits' : ''}` },
            r.steps.map((s) =>
              el(
                'li',
                { 'data-is': s.is },
                el('i', { role: 'img', 'aria-label': SAYS[s.is] }, MARKS[s.is] ? icon(MARKS[s.is]) : null),
                el(
                  'div',
                  {},
                  el('b', {}, s.say),
                  s.since ? el('small', { 'data-since': s.since, 'data-is': s.is }) : null,
                  s.id === 'run' && r.problem ? el('q', {}, r.problem) : null,
                  s.todo ? el('p', {}, s.todo) : null,
                ),
              ),
            ),
          ),
        );
      }
      for (const t of body.querySelectorAll('[data-since]'))
        t.textContent = `${t.dataset.is === 'later' ? 'Waiting for' : 'For'} ${clock(r.at - Number(t.dataset.since))}`; // both from the server's clock
    }
    desk.panel().querySelector('button').focus({ preventScroll: true });
    await ask();
  }

  function toggle(on = desk.panel().hidden || open !== 'list', node = null) {
    if (!on) return close();
    from = node || desk.button();
    open = 'list';
    was = '';
    clearTimeout(timer);
    list();
    desk.panel().hidden = false;
    desk.panel().setAttribute('aria-label', 'To fix on this board');
    desk.button().setAttribute('aria-expanded', 'true');
    desk.panel().querySelector('button').focus({ preventScroll: true });
  }
  function close(back = false) {
    if (!open) return;
    open = null;
    turn++;
    clearTimeout(timer);
    desk.panel().hidden = true;
    desk.button().setAttribute('aria-expanded', 'false');
    if (back && from?.isConnected && !from.hidden) from.focus({ preventScroll: true });
  }
  desk.panel().addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close(true);
    }
  });
  return {
    show,
    toggle,
    close,
    quiet,
    look: (card, node = null) => {
      from = node;
      return look(card);
    },
  };
}
