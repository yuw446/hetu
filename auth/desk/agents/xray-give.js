// Work that X-ray gives to a card's own chat (src/agents/xray-hand.js): the box under an answer where Fran sees and changes what goes along, and the
// list of what was given and how it stands. X-ray itself changes nothing. The list is Hetu's own record of those messages, so it's there again when X-ray is.

import { startIn } from '../shared/typing.js';
export const LONGEST = 1500; // characters of what was found, as in src/agents/handed.js
const EARLY = 600; // ms: a press this soon was meant for what was there before
const SHORT = /\[\[([a-z]\d{1,4}|more)\]\]/g;

/** An answer as it goes along: names in place of the short ones, and cut to what fits. name(short name) → what it's called, or ''. */
export function foundIn(text, name) {
  const t = text.replace(SHORT, (_, k) => name(k) || 'a part of it').trim();
  return t.length > LONGEST ? `${t.slice(0, LONGEST - 1).trimEnd()}…` : t;
}
/** Which cards an answer draws on: { read: its own, before: those of the talk before it, linked: whether what's linked to a card was in there }. turns: up to and with the answer's. */
export function drawsOn(turns) {
  const its = turns.at(-1),
    read = [...new Set(its.on)];
  return {
    read,
    before: [...new Set(turns.slice(0, -1).flatMap((t) => t.on))].filter((id) => !read.includes(id)),
    linked: turns.some((t) => !!t.along),
  };
}

/** How each thing X-ray gave stands: [{ wish, card, words, how }]. how: ready (a change waits), new (an answer they haven't seen), working, soon, line, away, stopped, failed, waits or done.
 *  talks: the chats as the server lists them. work(message): how Claude Code stands with it, offer(card): whether a change waits there. */
export function givenOf(talks, { work, offer }) {
  const of = (m, t, last) => {
    if (m.state === 'taken') return 'working';
    if (m.state === 'waiting') {
      const how = work(m)?.how;
      return !how
        ? 'waits'
        : { on: 'working', soon: 'soon', line: 'line', stopped: 'stopped', failed: 'failed', left: 'waits' }[how] ||
            'away';
    }
    if (last && offer(t.card)) return 'ready';
    return t.stands === 'unseen' ? 'new' : 'done';
  };
  return talks
    .flatMap((t) => {
      const mine = t.said.filter((m) => m.came?.from === 'xray');
      return mine.map((m) => ({
        wish: m.wish,
        card: t.card,
        words: m.words,
        at: m.at,
        how: of(m, t, m === mine.at(-1)),
      }));
    })
    .sort((a, b) => b.at - a.at);
}
const SAYS = {
  ready: 'A change is ready for you',
  new: 'Answered',
  working: 'Being worked on',
  soon: 'Starting',
  line: 'Waits its turn',
  away: 'Waits for your computer',
  stopped: 'Stopped',
  failed: 'Didn’t work',
  waits: 'Waits for your AI',
  done: 'Done',
};

/**
 * h: the desk's helpers. see: { card(id) → { name } or null, talks() → the chats' part of the desk (talks.js), or throws, give(body) → { id } or { error }, look(card): open its chat, menu(at, items),
 * strange(card) → whether it's from someone else, called(turn, short name) → what that's called or nothing, drawn(): draw the talk again, shut(): the box went away }.
 * Answers { under(turn, on() → its cards, upTo) → what goes under its answer, place(talk): put the box where that left room for it, shut(quietly) → whether there was a box to put away, list: its element, sync(): the list drawn again, end() }.
 */
export function makeGive({ el, fill, icon, iconButton }, see) {
  const mine = new Set(), // given while this X-ray is on: these stay in the list when they're done
    list = el('section', { class: 'xray-given', 'aria-label': 'What you gave to cards', hidden: true });
  let drawn = '',
    giving = null, // the answer that's being given to a card, with its box: { t, box }
    unwatch = null,
    over = false;

  function shut(quietly) {
    if (!giving) return false;
    giving = null;
    if (quietly) return true;
    see.drawn();
    see.shut();
    return true;
  }
  /** Under an answer: the button for the cards it's about, or room for the box, which place() puts there. upTo() → the turns of the talk up to and with this one. */
  function under(t, about, upTo) {
    if (giving?.t === t) return [el('div', { 'data-keeps': 'xray-give' })];
    const on = about();
    if (!on.length) return [];
    return [
      el(
        'button',
        {
          type: 'button',
          class: 'xray-open xray-wish',
          title:
            'Gives your question to a card’s own chat, where an AI can change that card. You see what goes along first',
          onclick: (e) => {
            const on = about();
            if (!on.length) return;
            if (on.length === 1) return start(t, on[0], upTo());
            see.menu(
              e.currentTarget,
              on.map((id) => ({ label: see.card(id).name, icon: 'chat', onSelect: () => start(t, id, upTo()) })),
            );
          },
        },
        icon('chat'),
        on.length === 1 ? `Give this to ${see.card(on[0]).name}` : 'Give this to a card',
      ),
    ];
  }
  function place(talk) {
    const room = giving && talk.querySelector('[data-keeps="xray-give"]'),
      { root } = giving?.box ?? {};
    if (room && root.parentNode !== room) room.replaceChildren(root);
  }
  function start(t, id, turns) {
    if (!see.card(id)) return;
    const draws = drawsOn(turns),
      why = draws.linked
        ? 'Only your words go along, since what’s linked to a card was in this talk.'
        : [...draws.read, ...draws.before].some(see.strange)
          ? 'Only your words go along, since a card from someone else was in this talk.'
          : '',
      named = (k) => {
        const name = see.called(t, k);
        return name ? `“${name}”` : '';
      };
    giving = {
      t,
      box: box({ to: id, ask: t.ready ? '' : t.ask, found: why ? '' : foundIn(t.text, named), draws, why }),
    };
    see.drawn();
    giving.box.root.scrollIntoView({ block: 'nearest' });
    giving.box.focus();
  }

  /** The form. to: a card's id. ask: what Fran typed, or ''. found: what goes along, or ''. draws: from drawsOn. why: why nothing goes along. */
  function box({ to, ask, found, draws, why }) {
    const x = see.card(to),
      since = performance.now(),
      press = crypto.randomUUID();
    let along = !!found;
    const words = el('textarea', {
        rows: '2',
        maxlength: '2000',
        'aria-label': 'What you want, in your words',
        placeholder: 'What do you want changed?',
      }),
      said = el('p', { class: 'chat-problem', role: 'alert', hidden: true }),
      reads = el('p', { class: 'xray-keeps' }, `It’s kept in the chat of ${x.name}.`),
      go = el('button', { type: 'button', class: 'tour-main', onclick: send }, `Give it to ${x.name}`),
      what = el('div', { class: 'xray-found' });
    words.value = ask;
    see.talks().then(
      (t) => {
        reads.textContent = `${t.reader()} It’s kept in the chat of ${x.name}.`;
      },
      () => {},
    );
    function draw() {
      const names = draws.read.map((id) => see.card(id)?.name).filter(Boolean);
      fill(
        what,
        ...(along
          ? [
              el(
                'div',
                {},
                el('b', {}, 'What X-ray found, an AI’s account'),
                iconButton('close', 'Leave it out', () => {
                  along = false;
                  draw();
                  startIn(words);
                }),
              ),
              el('p', { tabindex: '0' }, found),
              names.length ? el('small', {}, `About ${names.join(', ')}`) : null,
            ]
          : [el('small', {}, why || 'Only your words go along.')]),
      );
    }
    async function send() {
      if (performance.now() - since < EARLY || go.disabled) return;
      if (!words.value.trim()) return words.focus();
      go.disabled = true;
      go.setAttribute('aria-busy', 'true');
      said.hidden = true;
      const r = await see.give({ to, words: words.value.trim(), found: along ? found : '', ...draws, press });
      if (r.error) {
        go.disabled = false;
        go.removeAttribute('aria-busy');
        said.textContent = r.error;
        said.hidden = false;
        return;
      }
      mine.add(r.id);
      shut();
      see.talks().then(
        (x) => x.refresh(),
        () => {},
      );
    }
    draw();
    const form = el(
      'section',
      { class: 'xray-give', 'aria-label': `Give this to ${x.name}` },
      el('h3', {}, icon('chat'), el('span', {}, `Give this to ${x.name}`)),
      words,
      what,
      reads,
      said,
      el(
        'div',
        { class: 'xray-steps' },
        go,
        el('button', { type: 'button', class: 'tour-word', onclick: () => shut() }, 'Cancel'),
      ),
    );
    return { root: form, focus: () => startIn(words, form) };
  }

  async function sync() {
    let all;
    try {
      all = (await see.talks()).given();
    } catch {
      return;
    }
    if (over) return;
    const rows = all.filter((g) => see.card(g.card) && (g.how !== 'done' || mine.has(g.wish))),
      now = JSON.stringify(rows.map((g) => [g.wish, g.how, see.card(g.card).name]));
    if (now === drawn) return;
    drawn = now;
    list.hidden = !rows.length;
    fill(
      list,
      el('h3', {}, 'Given to cards'),
      el(
        'ul',
        { tabindex: '0', 'aria-live': 'polite' },
        rows.map((g) =>
          el(
            'li',
            { class: `is-${g.how}` },
            el('span', { title: g.words }, el('b', {}, see.card(g.card).name), el('small', {}, SAYS[g.how])),
            el(
              'button',
              {
                type: 'button',
                class: 'xray-open',
                title: 'Opens its chat. X-ray turns off, and this talk goes',
                onclick: () => see.look(g.card),
              },
              g.how === 'ready' ? 'Look' : 'Open',
            ),
          ),
        ),
      ),
    );
  }
  see.talks().then(
    (t) => {
      if (over) return;
      unwatch = t.watch(sync);
      sync();
    },
    () => {},
  );
  return {
    under,
    place,
    shut,
    list,
    sync,
    end: () => {
      over = true;
      unwatch?.();
    },
  };
}
