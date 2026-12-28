import { keyboard, PAUSES } from '../settings/safe.js';
import { icon } from '../shared/icons.js';
import { late } from '../shared/late.js';
// The Send webhook card (app 'send'): the text that comes in goes to an address outside Hetu. It runs on the server (src/agents/ai.js), which also
// keeps the address (src/cards/sends.js): it goes in here once, and after that only its host and its last letters come back. This only draws
// the card; ai.js, which it's a part of, knows how far each card is and lends it the rest.

const FORMS = [
  ['text', 'Text'],
  ['json', 'JSON, as it comes in'],
  ['plain', 'Plain text'],
];
const ABOUT = {
  text: 'What comes in goes as one text, the way Slack, Discord and most others take it.',
  json: 'What comes in has to be JSON, and goes as it is. Whoever writes it, an AI too, can then set anything the other side takes.',
  plain: 'What comes in goes as it is, without anything around it.',
};
const WHY = {
  outside: 'Text from outside Hetu can reach this card, so each one waits for your yes.',
  others: 'What reaches this card can change without you, so each one waits for your yes.',
  '': 'After a yes it sends there by itself, until something that leads to it changes.',
};

/** A text exactly as it goes out: no links or bold drawn from it, and signs that would hide or turn words around shown by their number. */
export const exact = (text) =>
  text.replace(/(?!\u200d)\p{Cf}/gu, (c) => `[U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]`);

/** h: the desk's helpers. x: what ai.js lends, { call, cards, pane, boardId, start, refresh, add, tell, when, ended }. */
export function makeSend(h, x) {
  const { el, fill, iconButton } = h,
    { call, cards } = x;

  function view(p) {
    const put = (method, body) => call(`/cards/${p.id}/address`, method, { board: x.boardId(), ...body });
    const key = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        save();
      }
      if (e.key === 'Escape' && v.to) edit(false);
    };
    const typed = el('input', {
      type: 'text',
      'data-secret': '',
      maxlength: '2000',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      placeholder: 'https://hooks.example.com/…',
      onkeydown: key,
      oninput: () => {
        v.trouble = '';
        v.refresh();
      },
    });
    const keep = el('button', { type: 'button', class: 'card-go', onclick: save }, 'Save'),
      leave = el('button', { type: 'button', onclick: () => edit(false) }, 'Cancel');
    const pauses = el('p', { class: 'send-why', tabindex: '-1' }, PAUSES),
      field = el('label', { class: 'card-field' }, el('span', {}, 'Address'), typed);
    const host = el('b'),
      ends = el('small'),
      place = el(
        'div',
        { class: 'send-to' },
        el('span', {}, host, ends),
        iconButton('pencil', 'Change the address', () => edit(true), { 'data-set': '' }),
      );
    const out = el('div', { class: 'ai-out' }),
      said = el('span', { class: 'card-said', role: 'status' });
    const form = el(
        'select',
        {
          onchange: async () => {
            const r = await put('PUT', { form: form.value });
            v.trouble = r.ok ? '' : r.error;
            await x.refresh();
            v.refresh();
          },
        },
        FORMS.map(([k, t]) => el('option', { value: k }, t)),
      ),
      about = el('small');
    const drop = el(
      'button',
      {
        type: 'button',
        'data-set': '',
        title: 'The card forgets it, and sends nothing until it has another',
        onclick: async () => {
          const r = await put('DELETE');
          v.trouble = r.ok ? '' : r.error;
          more.hidden = true;
          await x.refresh();
          v.refresh();
        },
      },
      'Remove address',
    );
    const more = el('div', { class: 'card-more', hidden: true }, el('label', {}, 'Send as ', form), drop, about);
    const tune = iconButton(
      'tune',
      'More settings',
      () => {
        more.hidden = !more.hidden;
        tune.setAttribute('aria-expanded', String(!more.hidden));
      },
      { 'aria-expanded': 'false' },
    );
    // A press sends something out, so it says so in words.
    const go = el(
      'button',
      {
        type: 'button',
        class: 'card-go',
        onclick: async () => {
          if ((cards.get(p.id)?.state || 'idle') !== 'idle') {
            const r = await call('/stop', 'POST', { board: x.boardId(), card: p.id });
            v.trouble = r.ok ? '' : r.error || 'It didn’t stop. Try again.';
            return x.refresh();
          }
          if (v.starting) return;
          v.trouble = '';
          v.starting = true;
          v.refresh();
          v.trouble = await x.start(p.id);
          v.starting = false;
          v.refresh();
        },
      },
      'Send',
    );
    // The question's buttons are in the bar, where they're in reach however long the text is.
    const yes = el(
        'button',
        { type: 'button', class: 'card-go send-yes', onclick: (e) => late(() => decide(true), v.askedAt)(e) },
        icon('check'),
        'Yes',
      ),
      no = el(
        'button',
        { type: 'button', class: 'send-yes', onclick: (e) => late(() => decide(false), v.askedAt)(e) },
        icon('close'),
        'No',
      );
    const look = el('div', { class: 'card-look text' }, pauses, field, place, out);
    const v = {
      id: p.id,
      to: null,
      editing: false,
      busy: false,
      trouble: '',
      shown: null,
      root: el(
        'div',
        { class: 'card-root' },
        look,
        more,
        el('div', { class: 'card-bar' }, go, keep, yes, no, leave, tune, said),
      ),
    };

    function edit(on) {
      v.editing = on;
      v.trouble = '';
      typed.value = '';
      v.refresh();
      if (on) (pauses.hidden ? typed : pauses).focus({ preventScroll: true });
    }
    async function save() {
      if (v.busy || !typed.value.trim()) return;
      v.busy = true;
      v.refresh();
      const r = await put('PUT', { address: typed.value });
      v.busy = false;
      v.trouble = r.ok ? '' : r.error || 'Not saved. Try again.';
      if (r.ok) {
        typed.value = '';
        v.editing = false;
        await x.refresh();
      }
      v.refresh();
    }
    /** Answer the question that shows. */
    async function decide(ok) {
      const a = v.asks;
      if (!a || v.busy) return;
      v.busy = true;
      v.refresh();
      const r = await x.decided({ board: x.boardId(), card: p.id, chain: a.chain, yes: ok, n: a.n });
      v.trouble = r.ok ? '' : r.error || 'That didn’t go through. Try again.';
      await x.refresh();
      v.busy = false;
      v.refresh();
    }
    const words = (text) => el('p', { class: 'send-text' }, exact(text));
    /** The text that waits, with what a yes means. */
    const asked = (a) => [
      el(
        'p',
        { class: 'send-why' },
        el('b', {}, `Send this${a.to ? ` to ${a.to}` : ''}?`),
        ` ${WHY[a.each] ?? WHY['']}`,
      ),
      a.text ? words(a.text) : el('p', { class: 'card-empty' }, 'No text, only the signal.'),
    ];

    // Words below the edge of the card are part of what's said yes to, so the card says when there are any.
    const below = () => [out, look].some((x) => x.scrollHeight - x.clientHeight - x.scrollTop > 4);
    const again = () => {
      if (v.asks) v.refresh();
    };
    for (const x of [out, look]) x.addEventListener('scroll', again, { passive: true });
    new ResizeObserver(again).observe(look);

    v.refresh = () => {
      const c = cards.get(p.id),
        asking = c?.asking || [],
        state = v.starting ? 'waiting' : c?.state || 'idle';
      x.ended(v, c);
      v.to = c?.to || null;
      const writing = !!c && (!v.to || v.editing);
      const before = v.asks;
      v.asks = writing ? null : asking[0] || null;
      if (v.asks && (v.asks.chain !== before?.chain || v.asks.n !== before.n)) v.askedAt = performance.now();
      field.hidden = keep.hidden = !writing;
      pauses.hidden = !writing || !keyboard.pauses();
      place.hidden = !v.to || writing;
      leave.hidden = !v.to || !writing;
      yes.hidden = no.hidden = !v.asks;
      tune.hidden = !v.to || writing;
      if (tune.hidden) more.hidden = true;
      tune.setAttribute('aria-expanded', String(!more.hidden));
      keep.disabled = v.busy || !typed.value.trim();
      yes.disabled = no.disabled = !!v.busy;
      go.hidden = !v.to || writing || !!v.asks;
      go.textContent = state === 'idle' ? 'Send' : 'Stop';
      if (v.to) {
        host.textContent = v.to.host;
        ends.textContent = v.to.ends ? `…${v.to.ends}` : '';
        if (document.activeElement !== form) form.value = v.to.form;
        about.textContent = ABOUT[v.to.form] || '';
      }
      v.root.closest('.pane')?.classList.toggle('asking', asking.length > 0);
      v.root.closest('.pane')?.classList.toggle('working', state === 'running');
      const now = JSON.stringify([asking, c?.answer, c?.answeredAt, writing]);
      if (now !== v.shown) {
        v.shown = now;
        fill(
          out,
          v.asks
            ? asked(v.asks)
            : writing
              ? el(
                  'p',
                  { class: 'send-why' },
                  v.to
                    ? 'The new address takes the old one’s place, and the card asks you again before it sends there.'
                    : 'Paste the address the other service gave you. It’s kept like a key: only you can set it, and it isn’t shown again.',
                )
              : c?.answeredAt
                ? c.answer
                  ? words(c.answer)
                  : el('p', { class: 'card-empty' }, 'It sent only the signal.')
                : el('p', { class: 'card-empty' }, 'Nothing sent yet. It asks you before the first time.'),
        );
      }
      const bad = v.trouble || (state === 'idle' && !asking.length && c?.problem) || '';
      x.tell(
        v.root,
        bad ||
          (state === 'running'
            ? 'Sending…'
            : state === 'waiting'
              ? 'Waiting its turn…'
              : writing
                ? ''
                : asking.length
                  ? [below() ? 'More below' : '', asking.length > 1 ? `1 of ${asking.length}` : '']
                      .filter(Boolean)
                      .join(', ') || 'Waiting for you'
                  : c?.answeredAt
                    ? `Taken, ${x.when(c.answeredAt)}`
                    : ''),
        !!bad,
      );
    };
    return x.add(v);
  }
  return { view };
}
