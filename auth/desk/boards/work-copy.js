// The window that copies a board of Personal to Work, or a few of its cards (src/boards/work-copy.js). It's the frame of a board file's: the board drawn small
// over a list of what's on it, each with a tick. What stays, and why, is said on its first page, with every prompt that goes.
import { icon } from '../shared/icons.js';
import { openProfile } from '../shared/whose.js';
import { call, frame, joined } from './boardfile.js';

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** What a card leaves behind, by its kind, said where you'd wonder. */
const LEAVES = {
  ai: 'Its answers stay in Personal. In Work it asks Claude with Work’s own key, until you choose another there.',
  timer: 'When it goes off stays in Personal. It’s off in Work, and set to every hour.',
  source: 'The note stays in Personal. In Work this is an empty place for one.',
  made: 'The keys and sites it may use stay in Personal. It asks again in Work.',
  key: 'Your key stays in Personal. In Work it takes one you add there.',
};

/** What a card says to an AI, in words of the person's own: its prompt, or what a Router asks and the ways it chooses from. '' for none. */
const wordsOf = (c) =>
  c.prompt ? joined(c.prompt) : [c.question, ...(c.ways || [])].filter((w) => w?.trim()).join('\n');

/** cards: the ids of the ones to begin with, or null for all. Answers an error in words, or ''. */
export async function openWorkCopy({ el, fill, iconButton, label, dress, board, cards = null, restore }) {
  const at = `/boards/${encodeURIComponent(board.id)}/work`,
    r = await call(at);
  if (!r.ok) return r.error;
  const nameHere = (id) => board.layout.panes.find((p) => p.id === id);
  if (!r.doc)
    return r.stays.length ? `Nothing here can go to Work. ${r.stays[0].why}` : 'There’s nothing on this board yet.';
  const { doc, saves, stays } = r,
    all = doc.boards.flatMap((b) => b.cards),
    asked = cards && new Set(cards),
    insides = (id) => asked.has(id) || asked.has(nameHere(id)?.folder),
    include = new Set(all.filter((c) => !asked || insides(r.cards[c.id])).map((c) => c.id));
  if (!include.size) return stays.find((s) => asked?.has(s.card))?.why || 'That card can’t go to Work.';
  const saved = new Set(),
    notes = { ...r.notes };
  let { name } = doc.boards[0],
    done = false;
  const take = (ids, on) => {
    for (const id of ids) {
      if (on) saved.add(id);
      else saved.delete(id);
      const n = r.notes[id] || { stop: '', looks: [] },
        s = on ? saves[id] : { stop: '', looks: [] };
      notes[id] = { stop: n.stop || s.stop, looks: [...n.looks, ...s.looks] };
    }
    f.marks();
    status();
  };
  const could = () => Object.keys(saves).filter((id) => include.has(id));
  const tick = (id, ids, text) =>
    el(
      'label',
      { class: 'share-tick' },
      el('input', {
        type: 'checkbox',
        checked: ids.every((x) => saved.has(x)) || null,
        onchange: (e) => {
          take(ids, e.target.checked);
          f.choose(id);
          f.page.querySelector('.share-tick input')?.focus();
        },
      }),
      el('span', {}, text),
    );
  const side = (title, mark, lines) =>
    el(
      'div',
      {},
      el('h4', {}, title),
      el(
        'ul',
        {},
        lines.map((t) => el('li', {}, icon(mark), t)),
      ),
    );

  function about() {
    const asks = all.filter((c) => include.has(c.id) && wordsOf(c)),
      kept = could();
    return [
      el('header', { class: 'share-head' }, el('h3', {}, 'About this copy')),
      ...(notes.file ? [notes.file.stop, ...notes.file.looks.map((l) => `${l.where} has ${l.what}: ${l.at}`)] : [])
        .filter(Boolean)
        .map((t) => el('p', { class: 'share-look' }, icon('flag'), el('span', {}, t))),
      el(
        'label',
        { class: 'card-field' },
        el('span', {}, 'Name in Work'),
        el('input', {
          value: name,
          maxlength: 60,
          oninput: (e) => {
            name = e.target.value;
          },
        }),
      ),
      kept.length
        ? tick(
            'first',
            kept,
            `Take along what ${kept.length === 1 ? 'its custom card' : `its ${kept.length} custom cards`} saved`,
          )
        : null,
      el(
        'div',
        { class: 'share-two' },
        side('Goes to Work', 'check', [
          'The ticked cards and their cords',
          'Their settings and prompts',
          'Custom cards’ code',
        ]),
        side('Stays in Personal', 'close', [
          'Notes and files',
          'Answers, chats and older versions',
          'Keys, allowed sites and schedules',
        ]),
      ),
      stays.length
        ? el(
            'section',
            { class: 'share-set' },
            el('h4', {}, `${count(stays.length, 'card')} can’t go`),
            el(
              'ul',
              {},
              stays.map((s) => {
                const p = nameHere(s.card),
                  look = dress({ kind: 'source', app: s.app });
                return el(
                  'li',
                  {},
                  el('span', { class: 'badge', style: { '--accent': look.accent } }, icon(look.icon)),
                  el(
                    'span',
                    { class: 'share-name' },
                    el('b', {}, p?.name || p?.title || label(s.app)),
                    el('small', {}, s.why),
                  ),
                );
              }),
            ),
          )
        : null,
      asks.length
        ? el(
            'section',
            { class: 'share-text' },
            el('h4', {}, 'Prompts and questions that go'),
            el('p', { class: 'quiet' }, 'Check them for names. Hetu can’t tell which words are people’s names.'),
            asks.map((c) => el('pre', { tabindex: '0', 'aria-label': `What ${f.nameOf(c)} asks` }, wordsOf(c))),
          )
        : null,
      el('p', { class: 'quiet' }, 'It’s a copy. What you change in one doesn’t reach the other.'),
    ];
  }
  const f = frame(
    { el, fill, iconButton },
    {
      doc,
      title: 'Copy to Work',
      label,
      dress,
      notes,
      include,
      words: { into: 'the copy', place: 'An empty place in Work' },
      first: {
        name: 'About this copy',
        small: 'What goes, and what stays',
        mark: el('span', { class: 'badge quiet' }, icon('info')),
        show: about,
      },
      go: { label: 'Copy to Work', changed: status, press },
    },
  );
  async function press() {
    if (done) {
      f.button.disabled = true;
      if (!(await openProfile('work'))) {
        f.button.disabled = false;
        f.say('Work couldn’t be opened. Try again in a moment.', true);
      }
      return;
    }
    f.button.disabled = true;
    f.say('Copying…');
    const x = await call(at, 'POST', {
      stamp: r.stamp,
      leave: all.map((c) => c.id).filter((id) => !include.has(id)),
      saved: Object.fromEntries([...saved].filter((id) => include.has(id)).map((id) => [id, saves[id].stamp])),
      ...(name.trim() ? { name } : {}),
    });
    f.button.disabled = false;
    if (!x.ok) return f.say(x.error, true);
    done = true;
    f.dialog.querySelector('.share-main').inert = true; // what's shown is what went
    f.dialog.classList.add('share-done');
    f.button.textContent = 'Open Work';
    f.say(`“${x.name}” is in Work now, with ${count(x.count, 'card')}. Nothing on it is running.`);
  }
  function status() {
    if (done) return;
    const stops = [...include].filter((id) => notes[id]?.stop),
      looks = [...include].filter((id) => notes[id]?.looks.length);
    f.button.disabled = !!stops.length || !include.size;
    if (stops.length)
      return f.say(
        `${count(stops.length, 'card has', 'cards have')} a secret in ${stops.length === 1 ? 'it' : 'them'}. Untick ${stops.length === 1 ? 'it' : 'them'}, or take the secret out on the board.`,
        true,
      );
    f.say(
      !include.size
        ? 'No card is ticked.'
        : looks.length
          ? `${count(looks.length, 'card')} to look at first, marked with a flag.`
          : `${count(include.size, 'card')} to copy.`,
    );
  }
  if (asked && include.size === 1) name = f.nameOf(all.find((c) => include.has(c.id))).slice(0, 60);
  f.build((c) => [
    include.has(c.id) ? null : el('p', { class: 'quiet' }, 'Stays in Personal.'),
    saves[c.id]
      ? el(
          'div',
          { class: 'card-field' },
          tick(c.id, [c.id], 'Take along what it saved'),
          f.text('What it saved', saves[c.id].text),
        )
      : null,
    LEAVES[c.kind] ? el('p', { class: 'quiet' }, LEAVES[c.kind]) : null,
  ]);
  status();
  f.show(restore);
  return '';
}
