// Who answers in a Work chat: which Claude model and on which computer, chosen in the menu of the field's settings icon (talk-set.js). The server keeps it
// and has the last word (src/agents/agent-pick.js).

import { NEEDS } from './talk-needs.js';
import { usedUp } from './talk-out.js';
import { makeSet } from './talk-set.js';
import { short } from './usage.js';

/** What a computer lacks, in the fewest words. */
const LACKS = {
  away: 'Not connected',
  limit: 'Used up for today',
  missing: 'No Claude Code',
  old: 'Needs an update',
  signin: 'Not signed in',
  account: 'Another account',
  off: 'Switched off',
};
const lacks = (all) => (all.some((x) => x.on) ? '' : LACKS[all[0].needs || 'away'] || LACKS.away);

/** The lists to choose from, each [{ id, name, says }]: the computers, and the models. says: why it can't answer now. */
export function choices(who) {
  const by = (key, name) => {
    const all = new Map();
    for (const x of who) all.set(x[key], [...(all.get(x[key]) || []), x]);
    return [...all].map(([id, list]) => ({ id, name: list[0][name], says: lacks(list) }));
  };
  return { computers: by('computer', 'name'), models: by('model', 'called') };
}
/** A new choice from the one there was. What doesn't go with it, a model that isn't on that computer say, is left open. */
export function chose(who, was, now) {
  const next = { ...was, ...now };
  if (who.some((x) => (!next.computer || x.computer === next.computer) && (!next.model || x.model === next.model)))
    return next;
  return { computer: '', model: '', ...now };
}

/** What keeps it from answering, for the line over the field, or ''. works: how the messages here stand. whole: a board's chat. lost: what was chosen here isn't offered any more. */
export function troubleOf({ there, day, on, called }, { works, whole, lost }) {
  const how = (x) => works.some((w) => w.how === x);
  if (how('away') || there === 'away') return `${on} is off or asleep`;
  if (there === 'limit' && !how('limit')) return whole ? `${on}’s answers are used up for today` : usedUp({ day });
  if (NEEDS[there]) return ''; // the notice under the messages says it, with what to do (talk-needs.js)
  return lost ? `What you chose here is gone. ${called} on ${on} answers now.` : '';
}
/** What's only good to know, for the menu. goesOn: its conversation of this chat is there. alone: it changes the board by itself. */
const goesBy = ({ whole, goesOn, answered, alone, long }) =>
  [
    'On your plan.',
    goesOn
      ? long
        ? 'Remembers this chat, which has got long.'
        : 'Remembers this chat.'
      : answered
        ? `Begins anew${whole ? '' : ', with the card version history'}.`
        : '',
    alone ? 'Changes the board by itself.' : '',
  ]
    .filter(Boolean)
    .join(' ');

/** desk: { menu, computers(): opens their page in Settings }. area: the field. told, tell: as in talks.js. whole: it's a board's, others(): the other AIs that can be chosen there, as lines for a menu.
 *  Answers { root, show(agent, how): how it stands with this chat, or null where no Claude Code answers, lost() }. how: as for troubleOf and goesBy, fresh: it can begin anew, and long: { held, asked } for a long chat, which can be summed up. */
export function makeWho(h, desk, { card, area, told, tell, whole, others }) {
  let agent = null,
    how = {};
  const lost = () => !!agent?.pick.lost.includes(agent.pick.own[card] ? card : '');
  const pick = async (p, all = false) => {
    const no = await told('agent', { do: 'pick', card, ...p, ...(all ? { all } : {}) });
    tell(no || (all ? 'Every chat goes by this now.' : ''), !!no);
  };
  const fresh = async () => {
    const no = await told('agent', { do: 'fresh', card });
    tell(no || 'It begins anew with your next message.', !!no);
  };
  const sum = async (on) => {
    const no = await told('agent', { do: 'sum', card, on });
    tell(
      no ||
        (on ? 'It summarizes the earlier messages first, with your next message.' : 'It goes on with the whole chat.'),
      !!no,
    );
  };
  const name = () => (agent ? `${agent.called} on ${agent.on}` : 'No Claude Code is connected');
  function chosen() {
    const { who, all, own } = agent.pick,
      now = own[card] || all,
      gone = lost(),
      { computers, models } = choices(who);
    const row = (key, x, on) => ({
      label: x.name,
      says: x.says,
      icon: on ? 'check' : null,
      checked: on,
      one: true,
      onSelect: () => (!on || gone) && pick(chose(who, now, { [key]: x.id })),
    });
    /** One line with what's chosen, and the list behind it, so the menu stays low enough to stand over the field. */
    const list = (label, key, icon, all_, any) => {
      const rows = [
        ...(all_.length > 1 ? [row(key, { id: '', name: any }, !now[key])] : []),
        ...all_.map((x) => row(key, x, all_.length === 1 || now[key] === x.id)),
      ];
      return { label, icon, says: rows.find((x) => x.checked)?.label, items: () => rows };
    };
    return [
      { label: goesBy(how), hint: true },
      'sep',
      list('Computer', 'computer', 'laptop', computers, 'Whichever is on'),
      list('Model', 'model', 'spark', models, 'Any model'),
      own[card] ? { label: 'Use this in every chat', icon: 'check', onSelect: () => pick(now, true) } : null,
      how.fresh && how.long
        ? {
            label: 'Summarize and go on',
            icon: how.long.asked ? 'check' : 'shrink',
            checked: how.long.asked || undefined,
            says: `${short(how.long.held)} tokens`,
            title: 'It works from a summary of the earlier messages, which uses less of your plan. They stay here',
            onSelect: () => sum(!how.long.asked),
          }
        : null,
      how.fresh
        ? {
            label: 'Start fresh',
            icon: 'reload',
            title: `It forgets what was said here, and begins anew${whole ? '' : ' with the card version history'}`,
            onSelect: fresh,
          }
        : null,
    ];
  }
  const set = makeSet(h, {
    area,
    menu: desk.menu,
    title: 'Who answers in this chat',
    items: () => {
      const rest = others();
      return [
        { label: name(), hint: true, strong: true },
        ...(agent ? chosen() : []),
        'sep',
        rest.length ? { label: 'Another AI', icon: 'chat', items: () => rest } : null,
        { label: 'Your computers…', icon: 'gear', onSelect: desk.computers },
      ];
    },
  });
  return {
    root: set.root,
    lost,
    show(now, stands = {}) {
      agent = now?.pick ? now : null;
      how = stands;
      set.root.hidden = !agent && !whole;
      set.root.classList.toggle('answers', !!agent); // Auto allow shows by it (board-offer.css)
      set.says(name());
    },
  };
}
