// Duplicating cards, and pasting copied ones (desk/boards/copy.js has the rules): the page asks for new cards like some it has, and places them itself.
//
// What a card holds beside the board is copied here, from one card's id to the other's: a prompt, a patch, a style with its pictures, a
// Video card's words and pictures, a table's rows, what a custom card saved, an Invite page's words, and which page of a connected app a card shows. (A note's text is copied by the page, as a new note.)
// What stays with the card it came from: answers, past runs, pictures and clips that were made, a webhook's address, a page that's online and its guests,
// Gmail drafts, and every yes: a key's, a site's, an agent's, an item's, a pin in the bar.
//
// Three marks do go along, since they say what the content is and not what may be done with it: whether people's feedback or rows
// reached it (private.js), whether it came from outside Hetu (uses.js), and whether it's a stranger's (desk.given). Without them a copy would
// be a way for an agent to read what the card itself keeps from it. And a copy of a sensitive card (locks.js) is one too, locked, so it's no less
// guarded than the first.
import crypto from 'node:crypto';
import { aiKind, keepOwn } from '../../desk/agents/board-ai.js';
import { copyOf, noPlace } from '../../desk/boards/copy.js';
import { migrate } from '../../desk/boards/layout.js';
import { MOST_SENSITIVE } from './locks.js';

export function makeCopies({
  db,
  desk,
  made,
  patches = null,
  records = null,
  ai = null,
  styles = null,
  shots = null,
  flyers = null,
  apps = null,
  uses = null,
  frozen = null,
}) {
  const who = (email) => String(email).toLowerCase(),
    bad = (error, status = 400) => ({ status, error });

  /** body: { board, cards, to: the board they're for, when that's another one (copying.js) }. Answers { panes, cables, from: { new id: the card it's from }, marked: the new ones that are sensitive }, for the page to place. */
  function copy(email, body) {
    const e = who(email),
      all = desk.list(e),
      b = all.find((x) => x.id === String(body?.board ?? '')),
      asked = Array.isArray(body?.cards) ? body.cards.map(String) : [];
    if (!b) return bad('That board isn’t here any more.', 404);
    const away = body.to !== undefined && String(body.to) !== b.id,
      to = away ? all.find((x) => x.id === String(body.to)) : b;
    if (!to) return bad('The board to put them on isn’t here any more.', 404);
    const c = copyOf(b.layout, asked, () => `p-${crypto.randomBytes(8).toString('hex')}`, { away });
    if (!c) return bad('Those cards aren’t on the board any more.', 404);
    const stays = away && noPlace(all, to.id, c.panes);
    if (stays) return bad(stays);
    // The same AI goes on answering a card that followed its board's choice, as for a card that moves (moves.js).
    if (away && JSON.stringify(b.ai || null) !== JSON.stringify(desk.everywhere.settle(e, to.ai, to.layout.panes)))
      for (const p of c.panes) if (aiKind(p)) keepOwn(p, b.ai, ai?.usual('claude'));
    const theirs = desk.given(
        e,
        new Set(
          made
            .list(e)
            .filter((a) => a.given)
            .map((a) => a.id),
        ),
      ),
      asks = ai ? ai.asks(e) : new Map();
    const guarded = desk.locks.kinds(e),
      news = [...c.from].filter(([, p]) => guarded.has(p.id)).map(([id]) => id);
    const alive = desk.locks.marked(e),
      lives = [...c.from].filter(([, p]) => alive.has(p.id)).map(([id]) => id);
    if (news.length + lives.length && guarded.size + alive.size + news.length + lives.length > MOST_SENSITIVE)
      return bad(`${MOST_SENSITIVE} sensitive cards is the most.`);
    let no = '';
    const keep = (r) => {
      no ||= r?.error || '';
    };
    db.exec('SAVEPOINT copies');
    try {
      desk.alike(
        e,
        [...c.from].map(([id, p]) => [p.id, id]),
      );
      desk.markGiven(
        e,
        [...c.from].filter(([, p]) => theirs.card(p, b)).map(([id]) => id),
      );
      for (const [id, p] of c.from) {
        if (uses?.outside(e, p.id)) uses.mark(e, id);
        if (['ai', 'paint'].includes(p.app) && asks.get(p.id))
          keep(ai.save(e, id, { ask: asks.get(p.id) }, { quiet: true }));
        if (p.app === 'pd' && patches) {
          const { status, main, files } = patches.get(e, p.id);
          if (status === 200) keep(patches.put(e, id, { main, files }));
        }
        if (p.app === 'records') keep(records?.copy(e, p.id, id));
        if (p.app === 'made') made.copyCard(e, p.id, id);
        if (p.frozen) frozen?.copy(e, p.id, id);
        if (p.app === 'style') keep(styles?.copy(e, p.id, id));
        if (p.app === 'shot') keep(shots?.copy(e, p.id, id));
        if (p.app === 'flyer') keep(flyers?.copy(e, p.id, id));
        if (p.app === 'apppage') apps?.cards.copy(e, p.id, id);
      }
      for (const id of news) desk.locks.set(e, [id], guarded.get(c.from.get(id).id)); // last, since what's above writes in them
      desk.locks.setLive(e, lives, true);
      db.exec(no ? 'ROLLBACK TO copies; RELEASE copies' : 'RELEASE copies');
    } catch (err) {
      db.exec('ROLLBACK TO copies; RELEASE copies');
      throw err;
    }
    if (no) return bad(no);
    const { panes, cables } = migrate({ v: b.layout.v, panes: c.panes, cables: c.cables });
    return {
      status: 200,
      panes,
      cables,
      from: Object.fromEntries([...c.from].map(([id, p]) => [id, p.id])),
      marked: news,
    };
  }
  return { copy };
}
