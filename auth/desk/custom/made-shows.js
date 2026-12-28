import { pictureOn, pressedIn } from '../notes/note-lines.js';
import { keyboard } from '../settings/safe.js';
// Pictures of notes drawn over a custom card, and the boxes it ticks in them.

const TICKS = 30; // boxes one card may tick in a minute

export function makeShows(kit) {
  const {
    since,
    late,
    mayTick,
    letTick,
    owner,
    tick,
    pane,
    page,
    el,
    fill,
    waitsSoon,
    may,
    p,
    holder,
    ticks,
    v,
    button,
  } = kit;
  // ---------- notes plugged in ----------
  // A card gets a note's text by its cord, as from any card. With their yes it may also tick a box there, and it can keep a place where this page
  // draws one of the note's pictures: the code is given neither the picture nor whether it came.
  /** The note behind a part of what an inlet was given, while its cord is in: { id, note, title, text }, or null. */
  const noteAt = (name, part) => {
    const x = v.parts.get(name)?.[part],
      q = x && pane(x.id);
    return q?.app === 'note' && q.piece && kit.into(p.id, name).some((y) => y.id === x.id)
      ? { ...x, note: q.piece }
      : null;
  };
  v.noMoreTicks = (why) => {
    const all = v.ticks;
    v.ticks = [];
    fill(ticks);
    if (all.length) waitsSoon();
    for (const t of all) kit.answer(t.port, t.n, { value: why });
  };
  async function tickHere({ n, in: name, part, line, on }) {
    const port = v.port,
      say = (value) => kit.answer(port, Number(n), { value });
    if (v.trial) return say('A card can tick boxes in a note once its code is saved.');
    if (!owner()) return say('Only whoever this Hetu belongs to can change its notes.');
    if (!keyboard.holds(v.frame) || !pressedIn(v.frame))
      return say('A card ticks a box only when someone presses in it.');
    if (!may(v)) return;
    const at = noteAt(String(name), part);
    if (!at) return say('No note is plugged in there.');
    const now = Date.now();
    v.ticked = v.ticked.filter((t) => now - t < 60_000);
    if (v.ticked.length >= TICKS || v.ticks.length)
      return say(v.ticks.length ? 'Allow it first, under the card.' : `A card ticks ${TICKS} boxes a minute at most.`);
    v.ticked.push(now);
    const go = async () => say(await tick(at.id, { seen: at.text, line, on: on === true, by: v.name }));
    const stamp = v.stamp + since(v.made);
    if (mayTick(p.id, stamp, at.note)) return go();
    v.ticks.push({ port, n: Number(n) });
    waitsSoon();
    fill(
      ticks,
      el(
        'p',
        {},
        `Let “${v.name}” tick boxes in your note “${at.title}”? Each tick is a new version of the note. You’ll be asked again if the card’s code changes.`,
      ),
      button(
        'Allow',
        late(() => {
          letTick(p.id, stamp, at.note);
          v.ticks = [];
          fill(ticks);
          waitsSoon();
          go();
        }),
        'video-start',
      ),
      button('Not now', () => v.noMoreTicks('You didn’t allow it.')),
    );
    if (page()?.phone) ticks.scrollIntoView({ block: 'nearest' }); // on a phone it can open under the edge of the screen
  }
  /** Draw the pictures of notes where the card keeps places for them. */
  v.drawShows = () => {
    const all =
      v.frame && !v.trial
        ? v.shows.flatMap((x) => {
            const at = noteAt(x.in, x.part),
              f = at && pictureOn(at.text, x.line);
            return f ? [{ ...f, at: x.at }] : [];
          })
        : [];
    while (v.drawn.length > all.length) v.drawn.pop().remove();
    all.forEach((x, i) => {
      const img = (v.drawn[i] ||= el('img', {
        class: 'made-photo whole',
        draggable: 'false',
        onerror: (e) => {
          e.currentTarget.hidden = true;
        },
        onload: (e) => {
          e.currentTarget.hidden = false;
        },
      }));
      if (img.getAttribute('src') !== x.url) {
        img.hidden = true;
        img.src = x.url;
        img.alt = x.name;
      }
      Object.assign(img.style, {
        left: `${x.at[0]}px`,
        top: `${x.at[1]}px`,
        width: `${x.at[2]}px`,
        height: `${x.at[3]}px`,
      });
      if (img.parentNode !== holder) holder.append(img);
    });
  };

  return { tickHere };
}
