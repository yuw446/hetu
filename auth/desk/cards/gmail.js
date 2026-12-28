// The Gmail card (app 'gmail'): one email for each guest, with their name and their own link in it, put into the owner's Gmail as drafts.
// Hetu never sends them: the owner reads and sends each from Gmail. src/cards/gmail.js keeps the connection and makes the drafts, of
// exactly the emails this card showed at the press.
import { api } from '../shared/api.js';
import { AT_ONCE, FIELDS, mailsOf, rowGuests, signOf, typedGuests } from './gmail-rules.js';
import { startIn } from '../shared/typing.js';

const SAYS = { made: 'Draft made', gone: 'Sent or deleted', unsure: 'Look in Gmail' };

/** pane(id): the card as it is now. flush(): save the board. pluggedIn(id, inlet): whether something is plugged in there. */
export function makeGmail({ el, fill, icon, iconButton }, { pane, flush, pluggedIn }) {
  const views = new Map(),
    brought = new Map();
  async function call(what, method = 'GET', body) {
    try {
      const r = await api(`/desk/api/gmail${what}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(150_000),
      });
      return {
        error: 'That didn’t work. Try again in a moment.',
        ...(await r.json().catch(() => ({}))),
        ok: r.ok,
        code: r.status,
      };
    } catch {
      return { ok: false, code: 0, error: 'Hetu can’t be reached just now. Try again in a moment.' };
    }
  }

  function view(p) {
    let s = null,
      open = null,
      trouble = '',
      saving = 0,
      busy = false,
      sure = false,
      timer = 0,
      chosen = '',
      drawn = '';
    const own = (k, tag, props) =>
      el(tag, {
        maxlength: String(FIELDS[k]),
        ...props,
        onkeydown: (e) => e.stopPropagation(),
        oninput: (e) => {
          if (!s) return;
          s.doc[k] = e.target.value;
          trouble = '';
          clearTimeout(saving);
          saving = setTimeout(save, 700);
          draw();
        },
      });
    const fields = {
      subject: own('subject', 'input', {}),
      words: own('words', 'textarea', { rows: '8' }),
      guests: own('guests', 'textarea', { rows: '3', placeholder: 'Bao bao@example.com' }),
    };
    const wordsName = el('span'),
      hint = el('small', {}, '{name} and {link} become each guest’s own.'),
      guestsRow = el('label', { class: 'card-field' }, el('span', {}, 'Guests, one to a line'), fields.guests);
    const off = el('button', { type: 'button', onclick: disconnect }),
      whose = el('div', { class: 'gmail-whose', hidden: true }, el('small'), off);
    const page = el(
      'div',
      { class: 'card-page' },
      el('label', { class: 'card-field' }, el('span', {}, 'Subject'), fields.subject),
      el('label', { class: 'card-field' }, wordsName, fields.words, hint),
      guestsRow,
      whose,
    );
    const tab = el(
      'button',
      {
        type: 'button',
        class: 'card-tab',
        onclick: () => {
          open = page.hidden;
          draw();
          if (open) startIn(fields.subject);
        },
      },
      el('span', {}, 'Email'),
    );
    const list = el('ul', { class: 'card-list gmail-guests' }),
      letter = el('div', { class: 'gmail-letter' }),
      empty = el('p', { class: 'card-empty' }),
      look = el('div', { class: 'card-look text' }, empty, list, letter);
    const link = el('button', { type: 'button', class: 'card-go', onclick: connect }, 'Connect Gmail'),
      go = el('button', { type: 'button', class: 'card-go', onclick: make }),
      said = el('span', { class: 'card-said', role: 'status' });
    const see = iconButton('open', 'Open the drafts in Gmail', () =>
      window.open(
        `https://mail.google.com/mail/?authuser=${encodeURIComponent(s.account)}#drafts`,
        '_blank',
        'noopener',
      ),
    );
    const bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true }),
      over = el(
        'p',
        { class: 'card-said', hidden: true },
        'Updating replaces anything you changed in those drafts in Gmail.',
      ),
      root = el(
        'div',
        { class: 'card-root gmail-card' },
        el('div', { class: 'card-pages' }, tab, page, look),
        over,
        bad,
        el('div', { class: 'card-bar' }, go, link, see, said),
      );

    const text = () => (pluggedIn(p.id, 'text') ? brought.get(p.id)?.text || '' : s.doc.words);
    const mails = () =>
      mailsOf({
        subject: s.doc.subject,
        words: text(),
        guests: pluggedIn(p.id, 'guests') ? rowGuests(brought.get(p.id)?.guests || '') : typedGuests(s.doc.guests),
        links: pluggedIn(p.id, 'links') ? brought.get(p.id)?.links || '' : null,
      });
    /** What the button would do for one: 'new', 'change' or ''. */
    const todo = (m) => {
      const d = s.drafts[m.key];
      return m.no ? '' : !d ? 'new' : d.state === 'made' && d.sign !== signOf(m) ? 'change' : '';
    };
    const says = (m) => m.no || (todo(m) === 'change' ? 'Not updated yet' : SAYS[s.drafts[m.key]?.state] || m.to);

    async function save() {
      clearTimeout(saving);
      saving = 0;
      const doc = { ...s.doc };
      let r = await call(`/cards/${p.id}`, 'PUT', doc);
      if (r.code === 404) {
        await flush();
        r = await call(`/cards/${p.id}`, 'PUT', doc);
      } // a card just put on the board
      if (!r.ok) {
        trouble = `Not saved: ${r.error}`;
        draw();
      }
      return r.ok;
    }
    const take = (r) => {
      s = { ...r, doc: saving && s ? s.doc : r.doc };
    };
    async function connect() {
      busy = true;
      trouble = '';
      draw();
      if (saving) await save();
      await flush();
      const r = await call('/connect', 'POST', {});
      busy = false;
      if (r.ok) {
        location.href = r.go;
        return;
      }
      trouble = r.cancelled ? '' : r.error;
      draw();
    }
    async function disconnect() {
      if (!sure) {
        sure = true;
        draw();
        setTimeout(() => {
          sure = false;
          draw();
        }, 6000);
        return;
      }
      sure = false;
      busy = true;
      draw();
      const r = await call('', 'DELETE');
      busy = false;
      trouble = !r.ok
        ? r.error
        : r.ended
          ? ''
          : 'Hetu forgot it, but couldn’t tell Google. End it at myaccount.google.com/connections too.';
      await refresh();
    }
    /** A few at a time, so that the card shows how far it is. */
    async function send(all) {
      const account = s.account;
      busy = true;
      trouble = '';
      draw();
      if (saving) await save();
      await flush();
      for (let i = 0; i < all.length && !trouble; i += AT_ONCE) {
        const r = await call(`/cards/${p.id}/drafts`, 'POST', { account, mails: all.slice(i, i + AT_ONCE) });
        if (r.ok) take(r);
        trouble = r.ok ? r.trouble || '' : r.error;
        draw();
      }
      busy = false;
      await refresh();
    }
    const plainOf = ({ key, to, subject, text: t }, again) => ({
      key,
      to,
      subject,
      text: t,
      ...(again ? { again: true } : {}),
    });
    function make() {
      const all = mails()
        .filter(todo)
        .map((m) => plainOf(m));
      if (all.length && !busy) return send(all);
    }

    function drawMails(all) {
      const pick = all.find((m) => m.key === chosen) || all[0],
        key = JSON.stringify([all, s.drafts, pick?.key, busy, !!s.account]);
      if (key === drawn) return;
      drawn = key;
      const had = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      empty.hidden = !!all.length;
      empty.textContent = pluggedIn(p.id, 'guests')
        ? 'No guests with a Name and an Email column yet.'
        : 'Plug in a guest list, or type the guests under Email.';
      fill(
        list,
        all.map((m) =>
          el(
            'li',
            {},
            el(
              'button',
              {
                type: 'button',
                class: 'gmail-guest',
                'data-key': m.key,
                'aria-pressed': String(m === pick),
                onclick: () => {
                  chosen = m.key;
                  draw();
                },
              },
              el('span', {}, m.name || m.to),
              el('small', m.no ? { class: 'bad' } : {}, says(m)),
            ),
            s.account && !m.no && ['gone', 'unsure'].includes(s.drafts[m.key]?.state)
              ? iconButton('reload', `Make another draft for ${m.name || m.to}`, () => {
                  if (!busy) send([plainOf(m, true)]);
                })
              : null,
          ),
        ),
      );
      if (had)
        [...list.querySelectorAll('.gmail-guest')].find((b) => b.dataset.key === had)?.focus({ preventScroll: true });
      fill(letter, pick ? [el('b', {}, pick.subject || 'No subject'), el('p', {}, pick.text)] : []);
      letter.hidden = !pick;
    }
    function draw() {
      if (open === null && s) open = (root.clientWidth || pane(p.id)?.w || 0) >= 460;
      page.hidden = !(open ?? false);
      tab.setAttribute('aria-expanded', String(!page.hidden));
      tab.title = page.hidden ? 'Change the email' : 'Close the email';
      const brings = pluggedIn(p.id, 'text');
      wordsName.textContent = brings ? 'Message, from the card plugged in' : 'Message';
      fields.words.readOnly = brings;
      guestsRow.hidden = pluggedIn(p.id, 'guests');
      if (s) {
        for (const [k, f] of Object.entries(fields)) {
          const v = k === 'words' ? text() : s.doc[k];
          if (f.value !== v) f.value = v;
        }
        drawMails(mails());
      }
      const all = s ? mails() : [],
        n = all.filter((m) => todo(m) === 'new').length,
        c = all.filter((m) => todo(m) === 'change').length,
        not = all.filter((m) => m.no).length,
        on = !!s?.account;
      whose.hidden = !on;
      whose.firstChild.textContent = s?.account || '';
      off.textContent = sure ? 'End the connection' : 'Disconnect';
      off.disabled = busy;
      link.hidden = on || !s;
      link.disabled = busy || !s?.ready;
      go.hidden = !on;
      see.hidden = !on || !Object.keys(s.drafts).length;
      const label =
        n || !c ? `Make ${n || ''}${n ? ' ' : ''}draft${n === 1 ? '' : 's'}` : `Update ${c} draft${c === 1 ? '' : 's'}`;
      if (go.textContent !== label) go.textContent = label;
      go.disabled = busy || !(n + c);
      for (const b of [go, link])
        if (busy && !b.hidden) b.setAttribute('aria-busy', 'true');
        else b.removeAttribute('aria-busy');
      over.hidden = !on || !c || busy;
      bad.hidden = !trouble;
      bad.textContent = trouble;
      said.textContent =
        !s || trouble
          ? ''
          : !s.ready
            ? 'Gmail isn’t set up here yet'
            : !on
              ? 'You send them yourself'
              : busy
                ? 'Working on it'
                : not
                  ? `${not} can’t get one yet`
                  : n || c
                    ? 'You send them yourself'
                    : all.length
                      ? 'Ready in Gmail'
                      : '';
      link.title =
        'Google’s permission for drafts also covers sending. Hetu only ever makes and changes drafts, and disconnects after 14 days without one.';
    }
    async function refresh() {
      clearTimeout(timer);
      const r = await call(`/cards/${p.id}`);
      if (r.ok) {
        if (!busy) take(r);
      } else if (r.code === 404 && !s) {
        await flush();
        timer = setTimeout(refresh, 1500);
        return;
      } else if (!s) trouble = r.error;
      draw();
      if (root.isConnected) v.seen = true;
      if (root.isConnected || !v.seen) timer = setTimeout(tick, 30_000);
    }
    function tick() {
      if (!root.isConnected && v.seen) {
        if (views.get(p.id) === v) views.delete(p.id);
        return;
      }
      if (document.hidden) {
        timer = setTimeout(tick, 5000);
        return;
      }
      refresh();
    }
    const v = { draw, seen: false };
    views.set(p.id, v);
    draw();
    setTimeout(refresh);
    return root;
  }
  return {
    view,
    /** What comes in by the cords: text for the message, rows of guests, and rows of their links. */
    bring: (card, x) => {
      const last = (all) =>
          all
            .map((c) => c.text)
            .filter(Boolean)
            .at(-1) || '',
        now = {
          text: x.text
            .map((c) => c.text)
            .filter(Boolean)
            .join('\n\n'),
          guests: last(x.guests),
          links: last(x.links),
        };
      if (JSON.stringify(brought.get(card)) === JSON.stringify(now)) return;
      brought.set(card, now);
      views.get(card)?.draw();
    },
  };
}
