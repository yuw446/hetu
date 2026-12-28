// The desk's side of the Filter card, whose code is open (basics/filter.html): that code says what is done to each picture and draws the card, and the pictures
// stay on the graphics card all along, from filter to filter (video.js).
import { makeHost } from '../basics/host.js';
import { UNIT } from '../cards/number-rules.js';

/** code: its script (card-filter.js). show(view) and arriving(…): video.js's own. */
export function makeFilterCards(h, { pane, amountInto, code, show, arriving }) {
  const savers = new Map(), // a card's id → how its settings go onto the board
    host = makeHost(h, {
      pane,
      save: (id, { filter }) => savers.get(id)?.(filter),
      numberInto: amountInto,
      endsInto: () => UNIT,
    });
  return {
    view(p, { save }) {
      savers.set(p.id, save);
      const root = host.view(p, code),
        canvas = root.querySelector('canvas'),
        note = root.querySelector('.card-off'),
        screen = canvas.parentElement,
        moved = () => host.tick(p.id); // while a number comes in, the slider shows it
      // As high as the picture on a phone, like the other video cards (boards/phone.css).
      screen.classList.add('video-screen');
      note.classList.add('video-note');
      return show({
        id: p.id,
        root,
        canvas,
        context: canvas.getContext('2d', { alpha: false }),
        moved,
        refresh() {
          moved();
          arriving(
            p.id,
            canvas,
            note,
            'Plug a webcam, a screen, a file or another filter into the first inlet on top.',
          );
        },
      });
    },
    /** The next picture through a card, seen or not. effect(glsl, amount) draws. What goes wrong in there is for video.js to hear. */
    film(p, { w, h: high }, effect) {
      if (!host.has(p.id)) host.view(p, code);
      let failed = null;
      host.film(p.id, { width: w, height: high }, (...a) => {
        try {
          effect(...a);
        } catch (e) {
          failed = e;
        }
      });
      if (failed) throw failed;
    },
    keep(ids) {
      host.keep(ids);
      for (const id of savers.keys()) if (!ids.has(id)) savers.delete(id);
    },
  };
}
