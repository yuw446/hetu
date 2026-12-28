import { inWords } from '../../desk/cards/style-rules.js';
import { MAX_JOIN, picturesThrough, sources } from '../../desk/cords/patch.js';
import { calledIn } from '../../desk/cards/dress.js';
import { eachAs, givesSeveral, sharesOf } from '../../desk/cords/passed.js';
import { makeAiPassed } from './ai-passed.js';
// Pictures on their way to an AI: from a camera, from another card, and from a style.

const PICTURES = {
  capture: 'Capture',
  media: 'An image or video',
  browser: 'A web page',
  paint: 'A Picture card',
  file: 'A file',
};
const PIECE = 60 * 1024,
  PIECES = 30; // a picture arrives in pieces: nginx lets no more than 64 KB through at once on the desk's addresses
const HOLD = 24 * 1024 * 1024; // the most memory for pictures waiting for their run
const HOLD_EACH = 4 * 1024 * 1024,
  HOLD_GUESTS = HOLD / 2; // …for one person who isn't an owner, and for all of them, so an owner's always fit

export function makeAiPictures(ai) {
  const { Trouble, album, styles, isOwner, now, waitPicture, q, chains, who, changed } = ai;
  const passing = makeAiPassed(ai);
  // ---------- pictures ----------
  // A still for a Semantic card comes from the page, where the video is. It's held in memory until its run, sent to the card's AI, and
  // then forgotten: no picture is written down here.
  const arriving = new Map(); // picture id → { email, pieces, of, size, at }
  /** Take in one piece of a picture. id: made up by the page. */
  function picture(email, id, piece, of, bytes) {
    for (const [k, p] of arriving) if (p.at < now() - 3 * 60_000) arriving.delete(k);
    if (
      !/^[a-z0-9]{16,40}$/.test(id) ||
      !(of >= 1 && of <= PIECES) ||
      !(piece >= 0 && piece < of) ||
      !Number.isInteger(of) ||
      !Number.isInteger(piece) ||
      !bytes.length
    )
      return { status: 400, error: 'That isn’t a picture.' };
    if (bytes.length > PIECE) return { status: 413, error: 'That piece is too big.' };
    const e = who(email),
      held = (those) =>
        [...arriving.values()].reduce((n, p) => n + (those(p.email) ? p.size : 0), 0) +
        chains.reduce(
          (n, c) => n + (those(c.email) ? [...(c.pics?.values() || [])].reduce((m, x) => m + x.length, 0) : 0),
          0,
        );
    if (
      held(() => true) + bytes.length > HOLD ||
      (!isOwner(e) &&
        (held((x) => x === e) + bytes.length > HOLD_EACH || held((x) => !isOwner(x)) + bytes.length > HOLD_GUESTS))
    )
      return { status: 429, error: 'Too many pictures are waiting.' };
    const p = arriving.get(id) || { email: who(email), pieces: [], of, size: 0, at: now() };
    if (p.email !== who(email) || p.of !== of) return { status: 400, error: 'That isn’t a picture.' };
    p.size += bytes.length - (p.pieces[piece]?.length || 0);
    p.pieces[piece] = bytes;
    arriving.set(id, p);
    return { status: 200 };
  }
  /** A whole picture in base64, or '' when it didn't all arrive, isn't this person's or isn't a JPEG. */
  function takePicture(email, id) {
    const p = arriving.get(String(id));
    if (!p || p.email !== who(email)) return '';
    arriving.delete(String(id));
    const whole = p.pieces.filter(Boolean).length === p.of ? Buffer.concat(p.pieces) : null;
    return whole && whole[0] === 0xff && whole[1] === 0xd8 && whole[2] === 0xff ? whole.toString('base64') : '';
  }
  /** The page answers a card that waits for a picture (wants, in state()). */
  function give(email, board, card, id, from) {
    const e = who(email),
      me = chains
        .filter((c) => c.email === e && c.board === board)
        .map((c) => c.running.get(card))
        .find((r) => r?.wants && (from === undefined || r.wantsFrom === from));
    const image = takePicture(e, id);
    if (me && image) me.wants(image);
    return { status: 200 };
  }
  /** What's plugged into a card's picture inlet, as { image: base64, or kept: the id of a kept one, part: what to note of it with the run }, or null when nothing is.
   *  A picture that a Picture card made is taken from where it's kept, and a run done over gets the one it had. A Style card's come as { file, others: the rest of them, part }. one: for an AI that takes a single picture. */
  async function pictureFor(chain, id, layout, me, signal, from = sources(layout, id, 'image')[0], one = false) {
    const had = chain.over?.card === id ? chain.over.parts : [],
      before = had.find((p) => p.kept),
      noted = had.find((p) => p.refs);
    if (noted) {
      const files = passing.again(chain.email, noted);
      const got = passing.lookedAt({ files }, one);
      return { ...got, part: { ...noted, refs: got.part.refs } };
    }
    if (!from) return null;
    const several = before ? null : passing.passed(chain.email, from);
    if (several) return passing.lookedAt(several, one);
    if (from.app !== 'paint' && !before)
      return {
        image: await stillFor(chain, id, from.id, me, signal),
        part: { title: from.name || PICTURES[from.app] || 'A card', text: '', picture: true },
      };
    const title = calledIn(from) || PICTURES.paint,
      mine = chain.given[from.id] !== undefined;
    const kept =
      before?.kept ||
      (mine
        ? chain.out[from.id] === 'image'
          ? chain.given[from.id]
          : ''
        : q.get.get(chain.email, from.id)?.answer || '');
    if (!album?.has(chain.email, kept))
      throw new Trouble(before ? 'The picture of that run isn’t kept any more.' : `“${title}” has no picture yet.`);
    return { kept, part: { title: before?.title || title, text: '', picture: true, kept } };
  }
  /** The pictures a Picture card starts from, in their order: [{ image, kept or file, part, as, only, from }], each as pictureFor() gives it. from: the card it's from. only: 'style' for one whose style counts and nothing else. as: what it's called on the card, by its cord or else by its card's title.
   *  A Style card's are one each, as many of the first as there's room for. most: how many its maker joins.
   *  A run done over gets the ones it had, when all of them are kept: with one gone the others would be taken for each other. */
  async function picturesFor(chain, id, layout, me, signal, most = MAX_JOIN) {
    const cords = picturesThrough(layout, id).slice(0, MAX_JOIN),
      had = chain.over?.card === id ? chain.over.parts.filter((p) => p.picture) : [];
    if (had.length > 1 || had[0]?.refs) {
      if (!had.every((p) => p.refs || (p.kept && album?.has(chain.email, p.kept))))
        throw new Trouble('The pictures of that run aren’t all kept any more.');
      return had.map((p) => ({
        ...(p.refs ? { file: passing.again(chain.email, p)[0] } : { kept: p.kept }),
        part: p,
        as: p.title,
        only: p.only,
      }));
    }
    // Those that are kept first, since one that isn't there yet ends the run before the page is asked for anything.
    const taken = cords.map((c) => ({ c, from: layout.panes.find((p) => p.id === c.from) })),
      here = (x) => x.from.app === 'paint' || givesSeveral(x.from);
    if (had.length || (cords.length < 2 && !cords[0]?.style && !givesSeveral(taken[0]?.from))) {
      const one = await pictureFor(
        chain,
        id,
        layout,
        me,
        signal,
        cords.length ? layout.panes.find((p) => p.id === cords[0].from) : undefined,
      );
      if (one && cords.length) one.from = cords[0].from;
      if (one && had[0]?.only) Object.assign(one, { only: had[0].only, part: { ...one.part, only: had[0].only } });
      return one ? [one] : [];
    }
    const found = [],
      shares = sharesOf(countsOf(chain.email, layout, id), most);
    for (const x of [...taken].sort((a, b) => here(b) - here(a))) {
      const at = taken.indexOf(x),
        several = passing.passed(chain.email, x.from);
      if (several) {
        const files = several.files.slice(0, shares[at]),
          only = x.c.style ? { only: 'style' } : {};
        found[at] = files.map((file, i) => {
          const as = eachAs(x.c.as || several.name, i, files.length);
          return { file, from: x.c.from, as, ...only, part: { ...passing.part(as, [file]), ...only } };
        });
        continue;
      }
      const got = await pictureFor({ ...chain, over: undefined }, id, layout, me, signal, x.from),
        as = x.c.as || calledIn(x.from) || got.part.title,
        only = x.c.style ? { only: 'style' } : {};
      found[at] = [{ ...got, from: x.c.from, as, ...only, part: { ...got.part, title: as, ...only } }];
    }
    const all = found.flat();
    return [...all.filter((x) => !x.only), ...all.filter((x) => x.only)]; // the style comes last, as inStyle() says
  }
  /** How many pictures each of its cords brings, in their order. */
  const countsOf = (email, layout, id) =>
    picturesThrough(layout, id)
      .slice(0, MAX_JOIN)
      .map((c) =>
        passing.brings(
          email,
          layout.panes.find((p) => p.id === c.from),
        ),
      );
  /** How many pictures go into a Picture card, for a maker that joins as many as Hetu lets it. */
  const joinedInto = (email, layout, id) => sharesOf(countsOf(email, layout, id), MAX_JOIN).reduce((n, x) => n + x, 0);
  /** The style a card follows, as { name, look, always, never, files }, or null when none is plugged in or it's still empty. */
  function styleFor(email, layout, id) {
    const from = sources(layout, id, 'style')[0],
      s = from?.app === 'style' ? styles?.of(email, from.id) : null;
    return s && { name: calledIn(from) || 'A style', ...s };
  }
  /** What to note of a style with a run. It isn't used again when the run is done over: the style may be another by then. */
  const styled = (s) => ({ title: `Style: ${s.name}`, text: inWords(s), style: true });
  /** The still for a card: the one that came with this chain, or else ask the open page for one. */
  async function stillFor(chain, id, from, me, signal) {
    const at = [`${id} ${from}`, id].find((k) => chain.pics?.has(k));
    if (at) {
      const image = chain.pics.get(at);
      chain.pics.delete(at);
      if (image) return image;
    } else {
      const image = await new Promise((r) => {
        me.wants = r;
        me.wantsFrom = from;
        changed(chain);
        const t = setTimeout(r, waitPicture, '');
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            r('');
          },
          { once: true },
        );
      });
      me.wants = null;
      if (signal.aborted) throw new Trouble('Stopped.');
      if (image) return image;
    }
    throw new Trouble('There was no picture. The card plugged in has to be showing one, with this board open.');
  }

  return { picture, takePicture, give, pictureFor, picturesFor, joinedInto, styleFor, styled };
}
