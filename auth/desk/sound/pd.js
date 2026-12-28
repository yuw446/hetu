// Pd cards: a Pure Data patch that runs in the browser, as one card. Its inlets, outlets and sliders become sockets
// (pd-patch.js reads them), its sound goes to the speakers and along a cord, and Pd itself runs on the sound thread, sealed
// off from the page (pd-worklet.js). Nothing plays until Play is pressed, and only while its board is open.
import { api } from '../shared/api.js';
import { setText } from '../shared/kit.js';
import { ownId } from '../boards/nest.js';
import { MAX_SOCKETS, missing, patchFiles, readPatch, scaled, share } from './pd-patch.js';
import { takeDrop } from '../shared/take-drop.js';
import { endOf } from '../cards/file-ends.js';
import { loudness } from '../cards/numbers.js';

const BASE = '/desk/pd/1',
  SILENT = 4000,
  SLOW = 20_000; // ms without a word before a patch counts as stuck: once it runs, and while it opens
const NOTES = { down: 'note', up: 'note', knob: 'knob', slide: 'knob', bend: 'bend', press: 'press' };

/** A MIDI card's event as Pd takes it: [what, channel from 0, …], or null for one Pd has no object for. */
export function toPd(e) {
  const what = NOTES[e.kind],
    ch = e.channel - 1,
    seven = (v) => Math.max(0, Math.min(127, Math.round(v * 127)));
  if (!what || !(ch >= 0)) return null;
  if (what === 'note') return ['note', ch, e.note, e.kind === 'up' ? 0 : Math.max(1, seven(e.value))];
  if (what === 'knob') return ['knob', ch, e.kind === 'slide' ? 74 : e.knob, seven(e.value)];
  if (what === 'bend') return ['bend', ch, Math.max(-8192, Math.min(8191, Math.round(e.value * 8191)))];
  return (e.raw?.[0] & 0xf0) === 0xa0 ? ['press one', ch, e.note, seven(e.value)] : ['press', ch, seven(e.value)];
}

/**
 * h: the desk's helpers. pane(id): that pane, if it's on the open board. set(id, change): keep something with it. layout(): the
 * open board's. numberInto(id, inlet): the number coming in, or null. sound: { from(id): the card whose sound is plugged in, if it
 * has some, track(id): a track of it, to stop when done }. off(id, outlet): one of its triggers goes off. hushed(id): whether another card plays its sound out loud.
 */
export function makePd(h, { pane, set, layout, numberInto, sound, off, hushed = () => false }) {
  const { el, fill, iconButton, setIcon } = h;
  const cards = new Map(),
    views = new Set();
  let looping = false,
    wasm = null;
  const engine = () =>
    (wasm ||= fetch(`${BASE}/pd.wasm`)
      .then((r) => {
        if (!r.ok) throw new Error(`Pd: ${r.status}`);
        return r.arrayBuffer();
      })
      .catch((e) => {
        wasm = null;
        throw e;
      }));

  /** patch: what was read of it. at: where each control stands. outs: the number each outlet gave last. */
  const card = (id) => {
    if (!cards.has(id))
      cards.set(id, {
        id,
        state: 'loading',
        problem: '',
        lacks: '',
        files: null,
        patch: null,
        at: new Map(),
        outs: new Map(),
        given: new Map(),
        held: new Map(),
        level: 0,
        turn: 0,
        run: null,
        line: '',
      });
    return cards.get(id);
  };
  const refresh = (id) => {
    for (const v of views) if (v.id === id) v.refresh();
  };
  const volumeOf = (id) => {
    const v = pane(id)?.value;
    return Number.isFinite(v) ? v : 0.6;
  };

  // ---------- the patch ----------
  async function call(id, body) {
    try {
      const r = await api(
        `/desk/api/patches/${ownId(id)}`,
        body
          ? {
              method: 'PUT',
              headers: { 'content-type': 'application/gzip' },
              body: await new Response(
                new Blob([JSON.stringify(body)]).stream().pipeThrough(new CompressionStream('gzip')),
              ).blob(),
            }
          : {},
      );
      return { ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { ok: false, error: 'You seem to be offline.' };
    }
  }
  function read(c, doc) {
    c.files = doc;
    c.patch = readPatch(doc);
    c.lacks = '';
    c.at = new Map(c.patch.controls.map((x) => [x.name, x.value]));
    c.outs.clear();
  }
  async function load(id) {
    const c = card(id),
      mine = ++c.turn,
      r = await call(id);
    if (mine !== c.turn) return;
    if (r.ok) {
      read(c, r);
      c.state = 'off';
    } else {
      c.state = 'none';
      if (r.status !== 404) c.problem = r.error || 'This patch can’t be opened just now.';
    }
    refresh(id);
  }
  /** Take a patch into a card, and keep it. main: the file it's open with (cards/opening.js), when that's where the patch is from. */
  async function use(id, files, main = '') {
    const c = card(id),
      doc = patchFiles(files, main);
    if (doc.problem) {
      c.problem = doc.problem;
      return refresh(id);
    }
    c.problem = '';
    c.asked = true; // the card needn't get the one before any more
    const mine = ++c.turn,
      r = await call(id, doc);
    if (mine !== c.turn || !pane(id)) return;
    if (!r.ok) {
      c.problem = r.error || 'The patch couldn’t be kept. Try again.';
      return refresh(id);
    }
    stop(id);
    read(c, doc);
    c.state = 'off';
    set(id, { title: doc.main.slice(0, -3), ports: c.patch.ports, ...(main ? {} : { opened: undefined }) });
    for (const v of views) if (v.id === id) v.draw();
  }
  function choose(id) {
    const input = el('input', { type: 'file', accept: '.pd', multiple: '' });
    input.addEventListener('change', () => bringFiles(id, input.files));
    input.click();
  }
  const bringFiles = async (id, files) =>
    use(id, Object.fromEntries(await Promise.all([...files].map(async (f) => [f.name, await f.text()]))));
  async function example(id) {
    try {
      const r = await fetch(`${BASE}/bells.pd`);
      if (!r.ok) throw new Error(r.status);
      await use(id, { 'bells.pd': await r.text() });
    } catch {
      card(id).problem = 'The example didn’t arrive. Try again.';
      refresh(id);
    }
  }

  // ---------- running it ----------
  async function start(id) {
    const c = card(id),
      mine = ++c.turn;
    if (!c.patch) return;
    quit(c);
    c.problem = '';
    c.lacks = '';
    c.line = '';
    c.state = 'starting';
    refresh(id);
    let ctx;
    const failed = (text) => {
      if (ctx && ctx.state !== 'closed') ctx.close().catch(() => {});
      if (mine === c.turn) {
        quit(c);
        c.state = 'off';
        c.problem = text;
        refresh(id);
      }
    };
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      ctx.resume().catch(() => {});
    } catch (e) {
      // made while the press still counts
      console.error(e);
      return failed('This browser couldn’t start its sound. Close other tabs that use sound, then try again.');
    }
    try {
      if (!ctx.audioWorklet) return failed('This browser can’t run Pd patches.');
      const [bytes] = await Promise.all([
        engine(),
        ctx.audioWorklet.addModule(new URL('./pd-worklet.js', import.meta.url)),
      ]);
      if (mine !== c.turn) return void ctx.close().catch(() => {});
      const node = new AudioWorkletNode(ctx, 'hetu-pd', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { wasm: bytes, ...c.patch.load },
      });
      // A patch can be far too loud: whatever it does, what's heard is held back.
      const limit = new DynamicsCompressorNode(ctx, { threshold: -6, knee: 3, ratio: 20, attack: 0.002, release: 0.1 }),
        volume = new GainNode(ctx, { gain: volumeOf(id) ** 2 }),
        cord = new MediaStreamAudioDestinationNode(ctx);
      node.connect(limit);
      limit.connect(volume);
      volume.connect(ctx.destination);
      limit.connect(cord);
      c.run = { ctx, node, volume, cord, heard: performance.now(), open: false, from: null, into: null };
      node.onprocessorerror = () => failed('This patch stopped with an error.');
      node.port.onmessage = ({ data }) => {
        if (mine === c.turn) hear(c, data, failed);
      };
      loop();
    } catch (e) {
      console.error('pd card:', e);
      failed('Pd couldn’t start here. Reload the page and try again.');
    }
  }
  /** Something from the patch. */
  function hear(c, m, failed) {
    c.run.heard = performance.now();
    if (m.failed) {
      console.error('pd card:', m.failed);
      return failed('This patch stopped with an error.');
    }
    if ('open' in m) {
      if (!m.open) return failed('Pd couldn’t open this patch.');
      const lacks = missing(m.lines);
      c.lacks = lacks.length
        ? `Not in this Pd, so left out: ${lacks.slice(0, 6).join(', ')}${lacks.length > 6 ? ` and ${lacks.length - 6} more` : ''}.`
        : '';
      c.run.open = true;
      c.state = 'on';
      c.given.clear();
      for (const x of c.patch.controls)
        if (c.at.get(x.name) !== x.value) send(c, { to: `hetu-${x.name}`, value: c.at.get(x.name) }); // moved by hand before
      return refresh(c.id);
    }
    c.level = Math.max(m.level, c.level * 0.85);
    for (const [to, value] of m.said) {
      const name = to.slice(5);
      if (name.endsWith('-is')) c.at.set(name.slice(0, -3), value);
      else if (typeOf(c, name) === 'trigger') off(c.id, name);
      else c.outs.set(name, value);
    }
    for (const to of m.bangs)
      if (typeOf(c, to.slice(5)) === 'trigger') off(c.id, to.slice(5));
      else for (const v of views) if (v.id === c.id) v.flash(to.slice(5, -3));
    const line = m.lines.filter((l) => !l.startsWith('verbose')).at(-1);
    if (line) {
      c.line = line;
      refresh(c.id);
    }
  }
  const typeOf = (c, name) => c.patch.ports.out.find((p) => p.name === name)?.type;
  const send = (c, m) => {
    if (c.run?.open) c.run.node.port.postMessage(m);
  };
  /** Let go of the sound, with no word to the card. */
  function quit(c) {
    const r = c.run;
    c.run = null;
    c.level = 0;
    c.outs.clear();
    c.given.clear();
    c.held.clear();
    if (!r) return;
    r.node.port.onmessage = null;
    r.node.port.postMessage({ stop: true });
    r.into?.track.stop();
    for (const t of r.cord.stream.getTracks()) t.stop();
    r.ctx.close().catch(() => {});
  }
  function stop(id) {
    const c = cards.get(id);
    if (!c) return;
    if (c.run || c.state === 'starting') {
      c.turn++;
      quit(c);
      c.state = 'off';
    }
    refresh(id);
  }

  function move(id, x, value) {
    const c = card(id);
    c.at.set(x.name, value);
    send(c, x.kind === 'button' ? { to: `hetu-${x.name}`, bang: true } : { to: `hetu-${x.name}`, value });
  }

  // ---------- cords ----------
  /** A number from one of its outlets, or null while it's off or has given none. */
  function number(id, port) {
    const c = cards.get(id),
      v = c?.outs.get(port);
    return v === undefined ? null : Math.max(0, Math.min(1, v));
  }
  const hasSound = (id) => cards.get(id)?.state === 'on' && !!cards.get(id).patch.sounds;
  const soundOf = (id) => (hasSound(id) ? cards.get(id).run.cord.stream.getAudioTracks()[0]?.clone() || null : null);
  const loud = (id) => (hasSound(id) ? loudness([cards.get(id).level], 0.5) : null);
  /** Set off the Pd cards plugged into a trigger outlet of any card. outlet: only that one. Answers whether there were some. */
  function fire(id, outlet = null) {
    let any = false;
    for (const x of layout().cables) {
      if (
        x.from !== id ||
        (outlet && x.out !== outlet) ||
        pane(x.to)?.app !== 'pd' ||
        pane(x.to).ports?.in.find((p) => p.name === x.in)?.type !== 'trigger'
      )
        continue;
      any = true;
      const c = cards.get(x.to);
      if (c) send(c, { to: `hetu-${x.in}`, bang: true });
      for (const v of views) if (v.id === x.to) v.flash(x.in);
    }
    return any;
  }
  /** Pass a MIDI card's event on to the patches plugged into it. */
  function midi(id, e) {
    const m = toPd(e);
    if (!m) return;
    for (const x of layout().cables) {
      const c = x.from === id && x.in === 'midi' && cards.get(x.to);
      if (!c?.run?.open) continue;
      if (m[0] === 'note') {
        const key = `${id} ${m[1]} ${m[2]}`;
        if (m[3]) c.held.set(key, { from: id, up: ['note', m[1], m[2], 0] });
        else c.held.delete(key);
      }
      send(c, { midi: m });
    }
  }
  /** Once a frame for each patch that runs: what its cords bring. */
  function bring(c) {
    const quiet = hushed(c.id);
    if (quiet !== !!c.run.quiet) {
      c.run.quiet = quiet;
      c.run.volume.gain.setTargetAtTime(quiet ? 0 : volumeOf(c.id) ** 2, c.run.ctx.currentTime, 0.02);
    } // a custom card plays it out loud instead
    const r = c.run,
      cords = layout().cables.filter((x) => x.to === c.id);
    for (const [key, k] of c.held)
      if (!cords.some((x) => x.from === k.from && x.in === 'midi')) {
        c.held.delete(key);
        send(c, { midi: k.up });
      }
    for (const port of c.patch.ports.in) {
      if (port.type !== 'number') continue;
      const at = numberInto(c.id, port.name);
      if (at === null || Math.abs(at - (c.given.get(port.name) ?? -1)) < 0.0005) continue;
      c.given.set(port.name, at);
      const x = c.patch.controls.find((k) => k.name === port.name);
      send(c, { to: `hetu-${port.name}`, value: x ? scaled(x, at) : at });
    }
    const from = sound.from(c.id);
    if (from !== r.from || (r.into && r.into.track.readyState !== 'live')) {
      r.into?.node.disconnect();
      r.into?.track.stop();
      r.into = null;
      r.from = from;
      const track = from && sound.track(c.id);
      if (track)
        try {
          const node = r.ctx.createMediaStreamSource(new MediaStream([track]));
          node.connect(r.node);
          r.into = { node, track };
        } catch (e) {
          console.error('pd card:', e);
          track.stop();
          c.problem = 'That sound can’t come into a patch in this browser.';
          refresh(c.id);
        }
    }
  }
  function loop() {
    if (!looping) {
      looping = true;
      requestAnimationFrame(frame);
    }
  }
  function frame() {
    for (const c of cards.values()) if (c.run?.open) bring(c);
    for (const v of views) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        views.delete(v);
        continue;
      }
      if (!v.root.closest('.collapsed, .tucked')) v.tick();
    }
    looping = views.size > 0 || [...cards.values()].some((c) => c.run);
    if (looping) requestAnimationFrame(frame);
  }
  // A patch that never ends holds up only its own sound thread. Its card says so and lets go of it.
  setInterval(() => {
    if (document.hidden) {
      for (const c of cards.values()) if (c.run) c.run.heard = performance.now();
      return;
    }
    for (const c of cards.values())
      if (c.run?.ctx.state === 'running' && performance.now() - c.run.heard > (c.run.open ? SILENT : SLOW)) {
        stop(c.id);
        c.problem =
          'Pd stopped answering here, so this card was turned off. If it happens to a patch that worked, reload the page.';
        refresh(c.id);
      }
  }, 1000);

  // ---------- the card ----------
  /** One control of the patch. Answers { row, tick } */
  function control(id, x) {
    const c = card(id),
      driven = (e) => h.driven().show(e, id, x.name),
      name = el('span', { title: x.label }, x.label);
    if (x.kind === 'button') {
      const b = iconButton('aim', x.label, () => move(id, x));
      return {
        row: el('div', { class: 'card-row' }, name, b),
        flash: () => {
          b.classList.add('held');
          clearTimeout(b.off);
          b.off = setTimeout(() => b.classList.remove('held'), 120);
        },
        tick() {},
      };
    }
    if (x.kind === 'switch') {
      const b = iconButton('power', x.label, () => move(id, x, c.at.get(x.name) ? 0 : x.max));
      return {
        row: el('div', { class: 'card-row' }, name, b),
        tick() {
          const on = !!c.at.get(x.name);
          b.classList.toggle('held', on);
          b.setAttribute('aria-pressed', String(on));
          driven(b);
        },
      };
    }
    const free = x.max > 1e36,
      steps = x.kind === 'choice' ? x.max : 1000,
      says = el('output');
    const input = free
      ? el('input', {
          type: 'number',
          step: 'any',
          class: 'pd-number',
          'aria-label': x.label,
          onchange: (e) => move(id, x, Number(e.target.value) || 0),
        })
      : el('input', {
          type: 'range',
          min: '0',
          max: String(steps),
          step: '1',
          'aria-label': x.label,
          oninput: (e) => move(id, x, scaled(x, Number(e.target.value) / steps)),
        });
    const show = (v) => {
      const r = Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v) : Number(v.toPrecision(3));
      return String(r);
    };
    return {
      row: el('label', { class: 'card-row' }, name, input, free ? null : says),
      tick() {
        const v = c.at.get(x.name) ?? 0,
          text = show(v);
        if (free) {
          if (document.activeElement !== input && input.value !== text) input.value = text;
        } else {
          const at = String(Math.round(share(x, v) * steps));
          if (input.value !== at) input.value = at;
          setText(says, text);
          input.setAttribute('aria-valuetext', text);
        }
        driven(input);
        if (x.shows) input.disabled = true;
      },
    };
  }
  function view(p) {
    const id = p.id,
      c = card(id),
      v = { id, rows: [], root: el('div', { class: 'card-root pd-card' }) };
    const off = el('div', { class: 'card-off' }),
      look = el('div', { class: 'card-look text' });
    const said = el('p', { class: 'card-said', role: 'status' }); // a problem, or the last line the patch printed
    const play = iconButton('play', 'Play', () => (c.run || c.state === 'starting' ? stop(id) : start(id)), {
      class: 'icon card-go',
    });
    const volume = el('input', {
      type: 'range',
      min: '0',
      max: '1',
      step: '0.01',
      'aria-label': 'Volume',
      oninput: () => {
        set(id, { value: Number(volume.value) });
        if (c.run && !c.run.quiet)
          c.run.volume.gain.setTargetAtTime(Number(volume.value) ** 2, c.run.ctx.currentTime, 0.02);
      },
    });
    const level = el('span', { class: 'card-fill' }),
      meter = el('div', { class: 'card-row' }, el('span', {}, 'Level'), el('div', { class: 'card-gauge' }, level));
    const loudBar = el('label', {}, el('span', {}, 'Volume'), volume);
    const bar = el(
      'div',
      { class: 'card-bar' },
      play,
      iconButton('folder', 'Open another patch', () => choose(id)),
      loudBar,
    );
    v.root.append(off, look, said, bar);
    takeDrop(v.root, { fits: (type, name) => endOf(name) === 'pd', take: (files) => bringFiles(id, files) });
    v.draw = () => {
      v.rows = (c.patch?.controls || []).map((x) => ({ name: x.name, ...control(id, x) }));
      fill(
        look,
        el('div', { class: 'card-rows' }, meter, ...v.rows.map((r) => r.row)),
        c.patch && !c.patch.sounds && !v.rows.length
          ? el('p', { class: 'card-empty' }, 'No sliders and no sound in this patch.')
          : null,
      );
      v.refresh();
    };
    v.refresh = () => {
      h.turns(id, {
        on: !!c.run || c.state === 'starting',
        busy: c.state === 'starting',
        problem: c.problem,
        flip: c.patch ? () => play.click() : null,
      });
      const has = !!c.patch;
      off.hidden = has;
      look.hidden = said.hidden = bar.hidden = !has;
      if (!has)
        return fill(
          off,
          el(
            'p',
            { role: 'status', class: c.problem ? 'card-said bad' : '' },
            c.state === 'loading'
              ? 'Opening…'
              : c.problem || 'Open or drop in a Pure Data patch: its .pd file, with any others it uses.',
          ),
          ...(c.state === 'loading'
            ? []
            : [
                iconButton('folder', 'Open a patch', () => choose(id), { class: 'icon card-start' }),
                el('button', { type: 'button', onclick: () => example(id) }, 'Try an example'),
              ]),
        );
      const on = c.state === 'on';
      setIcon(play, on || c.state === 'starting' ? 'stop' : 'play', on || c.state === 'starting' ? 'Stop' : 'Play');
      play.setAttribute('aria-busy', String(c.state === 'starting'));
      meter.hidden = loudBar.hidden = !c.patch.sounds;
      volume.value = String(volumeOf(id));
      const bad =
        c.problem ||
        c.lacks ||
        (c.patch.quiet.length
          ? `Only ${MAX_SOCKETS} sockets fit on a side. Without one: ${c.patch.quiet.slice(0, 4).join(', ')}.`
          : '');
      said.textContent = bad || c.line;
      said.classList.toggle('bad', !!bad);
      said.hidden = !said.textContent;
    };
    v.tick = () => {
      level.style.setProperty('--at', String(c.run ? loudness([c.level], 0.5) : 0));
      for (const r of v.rows) r.tick();
    };
    v.flash = (name) => v.rows.find((r) => r.name === name)?.flash?.();
    for (const old of views) if (old.id === id) views.delete(old);
    views.add(v);
    v.draw();
    if (c.state === 'loading' && !c.asked) {
      c.asked = true;
      load(id).then(() => {
        for (const x of views) if (x.id === id) x.draw();
      });
    }
    loop();
    return v.root;
  }
  /** Only these panes are still on the open board. */
  function keep(ids) {
    for (const c of [...cards.values()])
      if (!ids.has(c.id)) {
        c.turn++;
        quit(c);
        cards.delete(c.id);
      }
  }
  return { view, use, read: number, soundOf, hasSound, loud, fire, midi, keep };
}
