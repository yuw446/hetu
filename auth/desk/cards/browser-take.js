// Take, on a Browser card whose page is open on the owner's computer: a press gives what's on the page then to the card's Words and Picture outlets.
// Only a press does it. The words are kept by the server in memory (src/cards/browser-taken.js) and here in the page, never on the board.
import { api } from '../shared/api.js';
import { ownId } from '../boards/nest.js';
import { makeSteady } from './steady.js';

const DONE = 1600; // ms the check stays

/** What was taken from each card's page, for the cords. changed(): something came. */
export function makeTakenHere({ changed }) {
  const all = new Map(); // card → { at, text, still }
  return {
    /** The server says what there is: { host, at } or null. */
    async told(id, is) {
      const had = all.get(id);
      if (had?.at === is?.at) return;
      if (!is) {
        all.delete(id);
        changed();
        return;
      }
      all.set(id, { at: is.at, text: '', still: null });
      try {
        const { taken } = await (await api(`/desk/api/browser/${ownId(id)}/taken`)).json(),
          img = new Image();
        if (!taken || all.get(id)?.at !== taken.at) return;
        img.src = `data:image/jpeg;base64,${taken.picture}`;
        await img.decode();
        const still = document.createElement('canvas');
        still.width = img.naturalWidth;
        still.height = img.naturalHeight;
        still.getContext('2d', { alpha: false }).drawImage(img, 0, 0);
        if (all.get(id)?.at !== taken.at) return;
        all.set(id, { at: taken.at, text: taken.text, still });
      } catch {
        if (all.get(id)?.at === is.at) all.delete(id); // asked for again the next time it's told
      }
      changed();
    },
    textOf: (id) => all.get(id)?.text ?? '',
    stillOf: (id) => all.get(id)?.still ?? null,
    has: (id) => all.has(id),
    drop: (id) => all.delete(id),
  };
}

/** The button. pick(host): tell the server, and answer whether it did it. */
export function makeTake({ iconButton, setIcon }, { pick }) {
  const steady = makeSteady(),
    clock = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
  let site = '',
    busy = false,
    done = 0,
    is = null;
  const button = iconButton('photo', 'Take its words and picture', () => {}, { class: 'icon web-take' });
  button.addEventListener('keydown', steady.held);
  button.addEventListener('click', (e) => {
    // A press by a person that was meant for the site that's on the card, not for one that came just then.
    if (e.isTrusted && site && !busy) steady.press(site, () => take(site))(e);
  });
  async function take(host) {
    busy = true;
    draw();
    const good = await pick(host);
    busy = false;
    if (good) {
      clearTimeout(done);
      done = setTimeout(() => {
        done = 0;
        draw();
      }, DONE);
    }
    draw();
  }
  function draw() {
    button.disabled = !site || busy;
    setIcon(
      button,
      done ? 'check' : 'photo',
      is
        ? `Taken from ${is.host} at ${clock.format(is.at)}${is.cut ? ', its first 20,000 characters' : ''}. Press to take it again`
        : 'Take its words and picture, for the cards plugged in below',
    );
  }
  return {
    button,
    /** host: the site whose page is on the card, or ''. taken: { host, at } or null. */
    draw(host, taken) {
      is = taken;
      if (host !== site) {
        site = host;
        steady.drawn([]);
        if (host) requestAnimationFrame(() => site === host && steady.drawn([[host, button]]));
      }
      draw();
    },
    end: () => clearTimeout(done),
  };
}
