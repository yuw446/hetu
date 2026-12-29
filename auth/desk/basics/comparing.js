// A card made yours beside Hetu's own: a window with the cards themselves, yours, Hetu's and the two joined, and under them what each side changed.
// Where only Hetu changed a place, its change is picked already. Where both did, yours stays until Hetu's is picked. One press puts in what the window shows.
// Where the two don't go together by themselves, an agent can be asked in the card's chat. Its version then stands here in place of the joined one, with what neither side has shown apart.
// The server compares, joins and checks (src/custom/joining.js, join-agent.js): here is only what it says, and the picks.
import { preview } from '../custom/card-look.js';
import { labelFor } from '../cards/kinds.js';
import { OPEN, api } from '../shared/api.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const FEW = 3, // names of cards said one by one
  LATER = 'That didn’t work. Try again in a moment.',
  ASK =
    'Join Hetu’s changes with mine. Where we both changed the same place, keep what mine does and take in what Hetu’s does.',
  count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const PART = { script: 'At the top of the code', style: 'In its styles', markup: 'In its layout' };

/** Opens a card's chat with words in its field, unsent, or null where it has none. desk: what the workshop has (custom/workshop.js). */
export const talkWith = ({ S, canTalk, theTalks, flash, missing }, p) =>
  S.owner && !OPEN && !S.home && canTalk(p)
    ? (say) =>
        theTalks()
          .then((t) => t.start(p.id, null, { say }))
          .then((no) => no && flash(no), missing)
    : null;

/** Where a change to the code is, in words. */
export const placeOf = ({ name, part }) => (name ? `In “${name}”` : PART[part]);
/** What happened to a socket, in words. */
export const socketText = ({ side, label, how }) =>
  `${side === 'in' ? 'Inlet' : 'Outlet'} ${label}, ${{ new: 'new', changed: 'changed', gone: 'taken away' }[how]}`;
/** The cards whose cords would come out: "Unplugs Dimmer and 2 more". */
export function cordsText(cords) {
  if (!cords.length) return '';
  const more = cords.length - FEW;
  return `Unplugs ${cords.slice(0, FEW).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}
/** The line on top, for what the server found. */
export function sumOf({ kind, moved, hetu }) {
  const its = `Hetu’s ${labelFor(kind)}`,
    all = [...hetu.sockets, ...hetu.code],
    needs = all.filter((x) => x.clash).length;
  if (!moved) return `${its} has nothing new for yours.`;
  if (!all.length) return `${its} changed, and yours has all of it already.`;
  const by = all.length - needs;
  return `Hetu changed ${count(all.length, 'thing')} since. ${[
    by ? `${by} ${by === 1 ? 'joins' : 'join'} by ${by === 1 ? 'itself' : 'themselves'}` : '',
    needs ? `${needs} ${needs === 1 ? 'needs' : 'need'} you` : '',
  ]
    .filter(Boolean)
    .join(', ')}.`;
}

/**
 * card: { id, art, name, badge(), guarded: whether it’s private or locked, so that what it saved isn’t shown here }. look(): the card as it runs now, for a sealed look (made.js), or null.
 * may(): whether the card can change now, after a check when it's locked. done(answer): it's in.
 * chat(words): open the card's chat with these in its field, unsent, or null where there's none. leave(change): turn an agent's version down, answering { ok, error }.
 */
export function openCompare({ el, fill, icon, iconButton, restore, card, look, may, done, chat = null, leave }) {
  const picks = {},
    open = new Set(), // the places whose code is shown
    shown = {}; // 'mine', 'hetu', 'joined' or 'agent' → { print, stop }
  let now = null,
    asked = 0;
  const sum = el('p', { class: 'v-quiet', role: 'status' }, 'Loading…'),
    looks = el('div', { class: 'cmp-looks' }),
    lists = el('div', { class: 'cmp-lists' }),
    foot = el('footer', { class: 'v-foot', hidden: '' }),
    body = el(
      'div',
      { class: 'v-changes', role: 'group', 'aria-label': 'What differs', tabindex: '0' },
      sum,
      looks,
      lists,
    );
  const dialog = el(
    'dialog',
    { class: 'connect versions comparing', 'aria-labelledby': 'comparing-title' },
    el(
      'div',
      { class: 'v-root' },
      el(
        'header',
        { class: 'v-top' },
        card.badge(),
        el('h2', { id: 'comparing-title' }, card.name),
        el('span', { class: 'v-board' }, 'beside Hetu’s own'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      body,
      foot,
    ),
  );
  const ask = (method, sent) =>
    api(`/desk/api/made/join/${card.id}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(sent),
    })
      .then(async (r) => ({ ...(await r.json().catch(() => ({}))), ok: r.ok }))
      .catch(() => ({ ok: false }));

  // ---------- the cards themselves ----------
  const stop = (which) => {
    shown[which]?.stop();
    delete shown[which];
  };
  /** A card to look at. It runs sealed, without cords, sites or sound, and saves nothing. Only Hetu's own starts by itself, so that code that never ends can't hold up the window. */
  function lookAt(which, title) {
    const live = look(),
      print = now.prints[which],
      box = el('div', { class: 'cmp-look' });
    const start = () => {
      stop(which);
      const says = el('p', { class: 'v-told bad', role: 'status' }),
        src = which === 'mine' ? live.src : `/desk/made/${card.art}/beside/${print}`,
        seen = preview({ el }, { ...live, src, feed: null }, card.guarded ? null : live.state, (text) => {
          says.textContent = text.replace('With this data the card says', 'The card says');
        });
      shown[which] = { print, box, stop: seen.stop };
      seen.root.style.aspectRatio = `${live.w} / ${live.h}`;
      fill(box, seen.root, says);
    };
    if (!live?.older) return null;
    if (shown[which]?.print === print) return part(title, shown[which].box);
    stop(which);
    const part_ = part(title, box);
    if (which === 'hetu') queueMicrotask(start);
    else {
      const press = el(
        'button',
        { type: 'button', class: 'cmp-start', 'aria-label': `Show ${title}`, onclick: start },
        icon('play'),
        el('span', {}, 'Show it'),
      );
      press.style.aspectRatio = `${live.w} / ${live.h}`;
      fill(box, press);
    }
    return part_;
  }
  const part = (title, box) => el('section', { class: 'cmp-side' }, el('h3', {}, title), box);
  function drawLooks() {
    const all = [
      lookAt('mine', 'Yours now'),
      lookAt('hetu', 'Hetu’s'),
      now.agent ? lookAt('agent', 'The agent’s') : now.nothing ? null : lookAt('joined', 'Joined'),
    ].filter(Boolean);
    if (now.nothing || now.agent) stop('joined');
    if (!now.agent) stop('agent');
    looks.hidden = !all.length;
    fill(looks, all);
  }

  // ---------- what each side changed ----------
  /** The lines as each side has them, without the indent they share. sides: [title, lines, whether it's the one in use]. */
  function code(sides) {
    const all = sides.flatMap(([, x]) => x).filter((x) => x.trim()),
      by = Math.min(...all.map((x) => /^\s*/.exec(x)[0].length));
    return el(
      'div',
      { class: 'cmp-code' },
      sides.flatMap(([title, x, on]) => [
        el('small', {}, title),
        el(
          'pre',
          { class: on ? 'on' : '', tabindex: '0', 'aria-label': title },
          x.length ? x.map((y) => y.slice(by)).join('\n') : el('i', {}, 'Nothing'),
        ),
      ]),
    );
  }
  /** One change: what it is, and what can be done about it. */
  function row(key, sign, title, says, sides, pick = null) {
    const shows = open.has(key);
    return el(
      'li',
      {},
      el(
        'div',
        { class: 'cmp-row' },
        el('span', { class: 'badge' }, icon(sign)),
        el('div', {}, el('b', {}, title), says ? el('small', {}, says) : null),
        el(
          'div',
          { class: 'cmp-acts' },
          sides
            ? el(
                'button',
                {
                  type: 'button',
                  class: 'v-plain',
                  'data-code': key,
                  'aria-expanded': String(shows),
                  onclick: () => {
                    if (!open.delete(key)) open.add(key);
                    drawLists();
                    lists.querySelector(`[data-code="${key}"]`)?.focus();
                  },
                },
                'Code',
              )
            : null,
          pick,
        ),
      ),
      shows ? code(sides) : null,
    );
  }
  function choice(x, title) {
    const by = (to, label) =>
      el(
        'button',
        {
          type: 'button',
          class: 'v-tab',
          'data-pick': `${x.key} ${to}`,
          'aria-pressed': String(x.pick === to),
          onclick: () => {
            if (x.pick === to) return;
            picks[x.key] = to;
            load(`${x.key} ${to}`);
          },
        },
        label,
      );
    return el(
      'div',
      { class: 'v-tabs', role: 'group', 'aria-label': title },
      by('mine', 'Keep mine'),
      by('hetu', 'Use Hetu’s'),
    );
  }
  const list = (title, rows) =>
    rows.length ? el('section', { class: 'cmp-part' }, el('h3', {}, title), el('ul', {}, rows)) : null;
  /** What an agent's version has that neither side does, and what it leaves out of yours and of Hetu's. */
  function drawAgent({ fresh, lost, left, says }) {
    const place = (x, i, key, sides) => row(`${key} ${i}`, 'code', placeOf(x.where), '', sides);
    fill(
      lists,
      says.map((s) => el('p', { class: 'v-quiet' }, s)),
      list(
        'New from the agent',
        fresh.map((x, i) =>
          place(x, i, 'fresh', [
            [x.its ? 'Hetu’s' : 'Yours', x.gone, false],
            ...(x.hetus ? [['Hetu’s', x.hetus, false]] : []),
            ['The agent’s', x.come, true],
          ]),
        ),
      ),
      list(
        'Yours it leaves out',
        lost.map((x, i) =>
          x.side
            ? row(`lost ${i}`, 'socket', socketText(x), '', null)
            : place(x, i, 'lost', [
                ['Yours', x.gone, false],
                ['The agent’s', x.come, true],
              ]),
        ),
      ),
      list(
        'Hetu’s changes it leaves out',
        left.map((x, i) =>
          x.side
            ? row(`left ${i}`, 'socket', socketText(x), '', null)
            : place(x, i, 'left', [
                ['Yours', x.gone, false],
                ['Hetu’s', x.come, false],
              ]),
        ),
      ),
      fresh.length || lost.length || left.length
        ? null
        : el('p', { class: 'v-quiet' }, 'All it has is yours or Hetu’s, and it leaves out neither.'),
    );
  }
  function drawLists() {
    if (now.agent) return drawAgent(now.agent);
    const theirs = [
      ...now.hetu.sockets.map((x) => ({
        ...x,
        sign: 'socket',
        title: socketText(x),
        says: x.pick === 'hetu' ? cordsText(x.cords) : '',
      })),
      ...now.hetu.code.map((x) => ({
        ...x,
        sign: 'code',
        title: placeOf(x.where),
        says: '',
        sides: [
          ['Yours', x.gone, x.pick === 'mine'],
          ['Hetu’s', x.come, x.pick === 'hetu'],
        ],
      })),
    ].map((x) => ({
      clash: x.clash,
      node: row(`hetu ${x.key}`, x.sign, x.title, x.says, x.sides, choice(x, x.title)),
    }));
    // What's in the first list already isn't said again.
    const again = (x) =>
        now.hetu.code.some((y) => y.clash && x.come.length && y.gone.join('\n').includes(x.come.join('\n'))),
      both = (x) => now.hetu.sockets.some((y) => y.clash && y.side === x.side && y.name === x.name),
      own = { sockets: now.yours.sockets.filter((x) => !both(x)), code: now.yours.code.filter((x) => !again(x)) };
    const yours = [
      ...own.sockets.map((x, i) => row(`yours socket ${i}`, 'socket', socketText(x), '', null)),
      ...own.code.map((x, i) =>
        row(`yours code ${i}`, 'code', placeOf(x.where), '', [
          ['Before', x.gone, false],
          ['Yours', x.come, true],
        ]),
      ),
    ];
    fill(
      lists,
      list(
        'You both changed this',
        theirs.filter((x) => x.clash).map((x) => x.node),
      ),
      list(
        'Hetu changed this',
        theirs.filter((x) => !x.clash).map((x) => x.node),
      ),
      list('You changed this', yours),
      yours.length || theirs.some((x) => x.clash)
        ? null
        : el('p', { class: 'v-quiet' }, 'You haven’t changed anything yet.'),
    );
  }

  // ---------- putting it in ----------
  const button = (words, kind, onclick, off = false) =>
    el('button', { type: 'button', class: kind, disabled: off ? '' : null, onclick }, words);
  /** The foot: a line, and the buttons. */
  const drawEnd = (says, bad, ...buttons) =>
    fill(foot, el('p', { class: `cmp-says${bad ? ' bad' : ''}`, role: 'status' }, says), buttons);
  /** Send what a press means, once the card may change. at: its button. well(answer): it went. */
  const send =
    (sent, well, go = (x) => ask('POST', x)) =>
    async (e) => {
      const at = e.currentTarget;
      for (const b of foot.querySelectorAll('button')) b.disabled = true;
      at.setAttribute('aria-busy', 'true');
      const r = (await may()) ? await go(sent) : { error: 'This card can’t be changed just now.' };
      if (!dialog.isConnected) return;
      if (r.ok) return well(r);
      if (r.again) return load('', r.error);
      drawFoot(r.error || LATER);
    };
  const isIn = (r) => {
    dialog.close();
    done(r);
  };
  function drawFoot(told = '') {
    foot.hidden = !now.moved;
    if (!now.moved) return fill(foot);
    const { agent } = now;
    if (agent) {
      const bad = told || agent.problem,
        change = { offer: agent.offer, reach: agent.reach };
      return drawEnd(
        bad || 'Checked for missing names, but not tried. It waits until you use it or leave it.',
        !!bad,
        button(
          'Leave it',
          'v-plain',
          send({ id: card.art, ...change }, () => load(), leave),
        ),
        button(
          'Use the agent’s',
          'v-go',
          send({ prints: now.prints, agent: { print: agent.print, ...change } }, isIn),
          !!agent.problem,
        ),
      );
    }
    const stuck = now.problem || now.hetu.sockets.some((x) => x.clash) || now.hetu.code.some((x) => x.clash);
    const says =
      told ||
      now.problem ||
      (now.nothing
        ? 'Yours stays as it is, and Hetu’s changes count as seen.'
        : `Checked for missing names, but not tried.${now.cards > 1 ? ` It changes all ${now.cards} cards with this code.` : ''}`);
    const askIt = send({ ask: true, prints: now.prints }, async () => {
      dialog.close();
      await chat(ASK);
    });
    drawEnd(
      says,
      !!(told || now.problem),
      button('Not now', 'v-plain cmp-not', () => dialog.close()),
      stuck && now.asks && chat ? button('Ask an agent', 'v-plain', askIt) : null,
      button(
        now.nothing ? 'Keep mine' : 'Use joined',
        'v-go',
        send({ picks: { ...picks }, prints: now.prints }, isIn),
        !!now.problem,
      ),
    );
  }
  /** Ask again with these picks. back: the pick that was pressed, which keeps the keyboard. */
  async function load(back = '', told = '') {
    const turn = ++asked,
      r = await ask('PUT', { picks });
    if (turn !== asked || !dialog.isConnected) return;
    if (!r.ok) {
      sum.textContent = r.error || LATER;
      sum.classList.add('bad');
      return;
    }
    now = r;
    if (r.agent) r.prints.agent = r.agent.print;
    sum.textContent = r.agent ? 'An agent joined Hetu’s changes with yours.' : sumOf(r);
    sum.classList.remove('bad');
    drawLooks();
    drawLists();
    drawFoot(told);
    if (back) lists.querySelector(`[data-pick="${back}"]`)?.focus();
  }

  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    asked++;
    Object.keys(shown).forEach(stop);
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  showWindow(dialog);
  load();
  return dialog;
}
