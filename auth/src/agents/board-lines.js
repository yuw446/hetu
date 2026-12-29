// What one step does to a board, in Hetu's words, worked out from the board before and after it, for whoever is asked to say yes to it (board-offers.js).
//
// - Every difference gives a line. One that no tool here is known to make gives 'other', and a step with such a line can't be suggested.
// - What the agent itself writes in a step, like a prompt or a setting, goes along whole (said), since the board doesn't hold all of it.
import { sense } from '../boards/locks.js';
import { portsOf } from '../../desk/cords/patch.js';
import { calledOf } from '../custom/made.js';

const NAME = 60;
/** The tools with words here. To add one, say in `lines` what it changes. */
export const WORDED = [
  'board_add_card',
  'board_set_card',
  'board_swap_card',
  'board_card_look',
  'board_stack',
  'board_look',
  'board_cords',
  'board_remove_card',
];

/** What can't be seen, spelled out. */
const plain = (v) =>
  String(v ?? '').replace(
    /[\p{Cc}\p{Cf}\u2028\u2029]/gu,
    (c) => `[U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]`,
  );
/** A name as the owner reads it in a list to say yes to: on one line, cut short, and with what can't be seen spelled out. */
export const shown = (v, most = NAME) => {
  const s = plain(v).replace(/\s+/g, ' ').trim();
  return s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s;
};
/** A text as the owner reads it, all of it, with its line ends. */
export const whole = (v) => String(v).split(/\r?\n/).map(plain).join('\n');
/** Sentences of an agent's, cut short, with their line ends. */
export const sentences = (v, most) => {
  const s = whole(String(v ?? '').replace(/\t/g, ' ')).trim();
  return s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s;
};
/** Sentences that were kept while line ends were still spelled out in them. */
export const lined = (v) => String(v ?? '').replace(/(?:\[U\+000D\])?\[U\+000A\]/g, '\n');

/** What an agent gave besides what the line tells already, as [{ name, text }]. */
const TOLD = ['card', 'cards', 'stack', 'cords', 'kind', 'artifact', 'note', 'at', 'plug', 'unplug'];
const said = (args, but = []) =>
  Object.entries(args)
    .filter(([k, v]) => v !== undefined && !TOLD.includes(k) && !but.includes(k))
    .map(([k, v]) => ({ name: shown(k), text: whole(typeof v === 'string' ? v : JSON.stringify(v)) }));

/** made: as in server.js. boardNamed(email, id): what a board is called. */
export function makeBoardLines({ made, boardNamed = () => '' }) {
  const nameOf = (e, p) =>
    p.name || p.title || (p.made && made.get(e, p.made)?.name) || calledOf(p.app).replace(/^./, (c) => c.toUpperCase());
  /** A card as the owner reads it. A closed one has its name here too: this goes to the desk alone. */
  const cardOf = (e, p) => ({
    card: p.id,
    name: shown(nameOf(e, p)),
    kind: p.app === 'made' ? 'custom card' : p.app === 'folder' ? 'stack' : calledOf(p.app),
  });
  /** One end of a cord. What a custom card calls its socket is in quotation marks. */
  const end = (e, layout, id, side, name) => {
    const p = layout.panes.find((x) => x.id === id),
      label = (p && portsOf(p)[side].find((x) => x.name === name)?.label) || name;
    return {
      ...(p ? cardOf(e, p) : { card: id, name: shown(id) }),
      port: p?.app === 'made' ? `“${shown(label)}”` : shown(label.replace(/:.*$/, '').replace(/ (in|out)$/, '')),
    };
  };
  /** The board that a chain holds, by its name: the agent may give its id. */
  const holding = (e, args) => {
    const name = typeof args.holds === 'string' && boardNamed(e, args.holds);
    return name ? { ...args, holds: `“${shown(name)}”` } : args;
  };
  /** The lines of one step: what differs between two layouts. args: as the tool got them. got: what it answered. */
  const linesOf = function lines(e, tool, given, was, is, got) {
    const { prompt_edits: edits, ...others } = holding(e, given),
      args = edits === undefined ? others : { ...others, prompt: got.prompt_now }; // passages are read as the prompt they give, beside the one before
    const key = (c) => JSON.stringify([c.from, c.out, c.to, c.in, c.as || '', c.style || '']),
      had = new Map(was.cables.map((c) => [key(c), c])),
      has = new Map(is.cables.map((c) => [key(c), c])),
      cord = (what, layout, c) => ({
        do: what,
        from: end(e, layout, c.from, 'out', c.out),
        to: end(e, layout, c.to, 'in', c.in),
        cord: { from: c.from, out: c.out, to: c.to, in: c.in },
        ...(c.as ? { as: shown(c.as) } : {}),
      });
    const before = new Map(was.panes.map((p) => [p.id, p])),
      after = new Map(is.panes.map((p) => [p.id, p])),
      target = String(args.card ?? args.stack ?? ''),
      out = [];
    const come = is.panes.filter((p) => !before.has(p.id)),
      gone = was.panes.filter((p) => !after.has(p.id)),
      inside = (layout, id) => layout.panes.filter((p) => p.folder === id).map((p) => cardOf(e, p));
    for (const p of gone)
      out.push(
        p.app === 'folder' && tool === 'board_stack'
          ? { do: 'unstack', ...cardOf(e, p), cards: inside(was, p.id) }
          : { do: tool === 'board_remove_card' ? 'remove' : 'other', ...cardOf(e, p) },
      );
    for (const p of come)
      out.push(
        p.app === 'folder' && tool === 'board_stack'
          ? { do: 'stack', ...cardOf(e, p), cards: inside(is, p.id), said: said(args, ['name']) }
          : {
              do: tool === 'board_add_card' ? 'add' : 'other',
              ...cardOf(e, p),
              ...(p.app === 'note' && p.piece ? { note: p.piece } : {}),
              said: said(args),
            },
      );
    out.push(
      ...[...had].filter(([k]) => !has.has(k)).map(([, c]) => cord('cut', was, c)),
      ...[...has].filter(([k]) => !had.has(k)).map(([, c]) => cord('plug', is, c)),
    );
    // A prompt isn't on the board, so a card that's set has its line whether it looks different or not.
    const sets = { board_set_card: 'set', board_card_look: 'look', board_stack: 'restack' }[tool];
    if (sets && before.has(target) && after.has(target))
      out.push({
        do: sets,
        ...cardOf(e, after.get(target)),
        said: said(args),
        ...(got.prompt_before ? { before: whole(got.prompt_before) } : {}),
      });
    const awake = ({ wait, ...p }) => p;
    if (tool === 'board_swap_card' && before.has(target) && after.has(target)) {
      const CODE = {
        same: 'the same code',
        older: 'a newer version',
        newer: 'an older version',
        different: 'other code',
      };
      out.push({
        do: 'swap',
        ...cardOf(e, before.get(target)),
        said: [{ name: 'for', text: `${shown(got.name)}, ${CODE[got.code]}` }],
      });
    }
    let placed = 0;
    for (const p of is.panes) {
      const old = before.get(p.id);
      if (p.wait && old && !old.wait) out.push({ do: 'wait', ...cardOf(e, p) });
      if (!old || p.id === target || JSON.stringify(awake(old)) === JSON.stringify(awake(p))) continue;
      if (sense(awake(old)) !== sense(awake(p))) out.push({ do: 'other', ...cardOf(e, p) });
      else if (p.folder === old.folder) placed++; // what goes in or out of a stack is in that one's line
    }
    if (placed) out.push({ do: 'place', n: placed });
    const rest = ({ panes, cables, deck, camera, ...x }) => JSON.stringify(x);
    if (rest(was) !== rest(is)) out.push({ do: tool === 'board_look' ? 'board' : 'other', said: said(args) });
    return out;
  };
  return Object.assign(linesOf, { card: cardOf });
}
