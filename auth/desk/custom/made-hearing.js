import { heldIn, saysEnds } from '../cards/number-rules.js';
import { MAX_CONTROLS, safeControls, safeDisplays } from '../cords/patch.js';
import { endsNow, sayEnds } from '../cords/live-ends.js';
import { seenIn } from '../cards/shape-rules.js';
import { get } from '../shared/parts.js';
import { REST_AFTER } from './asked.js';
import { ownName } from '../cards/dress.js';
import { pressedIn } from '../notes/note-lines.js';
import { safe, keyboard } from '../settings/safe.js';
import { SAVES } from './room.js';
import { makeDroppingIn } from './dropping-in.js';
// What a custom card's page tells the desk, message by message.

const MAX_SHOWS = 12, // pictures of notes drawn over one card
  HAND = 1000; // ms after a control of the card was turned on a stack's front, in which what it saves is theirs

export function makeHearing(kit) {
  const {
    h,
    cardSteps,
    look,
    draws,
    up,
    video,
    pinch,
    placed,
    fieldMenu,
    mods,
    probe,
    away,
    views,
    turns,
    outs,
    numbers,
    called,
    watching,
    signals,
    power,
    heard,
    outlet,
    inlets,
    changedSoon,
    textOf,
    setName,
    keepPace,
    may,
    p,
    looks,
    v,
    complain,
  } = kit;
  /** The card's own name. A new one shows a moment later, so code that counts in its name doesn't redraw the bar on every frame. */
  let naming = 0,
    next = '';
  function callIt(name) {
    next = ownName(name);
    naming ||= setTimeout(() => {
      naming = 0;
      if (!v.root.isConnected || (called.get(p.id) || '') === next) return;
      setName(p.id, next);
      if (!v.trial) kit.later('name', () => ({ called: called.get(p.id) || '' }));
    }, 250);
  }
  /** Whether the card may ask for a menu there now. Only the card they're in can, one menu at a time. */
  const mayMenu = (m) => turns.may(p.id) && Array.isArray(m.at) && m.at.every(Number.isFinite);
  /** That place on the desk, which stays over the card. */
  function placeOf(m) {
    const r = v.frame.getBoundingClientRect(),
      by = r.width / v.frame.offsetWidth || 1,
      within = (n, a, b) => Math.max(a, Math.min(b, n));
    return { x: within(r.left + m.at[0] * by, r.left, r.right), y: within(r.top + m.at[1] * by, r.top, r.bottom) };
  }
  /** The menu it asked for is gone. For a moment after one they closed, its page leaves a right click to the browser. */
  function menuGone(chosen) {
    turns.closed(p.id, chosen);
    if (chosen) return;
    v.port?.postMessage({ menus: false });
    setTimeout(() => v.port?.postMessage({ menus: true }), REST_AFTER);
  }
  /** A right click in one of its text fields. */
  function textMenu(v, m) {
    if (document.activeElement !== v.frame || !mayMenu(m)) return;
    turns.opened(p.id);
    fieldMenu(p.id, m, {
      frame: v.frame,
      closed: menuGone,
      ...placeOf(m),
      tell: (text) => v.port?.postMessage({ text }),
    });
  }
  /** A press on a control that a cord moves, or so its page says: the desk says where its value comes from. */
  function whose(m) {
    if (!keyboard.holds(v.frame) || !mayMenu(m)) return;
    const { x, y } = placeOf(m);
    if (h.driven().tell(p.id, m.whose, x, y, { asked: 'stood', closed: menuGone })) turns.opened(p.id);
  }
  /** A press on the name of a setting that this shape has its own value for. */
  function ownMenu(m) {
    if (!keyboard.holds(v.frame) || !mayMenu(m)) return;
    const { x, y } = placeOf(m);
    if (h.shaping?.()?.tell(p.id, m.own, x, y, { asked: 'stood', closed: menuGone })) turns.opened(p.id);
  }
  const filesOver = makeDroppingIn({
    root: v.root,
    name: () => called.get(p.id) || p.title || 'This card',
    flash: h.flash,
  });
  /** What of a message counts while they're on another board: what the card gives out, what it saves, and how it keeps its pace. How it looks waits until they're back,
   *  its requests too (pass), and anything else is dropped. A new kind of message is dropped until it's named here. */
  function aside(m) {
    const n = Number.isInteger(m.n) ? m.n : undefined;
    if (typeof m.out === 'string') {
      if (outlet(p.id, m.out)?.type !== 'video' && !m.picture) return { out: m.out, value: m.value, n };
      m.picture?.close?.();
      v.port?.postMessage({ sent: true });
      return null;
    }
    if (typeof m.save === 'string') return { save: m.save, untouched: m.untouched };
    if (typeof m.problem === 'string') return { problem: m.problem };
    if (typeof m.framed === 'string') return { framed: m.framed };
    if (m.slow) return { slow: true };
    if (m.sheet) return { sheet: m.sheet }; // it says so only once
    if (m.ask && typeof m.ask === 'object') return { ask: m.ask };
    if (m.store && typeof m.store === 'object') return { store: m.store };
    if (m.tick && typeof m.tick === 'object')
      kit.answer(v.port, Number(m.tick.n), { value: 'A card ticks a box only when someone presses in it.' });
    if (m.pictures && typeof m.pictures === 'object')
      kit.answer(v.port, Number(m.pictures.n), { error: 'A card gets pictures only while its board is open.' });
    if (m.file && typeof m.file === 'object')
      kit.answer(v.port, Number(m.file.n), { error: 'A card gets files only while its board is open.' });
    if (m.draw && typeof m.draw === 'object') v.port?.postMessage({ drawn: { n: Number(m.draw.n), wait: true } }); // drawn once they're back
    if (m.seen) v.looking = false;
    for (const k of ['shows', 'photo', 'name', 'look']) if (k in m) v.kept.set(k, { [k]: m[k] });
    return null;
  }
  /** Something from the card's code, which could be anything. */
  function take(m) {
    probe?.heard(p.id, m);
    if ('gauged' in m) {
      v.gauge?.(m.gauged);
      return void kit.loadHear?.(p.id, m.gauged);
    } // figures that are only drawn, also of a card in the background
    if (m.lost) return v.lost();
    if (away(p.id) && !(m = aside(m))) return;
    if (m.still) return void v.stills?.get(m.still.n)?.(m.still.picture);
    if (m.visited) return void v.visits?.get(m.visited.n)?.(m.visited);
    if (m.measured && typeof m.measured === 'object') {
      const go = v.asked;
      v.asked = null;
      return void go?.(m.measured);
    }
    if (m.live) return void (v.trial || v.live?.(m.live)); // friends/leading.js, while it's shown
    if (m.points) return void v.points?.(m.points); // and where the pointer is in it
    if (m.sound) return heard?.take(p.id, m.sound);
    if (m.slow) {
      v.slow = v.rests;
      return keepPace();
    }
    if (typeof m.framed === 'string') {
      v.framed = m.framed;
      return keepPace();
    }
    if (Array.isArray(m.controls)) {
      // the sliders and pads in it that a cord can go into (sides.js), and where they are
      const its = m.controls.slice(0, MAX_CONTROLS),
        all = safeControls(
          its.map((c) => ({ ...c, name: `at-${c?.name}` })),
          'made',
          true,
        ),
        at = new Map(its.map((c) => [`at-${c?.name}`, c?.value]));
      v.controls = all.filter((c) => c.type !== 'text');
      v.fields = all.filter((c) => c.type === 'text');
      v.values = new Map(
        all.map((c) => [
          c.name,
          c.type === 'text'
            ? String(at.get(c.name) ?? '').slice(0, 4000)
            : Number.isFinite(at.get(c.name))
              ? Math.max(0, Math.min(1, at.get(c.name)))
              : null,
        ]),
      );
      const placesOf = (list, called) =>
        new Map(
          list
            .filter((c) => Array.isArray(c?.at) && c.at.length === 4 && c.at.every(Number.isFinite))
            .map((c) => [called(c), { x: c.at[0], y: c.at[1], w: c.at[2], h: c.at[3], round: Number(c.round) || 0 }]),
        );
      v.places = placesOf(its, (c) => `at-${c.name}`);
      v.displays = safeDisplays(m.displays);
      v.showing = placesOf(
        v.displays.map((d) => m.displays.find((x) => x?.name === d.name)),
        (d) => d.name,
      );
      return placed(p.id);
    }
    if (typeof m.out === 'string' && !v.trial && safe.on() && !may(v)) return void m.picture?.close?.(); // led somewhere new since their yes
    const told = typeof m.out === 'string' && m.picture === undefined && outlet(p.id, m.out);
    if (told) for (const w of watching) w(p.id, told, m.value);
    else if (typeof m.problem === 'string') for (const w of watching) w(p.id, null, m.problem);
    if (typeof m.problem === 'string') return complain(m.problem.slice(0, 500));
    if (m.ask && typeof m.ask === 'object') return kit.ask(m.ask);
    if (m.pictures && typeof m.pictures === 'object') return void kit.pictures(m.pictures);
    if (m.file && typeof m.file === 'object') return void v.file(m.file);
    if (m.store && typeof m.store === 'object') return void kit.store(m.store);
    if (m.tick && typeof m.tick === 'object') return kit.tickHere(m.tick);
    if (Array.isArray(m.shows)) {
      v.shows = m.shows
        .slice(0, MAX_SHOWS)
        .filter(
          (x) =>
            typeof x?.in === 'string' &&
            Array.isArray(x.at) &&
            x.at.length === 4 &&
            x.at.every((n) => Number.isFinite(n) && Math.abs(n) < 10_000),
        );
      return v.drawShows();
    }
    if (m.ends && typeof m.ends === 'object') {
      const { name } = m.ends;
      if (typeof name !== 'string' || outlet(p.id, name)?.type !== 'number')
        return complain('hetu.ends takes the name of a number outlet.');
      return sayEnds(p.id, name, m.ends)
        ? undefined
        : complain(`hetu.ends: "${name}" takes { from, to }, two numbers, from below to.`);
    }
    if (m.pinch) return pinch(v.frame, m.pinch);
    if (m.press) return up(p.id);
    if (typeof m.files === 'string') return filesOver(m.files);
    if (m.refused) return h.clamping?.().refuse(p.id);
    if (m.sheet && typeof m.sheet === 'object') return void h.sheets()?.said(v, m.sheet);
    if (typeof m.whose === 'string') return whose(m);
    if (typeof m.own === 'string') return ownMenu(m);
    if (m.named) return v.shaped.named(m.named);
    if (m.draw && typeof m.draw === 'object') {
      const port = v.port,
        n = Number(m.draw.n),
        answer = (r) => {
          if (v.port === port) port?.postMessage({ drawn: { n, ...r } });
        };
      return draws && v.part ? void draws.ask(p.id, m.draw).then(answer, () => answer({})) : answer({ none: true });
    }
    if ('look' in m) {
      if (!look || !v.part || v.trial) return;
      if (v.lookRow) return void v.lookRow.take(m.look);
      const first = !v.lookSaid;
      v.lookSaid = m; // the last one before the row's file has come
      if (first)
        get('custom/look-row.js').then(
          ({ makeLookRow }) => {
            if (!views.has(v)) return;
            v.lookRow ||= makeLookRow(h, { look, root: looks, card: p.id, given: () => v.whose?.given });
            if (v.lookSaid) v.lookRow.take(v.lookSaid.look);
          },
          () => {
            v.lookSaid = null;
          },
        );
      return;
    }
    if (m.mod) {
      if (!v.mod) {
        v.mod = true;
        v.modded();
      }
      return;
    }
    if (m.at) return void mods()?.fromCard(v.frame, m);
    if (m.menu && typeof m.menu === 'object') return textMenu(v, m.menu);
    if ('photo' in m) {
      v.photo =
        Array.isArray(m.photo) &&
        m.photo.length === 4 &&
        m.photo.every((n) => Number.isFinite(n) && Math.abs(n) < 10_000)
          ? m.photo
          : null;
      return v.item();
    }
    if (typeof m.name === 'string') return safe.on() && !v.trial && !may(v) ? undefined : callIt(m.name);
    if (m.seen) {
      v.looking = false;
      return;
    }
    if (m.hears === 'changed') return void (v.hearsChanged = true);
    if (m.took) return v.took?.(m.took);
    if (typeof m.save === 'string') {
      if (v.telling) return; // of the state that was just replaced (made-saved.js)
      if (m.save.length > SAVES) return complain(`hetu.save: a card can save ${SAVES} characters.`);
      let next;
      try {
        next = JSON.parse(m.save);
        v.savedAs = '';
      } catch {
        return;
      }
      if (v.trial) return void (v.state = next); // what the card had saved stays, whatever code is tried in it
      const pressing = !!v.pressing,
        hers = keyboard.holds(v.frame) && (pressing || pressedIn(v.frame));
      const byHand = hers || performance.now() - (v.byHand ?? -HAND) < HAND,
        [was, now] = v.shaped.saved(next, byHand, m.untouched);
      mods()?.saved(p.id, seenIn(now));
      if (byHand) cardSteps?.saved(p.id, was, now, pressing);
      // Whether they did something in it just now only decides how its older saves are kept (src/custom/card-saves.js). A save still waiting may have been theirs.
      const by = hers ? 'you' : kit.waiting.get('state')?.by || 'itself',
        version = v.version,
        turn = v.savedTurn;
      return kit.later(
        'state',
        Object.assign(() => ({ state: JSON.stringify(now), version, by, turn }), { by }),
      );
    }
    const port =
        typeof m.out === 'string' &&
        (outlet(p.id, m.out) || inlets(p.id).find((x) => x.name === m.out && x.type === 'power')),
      answer = (no) => {
        if (Number.isInteger(m.n)) v.port?.postMessage({ reply: { n: m.n, value: no } });
      };
    if (port?.type !== 'trigger') answer('');
    if (!port) {
      m.picture?.close?.();
      if (typeof m.out === 'string') complain(`hetu.send: there’s no outlet called "${m.out.slice(0, 40)}".`);
      return;
    }
    if (port.type === 'video') {
      if (m.picture instanceof ImageBitmap) video.picture(p.id, m.picture);
      else complain('hetu.send: a video outlet takes a canvas.');
      return v.port?.postMessage({ sent: true });
    }
    if (m.picture) {
      m.picture.close?.();
      v.port?.postMessage({ sent: true });
      return complain(`hetu.send: "${port.name}" gives out ${port.type}, not a canvas.`);
    }
    if (m.value === null && port.type !== 'number') m.value = 'null'; // only a number can be nothing
    if (port.type === 'number') {
      const n = Number(m.value);
      if (m.value === null) numbers.delete(`${p.id} ${port.name}`);
      else if (Number.isFinite(n)) numbers.set(`${p.id} ${port.name}`, heldIn(n, endsNow(p.id, port)));
      else complain(`hetu.send: "${port.name}" takes a number from ${saysEnds(endsNow(p.id, port))}.`);
    } else if (port.type === 'touch' || port.type === 'light') {
      const no = signals.send(p.id, port.name, port.type, m.value);
      if (no) complain(`hetu.send: ${no}`);
    } else if (port.type === 'power') {
      const no = power.send(p.id, port.name, m.value);
      if (no) complain(`hetu.send: ${no}`);
    } else if (port.type === 'text') {
      const text = String(m.value ?? '').slice(0, SAVES);
      if (textOf(p.id, port.name) === text) return;
      outs.set(p.id, { ...outs.get(p.id), [port.name]: text });
      changedSoon();
    } else kit.trigger(port.name, m.busy).then(answer);
  }

  return { take };
}
