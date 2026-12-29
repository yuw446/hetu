import { blocksSaid, withoutBlocks } from './made-blocks.js';
import { isSearch, isWebPage, webKind } from '../../desk/cards/source-rules.js';
import { theirWords } from '../../desk/cards/dial-rules.js';
import { setOf } from './kinds.js';
import { decidedOf } from '../../desk/agents/decided.js';
import { portsOf } from '../../desk/cords/patch.js';
import { takesFor } from '../../desk/cords/takes.js';
import { viewOf } from '../../desk/boards/folder.js';
import { callTold } from './call-set.js';
import { UNREAD } from '../boards/unread.js';
import { dressOf } from '../../desk/cards/dress.js';
// What an agent is shown of a board.

/** What a Switch last decided, which its last answer doesn't say: that is only what came in. */
const decision = (p, card) => {
  const d = decidedOf(p, card);
  return d
    ? {
        decided: {
          went_by: d.way,
          option: d.says,
          ...(d.sure === null ? {} : { sure: d.sure }),
          ...(d.lean ? { leaned_to: d.lean } : {}),
          ...(d.who ? { by: d.who } : {}),
          ...(d.changed ? { options_changed_since: true } : {}),
        },
      }
    : {};
};

/** How an agent with a shell sends pictures for a Video card. The server on the way takes 64 KB at once. */
const SENDING =
  'JPEG, PNG or WebP, up to 1.5 MB each, one after the other in the order the prompt counts them. In pieces, with a shell: f=picture.png; u=<address>/0; s=$(wc -c <"$f"); o=0; while [ $o -lt $s ]; do tail -c +$((o+1)) "$f" | head -c 60000 | curl -fsS --retry 6 -H "content-type: application/octet-stream" --data-binary @- "$u?from=$o&of=$s" || break; o=$((o+60000)); done. The address is a secret for this card. If you have no shell, set pictures to 0 and tell Fran which pictures to add.';

export function makeShowing(kit) {
  const { calledOf, No, clips, howto, PRIVATE, PRIVATE_CHAIN, cardFor, inChain, SETTINGS, get, statsOf, linkOf } = kit;
  /** Fill in a Video card, as shots.js allows. This makes no clip. */
  function clip(e, id, a, fresh = false) {
    if (!clips()) throw new No('Video cards aren’t set up on this desk.');
    if (fresh && a.prompt === undefined) throw new No('prompt is needed for a Video card: what the clip shows.');
    const r = clips().fill(e, id, a, fresh);
    if (r.status !== 200) throw new No(r.error);
    filled.set(id, r);
    return r;
  }
  const filled = new Map(); // the Video cards this call fills in, until its answer is written
  /** What to say about them once the board is saved, by card. conn: the agent's connection, from the call and never from what it wrote. */
  function clipped(conn) {
    const all = [...filled].map(([id, r]) => {
      const to = r.open(conn);
      return [
        id,
        {
          costs_about: `$${r.about.toFixed(2)} for ${r.secs} seconds`,
          ...(to
            ? {
                send_pictures: {
                  to: `${to.address}/0 for the first picture, /1 for the next`,
                  minutes: to.minutes,
                  how: SENDING,
                },
              }
            : {}),
        },
      ];
    });
    filled.clear();
    return all.length
      ? {
          video: Object.fromEntries(all),
          next: 'Make on a Video card is what costs money. Fran presses it, or you do with video_make if Fran has given you leave. Say what’s on it, and what it costs.',
        }
      : {};
  }
  /** The view shows all of the cards. */
  function showAll(layout) {
    const left = Math.min(...layout.panes.map((p) => p.x)),
      top = Math.min(...layout.panes.map((p) => p.y)),
      w = Math.max(...layout.panes.map((p) => p.x + p.w)) - left,
      h = Math.max(...layout.panes.map((p) => p.y + p.h)) - top,
      scale = Math.max(0.4, Math.min(1, 1200 / (w + 96), 700 / (h + 144)));
    layout.camera = { x: 640 - (left + w / 2) * scale, y: 72 - top * scale, scale };
  }
  const shown = (e, p, layout, hidden, card = null, whole = false) => {
    const kind = p.app === 'folder' && p.board ? 'board' : webKind(p) || calledOf(p.app);
    if (hidden.get(p.id) === UNREAD)
      return { id: p.id, kind, ...(p.folder ? { in_stack: p.folder } : {}), private: UNREAD };
    const { in: ins, out: outs } = portsOf(hidden.has(p.id) ? withoutBlocks(p) : p),
      kept = p.app === 'made' ? cardFor(e, p.id, hidden) : null,
      stats = p.app === 'site' && !hidden.has(p.id) ? statsOf(e, p.id) : '',
      port = ({ name, type, label, about }) => ({ name, type, label, ...(about ? { about } : {}) });
    return {
      id: p.id,
      kind,
      ...(p.title ? { title: p.title } : {}),
      ...(p.name ? { renamed_to: p.name } : {}),
      ...(p.made && !hidden.has(p.id) && get(e, p.made)?.about ? { is_for: get(e, p.made).about.slice(0, 160) } : {}),
      ...(kept?.called ? { calls_itself: kept.called } : {}),
      ...dressOf(p),
      ...(p.edge ? { border: p.edge, ...(p.edgeColour ? { border_colour: p.edgeColour } : {}) } : {}),
      ...(p.made ? { artifact: p.made, ...(howto(e, p.made)?.text ? { has_howto: true } : {}) } : {}),
      ...(p.piece ? { note: p.piece } : {}),
      ...(p.off ? { passed_by: true } : {}),
      ...(p.frozen
        ? {
            frozen:
              'Fran froze this card: it’s a picture, nothing in it runs and its cords carry nothing. Only Fran can unfreeze it.',
          }
        : {}),
      ...(p.app === 'key' && p.service ? { service: p.service } : {}),
      ...(p.empty ? { empty: 'Nothing is chosen for this place yet. Fran does that on the card.' } : {}),
      ...(p.folder ? { in_stack: p.folder } : {}),
      ...(p.app === 'folder' && p.board ? { board: p.board } : {}),
      ...(p.app === 'folder' ? { folded: !p.open, shows: viewOf(layout, p)?.id || null, ...linkOf(e, p.id) } : {}),
      ...(p.wait ? { waits_for_start: true } : {}),
      ...(isWebPage(p) && p.url ? { page: p.url.replace(/\?.*/, '?…') } : {}), // what's after the ? can be a secret
      ...(isSearch(p) && p.words && !hidden.has(p.id) ? { words: p.words } : {}),
      ...Object.fromEntries(
        SETTINGS.filter((k) => p[k] !== undefined).map((k) => [k, k === 'by' && p[k] !== 'model' ? 'ai' : p[k]]),
      ),
      ...(p.fields && !hidden.has(p.id) ? { fields: p.fields } : {}),
      ...(p.app === 'api' ? { call: callTold(p, hidden.has(p.id) ? null : card?.api) } : {}),
      ...(p.app === 'route' && card && !hidden.has(p.id) ? decision(p, card) : {}),
      // What boxes on a picture say are words like a prompt's, so they're as closed.
      ...(setOf(p) && !(p.app === 'places' && hidden.has(p.id)) ? { settings: setOf(p) } : {}),
      ...(theirWords(p).length
        ? { visitors_words: `A visitor wrote its ${theirWords(p).join(' and ')}, so what it says isn’t given here.` }
        : {}),
      ...inChain(
        card,
        whole,
        hidden.has(p.id) || ['source', 'api', 'hook', 'browser'].includes(p.app),
        p.app === 'paint',
      ),
      ...(whole && !hidden.has(p.id) ? blocksSaid(p, card) : {}),
      ...(p.app === 'chain' && p.board ? { board: p.board } : {}),
      ...(card && hidden.has(p.id) ? { private: hidden.get(p.id) === PRIVATE ? PRIVATE_CHAIN : hidden.get(p.id) } : {}),
      inlets: ins.map((x) => ({ ...port(x), ...takesFor(x, p) })),
      outlets: outs.map(port),
      at: { x: p.x, y: p.y, width: p.w, height: p.h },
      ...(kept?.private ? { private: kept.private } : {}),
      ...(kept?.problem ? { problem: kept.problem } : {}),
      ...(kept && Object.keys(kept.outs).length ? { gave_out: kept.outs } : {}),
      ...(stats ? { gave_out: { stats } } : {}),
    };
  };

  return { clip, filled, clipped, showAll, shown };
}
