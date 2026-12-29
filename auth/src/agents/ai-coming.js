import { wordsFrom } from './ai-places.js';
import { isItemCard } from '../../desk/cards/items-rules.js';
import { readAt } from '../../desk/cards/api-rules.js';
import { SOURCES, sourceSays } from '../../desk/cards/source-rules.js';
import { STEPS, roundOf, sources, texts, upstream } from '../../desk/cords/patch.js';
import { gaveBy } from '../../desk/cords/switch-rules.js';
import { outOf } from '../../desk/agents/going-out.js';
import { calledWith } from '../../desk/cards/dress.js';
// What comes into a card along its cords.

const MAX_IN = 200_000; // characters that may come in, the most a cord carries

export function makeAiComing(ai) {
  const {
    GIVES,
    Trouble,
    styles,
    readNote,
    feeds,
    calls,
    outsOf,
    rowsOf,
    itemsOf,
    fileText,
    linksOf,
    statsOf,
    pageOf,
    pageText,
    isOwner,
    q,
    roundText,
  } = ai;
  /** What an outlet of a card gives: in this chain (mine), or else as the card stands. */
  function gives(p, outlet, mine, email, going) {
    if (p.app === 'loop' && going)
      return outlet === 'round' ? roundText(going) : outlet === 'prompt' ? going.prompt : '';
    if (p.app === 'source' && !(mine && mine.way === 'failed'))
      return outlet === 'failed'
        ? ''
        : (mine
            ? mine.answer[outlet]
            : ((isOwner(email) || SOURCES[p.from]?.all) && feeds?.last(email, p))?.[outlet]) || '';
    if (p.app === 'api' && !(mine && mine.way === 'failed'))
      return outlet === 'failed'
        ? ''
        : (mine ? mine.answer[outlet] : (isOwner(email) && calls?.last(email, p))?.hands?.[outlet]) || '';
    const r = mine || q.get.get(email, p.id);
    if (!r) return '';
    if (p.app === 'route') return gaveBy(p, r, outlet);
    if (p.app === 'loop') return (r.way || '') === outlet ? r.answer : '';
    if (outlet === 'failed' || mine?.way === 'failed') return mine && mine.way === outlet ? r.answer : '';
    return p.app === 'ai' ? outOf(r.answer, outlet, p) : r.answer;
  }
  /** The File cards whose words come into an inlet, straight or through notes. */
  const unread = (layout, id, inlet, seen = new Set()) =>
    sources(layout, id, inlet)
      .filter((p) => !seen.has(p.id) && seen.add(p.id))
      .flatMap((p) => (p.app === 'file' ? [p] : p.app === 'note' ? unread(layout, p.id, null, seen) : []));
  /** The text plugged into one of a card's inlets, as [{ title, text }]: what this chain's cards gave, notes as they are saved now, and
   *  the last answer of a card that isn't part of this chain. In a loop, a card that didn't run this round gives nothing. */
  async function comingIn(
    { email, given, out, loops },
    layout,
    id,
    inlet = 'text',
    round = new Set([...loops.keys()].flatMap((x) => [...roundOf(layout, x)])),
  ) {
    const notes = new Map();
    const before = new Set(sources(layout, id, inlet).flatMap((p) => [p, ...upstream(layout, p.id)]));
    await Promise.all(
      [...before]
        .filter((p) => p.piece)
        .map(async (p) => {
          notes.set(p.piece, await readNote(email, p.piece).catch(() => null));
        }),
    );
    const stock = new Map(); // item cards, as Invento has them now
    await Promise.all(
      [...before].filter(isItemCard).map(async (p) => {
        stock.set(p.id, await itemsOf(email, p));
      }),
    );
    const pages = new Map(); // what cards show of a connected app, as it was last read (app-pages.js)
    await Promise.all(
      [...before]
        .filter((p) => p.app === 'apppage')
        .map(async (p) => {
          pages.set(p.id, await pageOf(email, p.id).catch(() => null));
        }),
    );
    if ([...pages.values()].includes(null))
      throw new Trouble('The page plugged in here can’t be read just now. Try again in a moment.');
    if ([...stock.values()].includes(null)) throw new Trouble('The items plugged in here can’t be read just now.');
    const own = (p, outlet) => (p.app === 'site' ? statsOf(email, p.id) : othersOwn(p, outlet));
    const othersOwn = (p, outlet) =>
      round.has(p.id) && given[p.id] === undefined && STEPS.has(p.app)
        ? ''
        : stock.has(p.id)
          ? stock.get(p.id)
          : pages.has(p.id)
            ? pages.get(p.id)
            : p.app === 'made'
              ? ((given[p.id] ?? outsOf(email, p.id))[outlet] ?? '')
              : p.app === 'browser'
                ? pageText(email, p.id)
                : p.app === 'records'
                  ? rowsOf(email, p.id, outlet)
                  : p.app === 'style'
                    ? (styles?.textOf(email, p.id) ?? '')
                    : p.app === 'places'
                      ? wordsFrom(layout, p)
                      : p.app === 'file'
                        ? fileText(email, p.piece, notes.get(p.piece)?.body)
                        : p.app === 'flyer'
                          ? linksOf(email, p.id)
                          : GIVES.has(p.app)
                            ? gives(
                                p,
                                outlet,
                                given[p.id] === undefined ? null : { answer: given[p.id], way: out[p.id] },
                                email,
                                loops.get(p.id),
                              )
                            : (notes.get(p.piece)?.body ?? null);
    const parts = texts(layout, own)(id, inlet).map((x) => {
      const p = layout.panes.find((y) => y.id === x.id);
      return {
        title:
          calledWith(p, notes.get(p.piece)?.title || p.title) ||
          (p.app === 'site' && 'Visits to the website') ||
          (p.app === 'arrival'
            ? 'New in Fran’s apps'
            : p.app === 'spot'
              ? 'Seen on video'
              : p.app === 'listen'
                ? 'Heard'
                : p.app === 'ais'
                  ? 'What an AI did'
                  : p.app === 'ask'
                    ? 'Ask me first'
                    : p.app === 'route'
                      ? 'A switch'
                      : p.app === 'loop'
                        ? 'The loop'
                        : p.app === 'enter'
                          ? 'What came in'
                          : p.app === 'browser'
                            ? 'A web page'
                            : p.app === 'hook'
                              ? 'Sent from outside'
                              : p.app === 'usage'
                                ? 'Usage'
                                : p.app === 'records'
                                  ? 'Records'
                                  : p.app === 'job'
                                    ? 'What the job did'
                                    : p.app === 'send'
                                      ? 'Sent'
                                      : p.app === 'api'
                                        ? `What ${readAt(p.at).host || 'a service'} answered`
                                        : p.app === 'source'
                                          ? sourceSays(p)
                                          : isItemCard(p)
                                            ? 'Items from Invento'
                                            : p.app === 'apppage'
                                              ? 'A page'
                                              : 'A card'),
        text: x.text,
      };
    });
    if (unread(layout, id, inlet).some((p) => own(p) === null))
      throw new Trouble('The file plugged in here hasn’t been read yet. Open the board and wait until the file shows.');
    if (parts.some((x) => x.text === null)) throw new Trouble('A note plugged in here can’t be read just now.');
    if (parts.reduce((n, x) => n + x.text.length, 0) > MAX_IN)
      throw new Trouble('That’s too much text at once. Plug in less.');
    return parts.filter((x) => x.text.trim());
  }

  return { comingIn };
}
