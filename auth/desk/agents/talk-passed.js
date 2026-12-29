// What stands under an answer in a Work chat: what it passed on to Hetu's feedback (src/agents/pass-on.js), and the note for the next agent (talk-note.js).
// What was passed on says where its ticket stands, and can be taken back while it's new. One that waits for a press shows all that would be sent.
import { askTwice } from './chat-bits.js';
import { late } from '../shared/late.js';
import { promptChanged } from './prompt-changed.js';
import { makeTalkNote } from './talk-note.js';

/** Where the ticket stands, in the words of the Feedback card (settings/feedback.js). */
const STANDS = { new: 'New', yes: 'Chosen', doing: 'Being fixed', done: 'Done', no: 'Not now' };
const WAITS = {
  outside: 'It waits for you, since this chat read something from outside Hetu.',
  full: 'It waits for you, since agents have sent all they may today.',
};

/** el, icon, iconButton: as everywhere. card: the chat's. chip, when: as in talk-note.js. told(path, body): a press, answering what's wrong or ''. tell(words, wrong): says it.
 *  its(): { note, passed, prompts } as the server gave them last, passed and prompts by message. Answers under(m): what goes under that message. */
export function makeUnder({ el, icon, iconButton }, { card, chip, when, told, tell, its }) {
  const noted = makeTalkNote(
    { el, icon },
    {
      chip,
      when,
      wipe: () =>
        askTwice(iconButton, 'Take the note out', 'Press again to take the note out.', tell, () =>
          told('agent', { do: 'no-note', card }),
        ),
    },
  );
  const open = new Set(); // where what changed in the prompt is open
  const came = new Map(); // since when each stands as it does, so that a press meant for what was there before counts for nothing
  function view(id, x) {
    if (came.get(id)?.state !== x.state) came.set(id, { state: x.state, at: performance.now() });
    const press = (name, does, said, kind) =>
      el(
        'button',
        {
          type: 'button',
          class: kind,
          onclick: late(async () => {
            const no = await told('agent', { do: does, id });
            tell(no || said, !!no);
          }, came.get(id).at),
        },
        name,
      );
    const stands = STANDS[x.state];
    if (stands)
      return el(
        'div',
        { class: 'talk-passed' },
        icon('flag'),
        el(
          'p',
          {},
          'Passed on to Hetu’s feedback: ',
          el('q', {}, x.title),
          ` · ${stands}`,
          x.state === 'new' ? [' · ', press('Take back', 'take-back', 'Taken back.', 'talk-word')] : null,
        ),
      );
    return el(
      'section',
      { class: 'card-root talk-next talk-unsent', 'data-asks': '', 'aria-label': 'For Hetu’s feedback' },
      el('b', {}, 'Send this to Hetu’s feedback?'),
      el('p', { class: 'talk-goes' }, x.text),
      el('p', { class: 'talk-reach' }, icon('info'), el('span', {}, WAITS[x.state])),
      el(
        'div',
        { class: 'talk-yes' },
        press('Leave it out', 'take-back', 'Left out.', 'plain'),
        press('Send it', 'send-on', 'Sent to Hetu’s feedback.', 'card-go'),
      ),
    );
  }
  return (m) => {
    const { note, passed = {}, prompts = {} } = its(),
      x = m.id && m.to && passed[m.to],
      heard = m.wish && prompts[m.wish];
    return [heard ? promptChanged({ el, icon }, heard, open, m.wish) : null, x ? view(m.to, x) : null, noted(m, note)];
  };
}
