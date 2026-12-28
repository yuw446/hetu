// Harmless controls that an agent presses or sets without a yes: the page's side (src/agents/harmless.js decides, harmless.js has the rule).
//
// The server says what waits, with everything else about the connected AIs (ais.js). A page that has the card's board open takes one, does it as a hand on the
// control would, and says how that went in one word of the server's own. It can only refuse: when the person has a hand on the card or had one a moment
// ago, a cord sets the control, the card's code is being edited, no sound plays, or this page knows of a cord that the server didn't.
import { aboutToChange } from '../boards/changed.js';
import { joined } from '../boards/nest.js';
import { api } from '../shared/api.js';
import { limitsOf } from '../cards/number-rules.js';
import { risksOf } from './harmless.js';

const HAND = 3000, // ms after a person's hand on a card in which an agent leaves it be
  SHOWN = 900; // ms the card is seen to be in use
/** What this page tells the rest of the desk when the server said what waits: ais.js sends it, this hears it. */
const PRESSES = 'hetu:presses';

/** Whether a person's hand is on a card, or was a moment ago. A custom card's page says so itself (made.js). */
function watchHands(view) {
  const at = new Map();
  let down = '';
  const cardOf = (e) => e.target?.closest?.('.pane[data-id], [data-piece-of]'),
    idOf = (n) => n?.dataset.pieceOf || n?.dataset.id || '';
  const saw = (e) => {
    if (!e.isTrusted) return;
    const id = idOf(cardOf(e));
    if (e.type === 'pointerdown') down = id;
    if (e.type === 'pointerup' || e.type === 'pointercancel') {
      if (down) at.set(down, performance.now());
      down = '';
    } else if (id) at.set(id, performance.now());
  };
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'wheel', 'input'])
    addEventListener(type, saw, { capture: true, passive: true });
  return (id) => {
    const v = view(id),
      last = Math.max(at.get(id) ?? -Infinity, v?.touched ?? -Infinity, v?.byHand ?? -Infinity);
    return down === id || !!v?.pressing || performance.now() - last < HAND;
  };
}

/** desk: what serving.js has of it. */
export function makePressing(desk) {
  const { S, dirty, flush, paneById, paneEls, made, front, notHers, helpers } = desk,
    page = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join(''),
    taken = new Set(),
    view = (id) => made.here?.viewOf(id),
    onHand = watchHands(view);
  const send = async (body) => {
    try {
      const r = await api('/desk/api/ais/presses', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, page }),
      });
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const lit = (id, on) => paneEls.get(id)?.classList.toggle('in-use', on);
  /** Whether sound plays here: a Volume card that the person pressed Play on. */
  const plays = () =>
    S.boards.some((b) => b.layout.panes.some((p) => p.app === 'volume' && desk.synthOf().here?.on(p.id)));

  /** A custom card's inlet or one of its own controls. */
  async function pressMade({ card, port, type, own, value, version }) {
    const v = view(card);
    if (v?.trial) return { how: 'editing' };
    if (!v?.port || !made.here.runs(card)) return { how: 'asleep' };
    if (v.version !== version) return { how: 'changed' };
    if (!own) {
      // It's over when it was put in. What the card gives out by it is nobody's to wait for.
      const r = await Promise.race([
        made.here.use([{ card, port, type, value }], [], new Set([card])),
        new Promise((go) => setTimeout(go, 300, { ok: true })),
      ]);
      return { how: r.ok ? 'ok' : 'asleep' };
    }
    const controls = made.here.controls(card) || [],
      c = controls.find((x) => x.name === port);
    if (c?.type !== type) return { how: 'control', controls };
    if (v.held?.has(port.slice(3))) return { how: 'driven' };
    if (type === 'number') v.values?.set(port, value);
    // Not made.turn(): that's for a hand, and what the card saves by it would count as the person's.
    v.port.postMessage({ hand: port.slice(3), ...(type === 'number' ? { value } : {}) });
    return { how: 'ok' };
  }
  async function press(run) {
    if (dirty.size) await flush(); // the zoom or another card may wait to be saved: that's no reason to refuse, and the rule below reads the board as it is here
    const p = paneById(run.card);
    if (!p || dirty.size) return { how: 'changed' };
    if (risksOf(joined(S.boards, true), run.card, { card: () => [] }).length) return { how: 'changed' };
    if (helpers.clamping?.().clamped(run.card)) return { how: 'clamped' };
    if (run.names)
      return view(run.card)?.port ? { how: 'ok', controls: made.here.controls(run.card) || [] } : { how: 'asleep' };
    if (onHand(run.card)) return { how: 'hand' };
    if (run.sound && !plays()) return { how: 'silent' };
    aboutToChange([run.card]);
    if (p.app === 'made') return pressMade(run);
    if (p.app === 'button') {
      const b = paneEls.get(run.card)?.querySelector('.card-press');
      if (!b || b.disabled) return { how: 'busy' };
      b.click();
      return { how: 'ok' };
    }
    const it = await front.come(),
      piece = { card: run.card, control: run.port, type: run.type },
      { low, high } = p.app === 'slider' ? limitsOf(p) : { low: 0, high: 1 };
    if (run.type === 'number' && it.read(piece)?.fed) return { how: 'driven' };
    notHers(() => it.write(piece, (run.value - low) / (high - low)));
    if (run.type === 'number') await flush();
    return { how: 'ok' };
  }
  async function take({ id }) {
    taken.add(id);
    if (dirty.size) await flush(); // the server judges the board as it's saved
    const r = await send({ take: id });
    if (!r?.run) return;
    lit(r.run.card, true);
    let how;
    try {
      how = await press(r.run);
    } catch (e) {
      console.error(e);
      how = { how: 'failed' };
    }
    setTimeout(lit, SHOWN, r.run.card, false);
    await send({ done: id, ...how });
  }
  addEventListener(PRESSES, ({ detail: waits }) => {
    for (const id of taken) if (!waits.some((w) => w.id === id)) taken.delete(id);
    for (const w of waits) if (!taken.has(w.id) && w.board === S.current && paneById(w.card)) take(w);
  });
}
