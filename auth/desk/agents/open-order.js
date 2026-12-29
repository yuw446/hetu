// The panel of a work order that waits: its words, what people and agents say about it, and Start. A comment starts nothing (src/agents/order-notes.js).
// It's the same one for the owner's (wishes.js) and for one that an agent added (spots.js). Once it's started, planted-panel.js shows its chat.
import { ago } from './ais.js';
import { when } from './chat-bits.js';
import { late } from '../shared/late.js';
import { saidList } from './order-said.js';
import { SAYS } from './order-words.js';

const MAX = 2000,
  MAX_NOTE = 1000,
  COMMENTS = '/desk/api/wishes/comments';

/** desk: { find(id): one that waits, call(method, body, path), start(body): both answer what's wrong or '', starts(w): { can, line }, frame(at, title, tools, body, first): the panel,
 *  near(place), close(), face(conn), saved(), drafts }. Answers { open(id, at), show(): they may have changed }. */
export function makeOpenOrder({ el, fill, icon, iconButton }, desk) {
  let open = null; // { root, draw }
  function put(id, at) {
    const w = desk.find(id);
    if (!w) return;
    const theirs = !!w.by,
      press = crypto.randomUUID(), // one panel starts it once, however often it's sent
      drawn = performance.now(),
      said = el('p', { class: 'said', role: 'status' }),
      words = el('div', { class: `order-words${theirs ? ' theirs' : ''}` }),
      list = el('ul', { class: 'order-notes', 'aria-label': 'Comments' }),
      draft = `comment ${id}`;
    const tell = (text, bad = !!text) => {
      said.textContent = text;
      said.classList.toggle('bad', bad);
    };
    /** One press of a button, which rests until it's answered. */
    const run = async (button, does) => {
      button.disabled = true;
      tell('');
      const no = await does();
      button.disabled = false;
      tell(no || '');
      return !no;
    };

    // ---------- its words ----------
    let editing = false,
      shown = '',
      stamp = ''; // stands for the words as they show here
    const edit = theirs
      ? null
      : iconButton('pencil', SAYS.edit, () => {
          editing = !editing;
          shown = '';
          draw();
          words.querySelector('textarea')?.focus();
        });
    function drawWords(now) {
      const text = now.by ? now.words : now.text,
        read = now.read ? `${desk.face(now.read.conn)?.name || 'An AI'} read it ${ago(now.read.at, Date.now())}` : '',
        key = JSON.stringify([text, editing, read]);
      if (key === shown || (editing && words.querySelector('textarea'))) return;
      shown = key;
      stamp = now.stamp;
      if (!editing) {
        const who = now.by ? desk.face(now.by) : null;
        return fill(
          words,
          el('p', { class: 'wish-text' }, text),
          el(
            'p',
            { class: 'order-who' },
            icon(now.by ? who?.icon || 'spark' : 'person'),
            el('b', {}, now.by ? who?.name || 'An AI' : 'You'),
            el('time', {}, when(now.at)),
            read ? el('span', {}, read) : null,
          ),
        );
      }
      const field = el('textarea', { rows: '4', maxlength: String(MAX), 'aria-label': SAYS.field });
      field.value = text;
      const done = () => {
          editing = false;
          shown = '';
          draw();
        },
        save = el(
          'button',
          {
            type: 'button',
            onclick: async () => {
              if (!field.value.trim()) return tell('Write something first.');
              if (await run(save, () => desk.call('PUT', { id, text: field.value }))) done();
            },
          },
          SAYS.save,
        );
      fill(
        words,
        field,
        el('div', { class: 'wish-row' }, el('button', { type: 'button', onclick: done }, SAYS.cancel), save),
      );
    }

    // ---------- the comments ----------
    const field = el('textarea', {
        rows: '1',
        maxlength: String(MAX_NOTE),
        'aria-label': SAYS.comment,
        placeholder: SAYS.comment,
        oninput: () => {
          desk.drafts.set(draft, field.value);
          tell('');
        },
        onkeydown: (e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
          e.preventDefault();
          send.click();
        },
      }),
      send = iconButton('send', SAYS.send, async () => {
        const text = field.value.trim();
        if (!text) return field.focus();
        if (!(await run(send, () => desk.call('POST', { item: id, words: text }, COMMENTS)))) return;
        if (field.value.trim() === text) field.value = '';
        desk.drafts.delete(draft);
        list.scrollTop = list.scrollHeight;
        field.focus();
      });
    field.value = desk.drafts.get(draft) || '';
    let had = '';
    function drawNotes(notes) {
      const key = JSON.stringify(notes);
      if (key === had) return;
      had = key;
      const low = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      fill(
        list,
        ...saidList({ el, icon, iconButton }, notes, desk.face, async (n) =>
          tell(await desk.call('DELETE', { item: id, id: n.id }, COMMENTS)),
        ),
      );
      list.hidden = !notes.length;
      if (low) list.scrollTop = list.scrollHeight;
    }

    // ---------- what's done with it ----------
    const copy = theirs
      ? null
      : iconButton('copy', 'Copy a message for your agent', async () => {
          // Only the id: what's pasted into a chat goes as the owner's own words, so no name from the board is in it.
          try {
            await navigator.clipboard.writeText(SAYS.copy(id));
            tell('Copied. Paste it in your agent’s chat.', false);
          } catch {
            tell('Couldn’t copy.');
          }
        });
    let sure = false;
    const off = iconButton('trash', SAYS.remove, async () => {
      if (!sure) {
        sure = true;
        off.classList.add('held');
        return tell(SAYS.sure, false);
      }
      const gone = () =>
        theirs ? desk.start({ spot: id, do: 'away', press: crypto.randomUUID() }) : desk.call('DELETE', { id });
      if (await run(off, gone)) desk.drafts.delete(draft);
    });
    const { can, line } = desk.starts(w);
    const start = can
      ? el(
          'button',
          {
            type: 'button',
            class: 'card-go',
            onclick: late(async () => {
              // What was being written there goes along: Start would close the panel over it.
              if (editing) return tell('Save the text first.');
              if (field.value.trim()) return tell('Send your comment first, or clear it.');
              await run(
                start,
                async () =>
                  (await desk.saved()) || desk.start(theirs ? { spot: id, do: 'go', press } : { id, stamp, press }),
              );
            }, drawn),
          },
          SAYS.start,
        )
      : null;
    function draw() {
      const now = desk.find(id);
      if (!now) return desk.close(); // it was started, taken or removed
      drawWords(now);
      drawNotes(now.notes || []);
    }
    draw();
    const root = desk.frame(
      at,
      desk.near(w.place),
      [edit, copy, off],
      [
        words,
        list,
        w.place.card ? null : el('div', { class: 'order-say' }, field, send), // one left on a card that's gone
        said,
        el('div', { class: 'wish-row' }, line, start),
      ],
      (panel) => (desk.drafts.get(draft) ? field : panel), // to be read first
    );
    root.classList.add('order-open');
    list.scrollTop = list.scrollHeight; // the newest ones
    open = { root, draw };
  }
  return {
    open: put,
    show: () => {
      if (open?.root.isConnected) open.draw();
      else open = null;
    },
  };
}
