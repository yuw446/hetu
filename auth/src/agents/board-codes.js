// New code of cards that goes in with the Apply of a suggestion for their board (board-offers.js), so that dividing a card is one press: the code, the cords
// and the settings, all of it or nothing, and one Undo.
//
// - It's one question only while the code gains nothing. Code that names a new site or key, that reaches rows, items or lamps, that somebody else had a
//   hand in, or that's on more than one card keeps its own "Use it", and Apply waits for that.
// - And only for work that the owner handed out from this same board chat (shares.js): the change has to be the one that was there when that chat's agent
//   heard what came of it. No text from outside Hetu may have been read, there or in the card's own chat.
// - It's never done by Auto allow. What "Use it" checks is checked in the same step (made-take.js). Sites, keys and opening a card still ask by themselves.
// - What each card had saved is kept as it was before the new code, for Undo.
import crypto from 'node:crypto';
import { statedIn } from '../../desk/custom/schema.js';
import { NO_TRAIL } from '../system/trail.js';
import { CONN } from './agent.js';
import { shown } from './board-lines.js';
import { No } from './board-play.js';

const says = (r) => Object.assign(new No(r.error), { says: true });

/** heard: heard.js. A suggestion of an AI on the MCP has its connection as conn, and also as its card (change-sets.js). cardOf(email, id): a card for a line. */
export function makeBoardCodes({ made, talks, heard, trail = NO_TRAIL, cardOf }) {
  let hooks = {};
  const codeOf = (e, id) => ({ version: made.get(e, id)?.version, waits: made.waitsOn(e, id)?.id || '' });
  /** The new code that steps go with, as it is now: [{ card, id, offer, version, had, waits, left }]. offer: as kept below has it. had: the version there was before it. left: the owner left it, or its card is gone or closed. */
  const codesOf = (e, r) =>
    (r.after ? (JSON.parse(r.after).codes ?? []) : []).map((c) => {
      const at = talks.at(e, c.card),
        is = codeOf(e, c.id);
      const here = at?.p.made === c.id && at.b.id === r.board && !at.closed;
      return { ...c, ...is, had: c.version, left: !here || (!is.waits && is.version === c.version) };
    });
  const nameOf = (e, c) => {
    const p = talks.at(e, c.card)?.p;
    return shown(p?.name || p?.title || made.get(e, c.id)?.name || 'A card', 80);
  };
  /** The cards whose waiting code these steps may need: the chat's own, or in a board's chat those that the steps name. */
  function couldNeed(e, at, steps) {
    const shut = talks.shut(e),
      seen = new Set();
    return (at.board ? at.b.layout.panes.filter((p) => steps.includes(p.id) && !shut(p)) : [at.p])
      .filter((p) => p.made && !seen.has(p.made) && seen.add(p.made) && made.waitsOn(e, p.made))
      .map((p) => ({ card: p.id, id: p.made, version: made.get(e, p.made).version }));
  }

  /** The new code that steps go with, as it's kept: with the change itself (offer) where the owner handed that work out from this chat. parts: what came of each part of that work, [{ card, how }]. */
  function kept(e, card, codes, parts) {
    const own = parts.length && ![card, ...parts.map((p) => p.card)].some((x) => heard.has(e, x));
    return codes.map((c) =>
      own && parts.some((p) => p.card === c.card && p.how === 'done') ? { ...c, offer: made.waitsOn(e, c.id)?.id } : c,
    );
  }
  /** Of the code that waits, what an Apply may take: [{ card, id, offer, reach, version, line, open }]. open: once it's no longer open in the editor. r: the suggestion. codes: codesOf. */
  function free(e, r, codes) {
    const settings = JSON.parse(r.settings || '[]');
    if (heard.has(e, r.card)) return [];
    return codes.flatMap((c) => {
      const o = c.waits && c.offer === c.waits && !heard.has(e, c.card) && made.waitsOn(e, c.id),
        at = o && o.conn === (r.conn ?? CONN) && talks.at(e, c.card),
        a = at && made.get(e, c.id);
      if (o?.joins) return []; // only the window beside Hetu's own card takes it (custom/join-agent.js)
      if (!a || a.given || made.foreign(e, at) || made.cardsOf(e, c.id).length !== 1) return [];
      if (o.hosts.some((h) => !a.hosts.includes(h))) return [];
      // Code that turns older data into its own form does so with what's there when it opens: moved settings would be taken for older ones.
      if (settings.some((s) => s.to === c.card) && statedIn(o.code)?.converts) return [];
      const is = made.offered(e).find((x) => x.id === c.id);
      if (!(is?.whole || is?.open) || is.reach) return [];
      const what = shown(hooks.what?.(e, c.id, o.id) || '', 300);
      return [
        {
          ...{ card: c.card, id: c.id, offer: o.id, reach: is.reach, version: c.version },
          open: is.open,
          line: { do: 'code', ...cardOf(e, at.p), says: is.says.map((s) => shown(s, 300)), ...(what ? { what } : {}) },
        },
      ];
    });
  }
  /** { codes, free, its, lines }: all of the code, what an Apply takes itself, what the owner uses first (open: or closes in the editor), and a line for each that an Apply can take. */
  function split(e, r) {
    const codes = codesOf(e, r),
      can = free(e, r, codes),
      takes = can.filter((c) => !c.open);
    return {
      codes,
      free: takes,
      its: codes
        .filter((c) => c.waits && !takes.some((f) => f.id === c.id))
        .map((c) => ({ ...c, open: can.some((f) => f.id === c.id) })),
      lines: can.map((c) => c.line),
    };
  }
  /** What an Apply stands for, with the code that it takes. */
  const stampWith = (stamp, list) =>
    list.length
      ? crypto
          .createHash('sha256')
          .update(JSON.stringify([stamp, list]))
          .digest('hex')
      : stamp;
  /** Get what all of it loads: '' or why it can't be taken. */
  async function ready(e, list) {
    for (const c of list) {
      const no = await made.readyToTake(e, c.id, c);
      if (no) return no.error;
    }
    return '';
  }
  /** Take all of it, inside whatever takes it back when it fails. Answers what Undo needs: [{ card, id, offer, from, to, n }], n being the save with what the card had. */
  const take = (e, list) =>
    list.map((c) => {
      const kept = made.replace(e, c.card, made.card(e, c.card).state); // so that a page with the old code saves nothing over it either
      if (kept.error) throw says(kept);
      const entry = trail.act(
          { do: 'code-allowed', phase: 'begin', who: e, artifact: c.id, version: c.offer.slice(0, 16) },
          'grant',
        ),
        r = made.takeNow(e, c.id, c);
      trail.tell(
        { id: entry, do: 'code-allowed', phase: 'end', ended: r.status === 200 ? 'done' : 'refused' },
        'grant',
      );
      if (r.status !== 200) throw says(r);
      return { card: c.card, id: c.id, offer: c.offer, from: c.version, to: r.version, n: kept.n };
    });
  /** It stays: its Story and its chat hear of it, as after "Use it". */
  const taken = (e, did) => {
    for (const c of did) hooks.used?.(e, c.id, [c.offer], c.to);
  };
  /** The owner turned down all of it: the changes that were in the suggestion go, as after "Leave it" on each card. */
  const leave = (e, codes) => {
    for (const c of codes)
      if (c.waits && c.waits === c.offer && made.leaveOffer(e, c.id, { offer: c.offer }).status === 200)
        hooks.left?.(e, c.id);
  };
  /** Whether each card still has the code that an Apply gave it. */
  const asLeft = (e, did = []) => did.every((c) => made.get(e, c.id)?.version === c.to);
  async function readyBack(e, did) {
    for (const c of did) {
      const no = await made.readyBack(e, c.id, c.from, c.to);
      if (no) return no.error;
    }
    return '';
  }
  /** The code from before, and what the card had saved then. What it has now is kept as an older save. Inside whatever takes it back. Answers what's to call once it stays. */
  function back(e, did) {
    const after = did.map((c) => [c, hooks.undone?.(e, c.card)]);
    const went = did.map((c) => {
      const r = made.backNow(e, c.id, c.from, c.to);
      if (r.status !== 200) throw says(r);
      const was = c.n ? made.savedAs(e, c.card, c.n) : null;
      if (was === undefined) throw says({ error: 'What a card had before isn’t kept any more.' });
      const put = made.replace(e, c.card, was);
      if (put.error) throw says(put);
      return r.version;
    });
    return () => {
      for (const [i, [c, then]] of after.entries()) {
        hooks.wentBack?.(e, c.id, c.from, went[i]);
        then?.();
      }
    };
  }
  return {
    ...{ codesOf, couldNeed, nameOf, kept, split, stampWith, ready, take, taken, leave, asLeft, readyBack, back },
    /** used, wentBack, undone: as in undoing.js and server.js. left(email, artifact): the owner left a change. what(email, artifact, offer): what its agent said a change does. */
    hears: (all) => {
      hooks = all;
    },
  };
}
