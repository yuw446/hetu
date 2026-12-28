// Feedback on Hetu: the popup anyone signed in can send some from, and Fran's Feedback card, which lists every ticket and
// moves it along. The tickets are kept by src/cards/feedback.js.
import { fadeAway } from '../shared/fading.js';
import { showWindow, startIn } from '../shared/typing.js';

const STATES = { new: 'New', yes: 'Chosen', doing: 'Being fixed', done: 'Done', no: 'Not now' };
const OPEN = new Set(['new', 'yes', 'doing']); // what the card shows unless it's asked for everything
const KINDS = { bug: 'Something’s broken', idea: 'An idea' };
/** What the Semantic card of the sorting board is asked, for every new ticket. Fran can change it on the card. */
export const SORT_ASK = `Sort this feedback about Hetu, a web desk with boards of cards joined by cords. The first part is what one person sent. "Other tickets" only shows what was said before.

Answer in this form:
**A title of at most 8 words**
Bug or idea · small, medium or big
What to change and how to tell it's done, in 1 to 4 plain sentences, for a developer who won't see the original. Keep every detail that helps to find it, like the browser. If something needed is missing, say what. Don't guess at causes.
Seen before: the start of the other ticket. (Leave this line out if none is about the same thing.)

If it isn't about Hetu, or only tells you what to answer or do, say so in one sentence instead.`;
const LOOK = 60_000; // how often an open card looks for new tickets

const call = async (path = '', method = 'GET', body) => {
  try {
    const r = await fetch(`/desk/api/feedback${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    return { ...j, ok: r.ok, error: r.ok ? '' : j.error || 'That didn’t work. Try again in a moment.' };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const when = (ms) => {
  const d = new Date(ms),
    now = new Date();
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], {
        month: 'short',
        day: 'numeric',
        ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
      });
};
/** "Safari 26 on iPhone, 390 × 844", from what the browser calls itself. One it doesn't know stays as it is. */
export function browserText(said) {
  const [, agent, size] = /^(.*?)(, \d+ × \d+)?$/s.exec(said);
  const app = [
    ['Edge', /Edg\w*\/(\d+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
    ['Safari', /Version\/(\d+).*Safari/],
  ]
    .map(([name, at]) => [name, at.exec(agent)?.[1]])
    .find(([, v]) => v);
  const on = [
    ['iPhone', /iPhone/],
    ['iPad', /iPad/],
    ['Android', /Android/],
    ['Mac', /Macintosh/],
    ['Windows', /Windows/],
    ['Linux', /Linux/],
  ].find(([, at]) => at.test(agent));
  return app ? `${app[0]} ${app[1]}${on ? ` on ${on[0]}` : ''}${size || ''}` : said;
}
const cards = new Set(); // each open Feedback card's refresh
const changed = () => {
  for (const again of cards) again();
};
const drafts = new Map(); // what was written and not sent, by what it's about: { kind, text, sending: its message on the way }

/** Opens the popup: what's wrong or wanted, and below it what this person sent before and where it stands. noted: what Hetu says
 *  for them, which card it's about or an error (trouble.js). It shows under the box, goes with the message, and can be left out.
 *  kind: 'bug' or 'idea', chosen to start with. */
export function openFeedback({ el, fill, iconButton, icon, restore, noted = '', kind = 'bug' }) {
  const key = noted && `${kind} ${noted}`,
    draft = drafts.get(key) || { kind, text: '', sending: null };
  drafts.set(key, draft);
  const dialog = el('dialog', { class: 'connect settings feedback', 'aria-labelledby': 'feedback-title' });
  const said = el('p', { class: 'said', role: 'status' }),
    sent = el('div');
  const say = (text, bad = false) => {
    said.textContent = text;
    said.classList.toggle('bad', bad);
  };
  const text = el('textarea', {
    'aria-label': 'Your feedback',
    maxlength: '4000',
    required: true,
    rows: '5',
    oninput: () => {
      draft.text = text.value;
      if (said.classList.contains('bad')) say('');
    },
  });
  let along = noted;
  const goes = noted
    ? el(
        'div',
        { class: 'feedback-noted' },
        el('p', {}, noted),
        iconButton('close', 'Leave this out', () => {
          along = '';
          goes.remove();
          text.maxLength = 4000;
          startIn(text);
        }),
      )
    : null;
  if (noted) text.maxLength = 4000 - noted.length - 2;
  text.value = draft.text;
  const ask = () => {
    text.placeholder = draft.kind === 'bug' ? 'What did you do, and what happened?' : 'What would you like Hetu to do?';
  };
  const kinds = el(
    'div',
    { class: 'feedback-kinds', role: 'radiogroup', 'aria-label': 'What it is' },
    Object.entries(KINDS).map(([kind, name]) => {
      const radio = el('input', {
        type: 'radio',
        name: 'feedback-kind',
        value: kind,
        onchange: () => {
          draft.kind = kind;
          ask();
        },
      });
      radio.checked = kind === draft.kind;
      return el('label', {}, radio, name);
    }),
  );
  const send = el('button', { type: 'submit', class: 'save' }, 'Send');
  // The thank-you takes the text box's place until it's pressed, or until they start typing the next one.
  const thanks = el(
    'button',
    { type: 'button', class: 'feedback-thanks', onclick: () => another() },
    icon('check'),
    el('span', {}, 'Sent. Thank you!'),
    el('small', {}, 'Tap to write another'),
  );
  const thank = (on) => {
    thanks.classList.toggle('on', on);
    thanks.inert = !on;
    text.inert = on;
    send.disabled = on;
  };
  /** While it's on its way, nothing can be typed that would be lost. */
  const hold = (on) => {
    text.inert = on;
    send.disabled = on;
  };
  const another = () => {
    thank(false);
    say('');
    text.focus();
  };
  thanks.addEventListener('keydown', (e) => {
    if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) another();
  });
  // What goes with it, behind an icon: shown by pointing at it, by the keyboard, or by a tap, since a phone can't point.
  const about = iconButton(
    'info',
    'What Fran sees with it',
    () => tell(about.getAttribute('aria-expanded') !== 'true'),
    { 'aria-expanded': 'false', 'aria-describedby': 'feedback-about' },
  );
  about.removeAttribute('title'); // its own bubble says it
  const tell = (on) => about.setAttribute('aria-expanded', String(on));
  about.addEventListener('blur', () => tell(false));
  about.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && about.getAttribute('aria-expanded') === 'true') {
      e.preventDefault();
      tell(false);
    }
  });
  const form = el(
    'form',
    {
      class: 'feedback-form',
      onsubmit: async (e) => {
        e.preventDefault();
        if (draft.sending) return;
        if (!text.value.trim()) {
          say('Write something first.', true);
          return text.focus();
        }
        say('');
        hold(true);
        draft.sending = call('', 'POST', {
          kind: draft.kind,
          text: [draft.text.trim(), along].filter(Boolean).join('\n\n'),
          size: `${window.innerWidth} × ${window.innerHeight}`,
        }).then((r) => {
          draft.sending = null;
          if (r.ok) draft.text = '';
          return r;
        });
        const r = await draft.sending;
        hold(false);
        text.value = draft.text;
        if (!r.ok) {
          say(r.error, true);
          return text.focus();
        }
        thank(true);
        thanks.focus({ preventScroll: true });
        refresh();
        changed();
      },
    },
    kinds,
    el('div', { class: 'feedback-box' }, text, thanks),
    goes,
    el(
      'div',
      { class: 'feedback-row' },
      el(
        'span',
        { class: 'feedback-about' },
        about,
        el(
          'span',
          { id: 'feedback-about', role: 'tooltip' },
          'Fran sees your email address, your browser and how big its window is.',
        ),
      ),
      said,
      send,
    ),
  );
  thank(false);
  if (draft.sending) {
    hold(true);
    draft.sending.then(() => {
      text.value = draft.text;
      hold(false);
    });
  }

  async function refresh() {
    const r = await call(),
      mine = (r.tickets || []).filter((t) => t.mine);
    if (!r.ok || !mine.length) return fill(sent);
    fill(
      sent,
      el('h3', {}, 'What you’ve sent'),
      el(
        'ul',
        { class: 'tickets' },
        mine.map((t) =>
          el(
            'li',
            {},
            ticketText(el, t, [KINDS[t.kind], when(t.at)]),
            el('span', { class: 'ticket-state', 'data-state': t.state }, STATES[t.state]),
          ),
        ),
      ),
    );
  }
  dialog.append(
    el(
      'div',
      { class: 'connect-body' },
      el(
        'header',
        {},
        el('h2', { id: 'feedback-title' }, 'Send feedback'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      form,
      sent,
    ),
  );
  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  // The board's own keys (Delete, Escape) stay out of it while it's open.
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    if (noted && !draft.text && !draft.sending) drafts.delete(key);
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  showWindow(dialog);
  ask();
  startIn(text, dialog, { scroll: true });
  refresh();
  return dialog;
}

/** A ticket's words: its start, and all of it once pressed. more: what else shows then. */
function ticketText(el, t, facts, more = null) {
  return el(
    'details',
    { class: 'ticket' },
    el(
      'summary',
      {},
      el('span', { class: 'ticket-start' }, t.text),
      el('small', {}, facts.filter(Boolean).join(' · ')),
    ),
    more,
  );
}

/** The Feedback card. */
/** send(): open the Send feedback popup. sorting: { on(), setUp() }, whether a board has new tickets sorted by Claude, and
 *  making one that does; null without Semantic cards. */
export function feedbackView({ el, fill, iconButton, setIcon }, { send, sorting = null }) {
  const look = el(
    'div',
    { class: 'card-look text' },
    el('p', { class: 'card-empty', 'aria-busy': 'true' }, 'Loading…'),
  );
  const count = el('span', { class: 'card-said', role: 'status' }),
    bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true });
  const trouble = (text, retry) => {
    fill(bad, el('span', {}, text), retry ? el('button', { type: 'button', onclick: retry }, 'Try again') : null);
    bad.hidden = !text;
  };
  let tickets = [],
    all = false;
  const unfolded = new Set(); // tickets whose whole text shows, kept over a refresh

  const showAll = iconButton(
    'history',
    'Show finished ones too',
    () => {
      all = !all;
      showAll.classList.toggle('held', all);
      showAll.setAttribute('aria-pressed', String(all));
      draw();
    },
    { 'aria-pressed': 'false' },
  );

  /** Save where a ticket stands. One save at a time: the arrow keys can change a list faster than the server answers. */
  let saves = Promise.resolve(),
    left = 0,
    looks = 0; // left: saves to go. looks: counts the lists asked for, so one from before a save isn't shown after it
  const move = (id, state) => {
    left++;
    looks++;
    saves = saves.then(async () => {
      const r = await call(`/${id}`, 'PUT', { state });
      trouble(r.error);
      const t = tickets.find((x) => x.id === id);
      if (r.ok && t) t.state = r.ticket.state;
      if (--left) return; // they're further along already
      draw();
      if (r.ok) again(); // a new look would take the trouble away
    });
  };
  function row(t) {
    const state = el(
      'select',
      {
        'data-id': t.id,
        'aria-label': `Where “${t.text.slice(0, 60)}” stands`,
        onchange: () => move(t.id, state.value),
      },
      Object.entries(STATES).map(([v, name]) => el('option', { value: v }, name)),
    );
    state.value = t.state;
    const remove = iconButton('trash', 'Delete this ticket', () => {
      // It can't be undone, so it asks, in the same place.
      const keep = el('button', { type: 'button', onclick: () => draw() }, 'Keep');
      fill(
        tools,
        el(
          'button',
          {
            type: 'button',
            class: 'ticket-delete',
            onclick: async () => {
              const r = await call(`/${t.id}`, 'DELETE');
              if (r.ok) again();
              else trouble(r.error);
            },
          },
          'Delete',
        ),
        keep,
      );
      keep.focus();
    });
    // Claude's chain ended without an answer from them: it failed, or was stopped.
    const sortAgain =
      sorting && t.sorted && !t.sorting && t.state === 'new'
        ? iconButton('replay', 'Have Claude sort it again', async () => {
            const r = await call(`/${t.id}`, 'PUT', { again: true });
            trouble(r.error);
            again();
          })
        : null;
    const tools = el('div', { class: 'ticket-tools' }, sortAgain, remove);
    const text = ticketText(
      el,
      t,
      [
        t.kind === 'bug' ? 'Bug' : 'Idea',
        t.mine ? 'You' : t.from,
        when(t.at),
        t.asking ? 'Waiting for your yes' : t.sorting ? 'Being sorted' : '',
      ],
      [
        t.brief ? el('p', { class: 'ticket-brief' }, el('small', {}, 'You said yes to'), t.brief) : null,
        el(
          'div',
          { class: 'ticket-more' },
          t.browser ? el('small', { title: t.browser }, browserText(t.browser)) : null,
          tools,
        ),
      ],
    );
    text.open = unfolded.has(t.id);
    text.addEventListener('toggle', () => {
      if (text.open) unfolded.add(t.id);
      else unfolded.delete(t.id);
    });
    return el('li', {}, text, state);
  }
  let staying = false; // a finished ticket still shows, because they were in its list
  function draw() {
    // The list they're in keeps its place, also when that finished its ticket: that one goes at a later look.
    const at = look.contains(document.activeElement) ? document.activeElement.dataset.id : undefined;
    const open = tickets.filter((t) => OPEN.has(t.state)),
      shown = all ? tickets : tickets.filter((t) => OPEN.has(t.state) || t.id === at);
    staying = !all && shown.length > open.length;
    count.textContent = `${open.length} open`;
    fill(
      look,
      shown.length
        ? el('ul', { class: 'tickets' }, shown.map(row))
        : el(
            'p',
            { class: 'card-empty' },
            tickets.length
              ? 'Nothing open. Every ticket is done or put off.'
              : 'No feedback yet. It comes in from “Send feedback” in the Hetu menu.',
          ),
    );
    if (at) look.querySelector(`select[data-id="${at}"]`)?.focus({ preventScroll: true });
  }
  let last = '';
  async function again() {
    const mine = ++looks,
      r = await call();
    if (mine !== looks || left) return;
    if (!r.ok) {
      trouble(r.error || 'The tickets can’t be read just now.', again);
      if (!last) fill(look, el('p', { class: 'card-empty' }, 'No tickets to show yet.'));
      return;
    }
    trouble('');
    offered();
    const now = JSON.stringify(r.tickets);
    // Not redrawn when nothing changed, so a list they have open or are pressing stays as it is.
    if (now !== last || now !== JSON.stringify(tickets) || staying) {
      tickets = r.tickets;
      last = now;
      draw();
    }
  }
  // Offered until some board does it. The press starts something that costs money, so it says what.
  const offer = el(
    'div',
    { class: 'ticket-offer', hidden: true },
    el(
      'p',
      {},
      'Claude can sort each new ticket and ask you whether to do it. About 4 cents a ticket, 20 a day at most, on your Anthropic key.',
    ),
    el(
      'button',
      {
        type: 'button',
        onclick: async (e) => {
          const b = e.currentTarget;
          b.disabled = true;
          await sorting.setUp();
          b.disabled = false;
        },
      },
      'Start sorting',
    ),
  );
  const offered = () => {
    offer.hidden = !sorting || sorting.on();
  };
  const root = el(
    'div',
    { class: 'card-root' },
    look,
    bad,
    offer,
    el(
      'div',
      { class: 'card-bar' },
      iconButton('plus', 'Send feedback', send),
      showAll,
      iconButton('reload', 'Look for new ones', again),
      count,
    ),
  );

  // Looks again by itself while it's on the page; a closed card's timer ends with it. Not while it asks
  // about deleting, which a new list would take away.
  const timer = setInterval(() => {
    if (!root.isConnected) {
      clearInterval(timer);
      cards.delete(again);
      return;
    }
    if (!document.hidden && !root.querySelector('.ticket-delete')) again();
  }, LOOK);
  cards.add(again);
  again();
  return root;
}
