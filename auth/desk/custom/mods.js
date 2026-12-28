// Mods: custom cards that change Hetu itself in this browser, as with a cursor of one's own and a trail of pixels behind it. A mod is made and
// changed as any custom card is (made.js); its card has a switch, drawn by the desk, that puts it to use everywhere in Hetu.
//
// What's put to use runs in a sealed frame of its own, out of sight. It's told where the pointer is, whether it's pressed, and light or dark, and
// nothing else. It answers with marks and cursor pictures, as numbers and colours, which marks.js checks and draws. So it can't read the page or
// put anything on it that could be pressed or read.
//
// It can't cover what Hetu asks either. The marks lie right over the board, so under every bar, menu, panel and window, also ones made later. A question
// inside a card carries data-asks, and no mark is drawn that touches it, looked up each time marks are drawn. Marks are only taken as the answer to a
// move, soon after it. There, and while a window is open, a mod is told nothing and the browser's own cursor comes back. Its requests, what it saves and what it gives out go nowhere.
//
// On or off is kept in this browser, never by an agent. None runs unless developer mode is on, nor in safe mode. One that stops answering is put out of use.
import { seenIn } from '../cards/shape-rules.js';
import { api } from '../shared/api.js';
import { frameName } from '../settings/scheme.js';
import { keyboard } from '../settings/safe.js';
import { cleanMarks, cleanCursor, makeTrail, makeCursors } from './marks.js';
import { noRoom } from './room.js';

const KEY = 'hetu-mods',
  BUSY = 'hetu-mods-busy',
  TOLD = 'hetu-mods-told',
  MOST = 3,
  SILENT = 5000,
  RECENT = 300,
  OFTEN = 100,
  CALM = 10_000,
  SLOW = 2000;
/** Where Hetu asks them something: a mod is away there. A card that waits for an answer is one as a whole. */
export const ASKS = '[data-asks], .pane.asking, dialog, [role="dialog"], [role="alertdialog"]';

/** What's kept: { off, list: [{ made, version, name, card }] }. disk(): where. of: Work keeps its own under names of its own, so neither profile sees the other's. */
export function keptMods(disk = () => localStorage, of = '') {
  let here = { off: false, list: [] };
  const id = (x) => typeof x === 'string' && x.length > 0 && x.length < 100;
  try {
    const x = JSON.parse(disk().getItem(KEY + of));
    if (Array.isArray(x?.list))
      here = {
        off: !!x.off,
        list: x.list
          .filter((m) => id(m?.made) && Number.isInteger(m.version) && id(m.card))
          .slice(0, MOST)
          .map((m) => ({
            made: m.made,
            version: m.version,
            name: String(m.name || 'A mod').slice(0, 100),
            card: m.card,
          })),
      };
  } catch {}
  return {
    get now() {
      return here;
    },
    set(next) {
      here = next;
      try {
        disk().setItem(KEY + of, JSON.stringify(next));
      } catch {}
    },
    busy(on) {
      try {
        if (on) disk().setItem(BUSY + of, '1');
        else disk().removeItem(BUSY + of);
      } catch {}
    },
    hung() {
      try {
        return !!disk().getItem(BUSY + of);
      } catch {
        return false;
      }
    },
    /** Whether they were told that theirs rest without developer mode, which is said once. */
    get told() {
      try {
        return !!disk().getItem(TOLD + of);
      } catch {
        return true;
      }
    },
    set told(yes) {
      try {
        if (yes) disk().setItem(TOLD + of, '1');
        else disk().removeItem(TOLD + of);
      } catch {}
    },
  };
}

/**
 * h: the desk's helpers. safe: whether safe mode is on. dev(): whether developer mode is, now. still, dark: media queries. scheme(): the theme they chose. flash(text): say something. changed(): what's in use is others now, for the cards.
 * sealed(): whether this browser seals custom cards. heal(): start the custom cards again that one stopped. ownId(id): a card's own id. addStarter(): put the Pixel trail card on the board; answers what went wrong, or ''. of: which profile's (keptMods).
 */
export function makeMods(
  { el, iconButton },
  { safe, dev = () => false, still, dark, scheme = () => '', flash, changed, heal, sealed, ownId, addStarter, of = '' },
) {
  const kept = keptMods(undefined, of),
    running = new Map(); // artifact → { frame, port, waits, since, cursor }
  const canvas = el('canvas', { class: 'mod-marks', 'aria-hidden': 'true', hidden: true }),
    home = el('div', { hidden: true, 'aria-hidden': 'true' });
  document.body.append(canvas, home);
  /** Where the places that ask are now, in the window's px. */
  const asking = () =>
    [...document.querySelectorAll(ASKS)].map((n) => n.getBoundingClientRect()).filter((r) => r.width && r.height);
  const trail = makeTrail(canvas, { avoid: asking }),
    cursors = makeCursors(document, ASKS);
  const known = new Map(); // the mods that were in use since this page opened
  let lately = [],
    next = null,
    from = null,
    shown = '',
    over = null,
    drawn = -OFTEN,
    soon = 0; // over: what the desk itself last saw the pointer on

  const get = async (path) => {
    try {
      const r = await api(`/desk/api/made${path}`);
      return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { ok: false };
    }
  };
  const on = () => !safe && dev() && !kept.now.off;
  const rests = () => (safe ? 'Safe mode is on, so mods rest' : dev() ? '' : 'Mods need Developer mode, in Settings');

  // ---------- running ----------
  async function start(m) {
    stop(m.made);
    const r = { frame: null, port: null, waits: 0, since: 0, cursor: {} };
    running.set(m.made, r);
    const [a, card] = await Promise.all([get(`/${m.made}`), get(`/cards/${ownId(m.card)}`)]);
    if (running.get(m.made) !== r) return;
    if (!a.ok || a.held) return stop(m.made);
    r.newer = a.version !== m.version;
    r.state = seenIn(card.state);
    r.frame = el('iframe', {
      src: `/desk/made/${m.made}/${m.version}?${a.edition}`,
      name: frameName(r.state, scheme()),
      title: m.name,
      tabindex: '-1',
      sandbox: 'allow-scripts',
      referrerpolicy: 'no-referrer',
    });
    if (keyboard.asking()) {
      await keyboard.clear();
      if (running.get(m.made) !== r) return;
    }
    keyboard.never(r.frame, {
      stop: () => putOut(m.made, 'kept taking the keyboard'),
      out: () => stop(m.made),
      back: () => run(),
    });
    r.up = true;
    r.since = performance.now();
    busy();
    home.append(r.frame);
    r.late = setTimeout(() => {
      if (running.get(m.made) === r && r.up) silent(m.made);
    }, 4 * SILENT);
  }
  function stop(made) {
    const r = running.get(made);
    if (!r) return;
    clearTimeout(r.late);
    clearTimeout(r.check);
    clearTimeout(r.again);
    r.port?.close();
    r.frame?.remove();
    running.delete(made);
    busy();
    draw();
  }
  /** Noted from a mod's start to its first answer to a move, and then while it's in use: where a mod shares the page's process, code that never ends takes
   *  the page along, and the note is still there next time. Firefox may lose what's written just before that, so the note comes early and goes late. */
  let noted = false,
    calm = 0,
    stuck = false; // stuck: the page is going away with a mod that didn't answer, so the note stays
  function note(yes) {
    if (stuck) return;
    clearTimeout(calm);
    calm = 0;
    if (yes !== noted) {
      noted = yes;
      kept.busy(yes);
    }
  }
  function busy() {
    const all = [...running.values()];
    if (document.hidden || !all.length) note(false);
    else if (all.some((r) => r.up || r.waits || !r.proven)) note(true);
    else if (noted) calm ||= setTimeout(() => note(false), CALM);
  }
  function check(made, r) {
    r.check = 0;
    if (running.get(made) !== r || !r.waits) return;
    const left = SILENT - (performance.now() - r.since);
    if (left > 0) r.check = setTimeout(() => check(made, r), left + 50);
    else silent(made);
  }
  /** Out of use, and said why. */
  function putOut(made, why) {
    const m = kept.now.list.find((x) => x.made === made);
    stop(made);
    kept.set({ ...kept.now, list: kept.now.list.filter((x) => x.made !== made) });
    if (m) flash(`“${m.name}” ${why}, so it’s no longer used as a mod.`);
    changed();
  }
  function silent(made) {
    // Chrome runs every sealed frame in one process, so this one's code can hold up the others, and the custom cards. It ends once all of them are gone.
    for (const x of [...running.keys()]) stop(x);
    putOut(made, 'stopped answering');
    setTimeout(() => {
      heal();
      run();
    }, 4000); // by then the cards it stopped are known (made.js)
  }
  addEventListener('message', (e) => {
    if (e.origin !== 'null' || e.data?.hetu !== 'hello' || !e.ports[0]) return;
    for (const [made, r] of running)
      if (r.frame?.contentWindow === e.source) {
        r.port?.close();
        r.port = e.ports[0];
        r.waits = 0;
        r.port.onmessage = ({ data }) => {
          if (data && typeof data === 'object') take(made, r, data);
        };
        r.port.postMessage({ scheme: scheme() });
        r.port.postMessage({ run: true });
        r.port.postMessage({ start: r.state });
        r.port.postMessage({ ping: 'up' });
      }
  });
  /** They chose another theme. */
  const dress = () => {
    for (const r of running.values()) r.port?.postMessage({ scheme: scheme() });
  };
  /** Something from a mod's code, which could be anything. All but these is left alone. */
  function take(made, r, m) {
    if (running.get(made) !== r) return;
    if (m.alive) {
      r.up = false;
      clearTimeout(r.late);
      busy();
      changed();
    }
    if (m.store)
      return r.port.postMessage({
        reply: { n: Number(m.store.n), ...noRoom(m.store, 'As a mod, a card keeps nothing.') },
      });
    if ('cursor' in m) {
      r.cursor = cleanCursor(m.cursor);
      draw();
    }
    if (m.marks && r.waits) {
      // one answer for each move, and only while it's fresh
      const now = performance.now();
      r.waits--;
      r.since = now;
      r.proven = true;
      busy();
      if (next !== 'away' && !still.matches)
        trail.add(
          cleanMarks(
            m.marks,
            lately.filter((x) => now - x.at < RECENT),
          ),
        );
    }
  }
  /** The cursor of the one that was put to use last. Each new one is written into the page's styles, so a mod gets a few a second. */
  function draw() {
    const wait = drawn + OFTEN - performance.now();
    if (wait > 0) {
      soon ||= setTimeout(() => {
        soon = 0;
        draw();
      }, wait);
      return;
    }
    drawn = performance.now();
    const all = kept.now.list.map((m) => running.get(m.made)?.cursor).filter((c) => c && Object.keys(c).length),
      now = all.at(-1) || null,
      key = JSON.stringify(now);
    if (key !== shown) {
      shown = key;
      cursors.set(now);
    }
    changed();
  }

  // ---------- the pointer ----------
  const away = (target) => !!document.querySelector('dialog:modal') || !!target?.closest?.(ASKS);
  const live = () => !still.matches && [...running.values()].some((r) => r.port && !r.up);
  function tell(p) {
    const now = performance.now();
    lately = [...lately.filter((x) => now - x.at < RECENT), { ...p, at: now }];
    for (const [made, r] of running)
      if (r.port && !r.up && r.waits < 3) {
        if (!r.waits++) r.since = now;
        r.check ||= setTimeout(() => check(made, r), SILENT);
        r.port.postMessage({ moves: [{ ...p, dark: dark.matches }] });
      }
    busy();
  }
  /** The pointer is somewhere, in the window's own px. One move a frame goes on to the mods. */
  function moved(x, y, kind, down, target) {
    if (!live()) return;
    if (away(target)) {
      if (from) trail.clear();
      from = null;
      next = 'away';
      return;
    }
    const first = !next || next === 'away';
    next = { x, y, kind, down };
    if (first)
      requestAnimationFrame(() => {
        const n = next;
        next = null;
        if (!n || n === 'away') return;
        if (from && from.x === n.x && from.y === n.y) return;
        tell({ ...n, px: from?.x ?? n.x, py: from?.y ?? n.y, press: false });
        from = n;
      });
  }
  function pressed(x, y, kind, target) {
    if (!live()) return;
    if (away(target)) {
      trail.clear();
      from = null;
      next = 'away';
    } else {
      if (next === 'away') next = null;
      if (kind === 'touch') from = null;
      tell({ x, y, px: x, py: y, kind, down: true, press: true });
      from = { x, y };
    }
  }
  const opts = { capture: true, passive: true };
  for (const t of ['pointerover', 'pointermove', 'pointerdown'])
    addEventListener(
      t,
      (e) => {
        if (e.isPrimary) over = e.target;
      },
      opts,
    );
  addEventListener(
    'pointerout',
    (e) => {
      if (e.isPrimary && !e.relatedTarget) over = null;
    },
    opts,
  );
  addEventListener(
    'pointermove',
    (e) => {
      if (e.isPrimary && running.size) moved(e.clientX, e.clientY, e.pointerType, e.buttons > 0, e.target);
    },
    opts,
  );
  addEventListener(
    'pointerdown',
    (e) => {
      if (e.isPrimary && running.size) pressed(e.clientX, e.clientY, e.pointerType, e.target);
    },
    opts,
  );
  document.documentElement.addEventListener('pointerleave', () => {
    from = null;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leave();
    else stuck = false;
    busy();
  });
  addEventListener('pagehide', () => {
    leave();
    note(false);
  });
  addEventListener('pageshow', () => {
    stuck = false;
    busy();
  });
  /** Closing a tab ends code that never ends in Firefox, and then the page still gets here. */
  function leave() {
    const now = performance.now();
    if ([...running.values()].some((r) => (r.up || r.waits) && now - r.since > SLOW)) {
      note(true);
      stuck = true;
    }
    trail.clear();
    from = null;
    for (const r of running.values()) r.waits = 0;
  }
  still.addEventListener('change', () => {
    if (still.matches) trail.clear();
    changed();
  });

  // ---------- on and off ----------
  const same = (m) => kept.now.list.find((x) => x.made === m.made);
  const run = () => {
    for (const made of [...running.keys()]) if (!on() || !same({ made })) stop(made);
    if (on()) for (const m of kept.now.list) if (!running.has(m.made)) start(m);
    changed();
  };
  /** Put one to use, with the code it has now, or stop using it. */
  function use(m, yes) {
    const list = kept.now.list.filter((x) => x.made !== m.made);
    if (yes && rests()) {
      flash(`${rests()}.`);
      return false;
    }
    if (yes && list.length >= MOST) {
      flash(`${MOST} mods at a time is the most. Stop using one first, in Settings, under Developer.`);
      return false;
    }
    stop(m.made);
    kept.set({
      off: yes ? false : kept.now.off,
      list: yes ? [...list, { made: m.made, version: m.version, name: m.name, card: m.card }] : list,
    });
    run();
    return true;
  }
  function begin() {
    if (dev()) kept.told = false;
    else if (!safe && !kept.now.off && kept.now.list.length && !kept.told) {
      kept.told = true;
      flash(
        `${kept.now.list.length === 1 ? `“${kept.now.list[0].name}” rests` : 'Your mods rest'}: mods need Developer mode now. Turn it on in Settings, under Developer.`,
      );
    }
    if (kept.hung() && on() && kept.now.list.length) {
      kept.set({ ...kept.now, off: true });
      kept.busy(false);
      flash('Mods are off, since one didn’t answer last time. Settings, Developer turns them back on.');
    }
    run();
  }

  return {
    dress,
    begin,
    /** Developer mode was turned on or off in another tab. */
    again: run,
    /** What the cards on the board show while a mod is in use, or null: their pages have cursors of their own, and say where the pointer is in them. */
    over: () =>
      on() && running.size ? { cursor: shown && shown !== 'null' ? JSON.parse(shown) : null, trail: live() } : null,
    /** A card's page said where the pointer is in it. It can only speak for its own place, and not when the desk last saw the pointer where something is asked. (Chrome doesn't tell
     *  the desk when the pointer goes on into a sealed frame, so it can't be known that it did.) */
    fromCard(frame, at) {
      if (over?.isConnected && away(over)) return;
      const [x, y] = Array.isArray(at.at) ? at.at : [],
        r = frame.getBoundingClientRect();
      if (
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        x < 0 ||
        y < 0 ||
        x > frame.clientWidth ||
        y > frame.clientHeight ||
        !frame.clientWidth
      )
        return;
      const wx = r.left + (x * r.width) / frame.clientWidth,
        wy = r.top + (y * r.height) / frame.clientHeight,
        kind = ['touch', 'pen'].includes(at.kind) ? at.kind : 'mouse';
      if (at.press) pressed(wx, wy, kind, frame);
      else moved(wx, wy, kind, !!at.down, frame);
    },
    /** A card saved something: a mod in use from that card starts again with it. */
    saved(card, state) {
      const m = kept.now.list.find((x) => x.card === card),
        r = m && running.get(m.made);
      if (!r) return;
      clearTimeout(r.again);
      r.again = setTimeout(() => {
        if (running.get(m.made) === r) {
          r.state = state;
          r.frame && again(m, r);
        }
      }, 300);
    },
    /** Its code has another version, that's here on the board. It's used at once if all since the one in use is their own, as with a value in a bar (src/boards/pinned.js). */
    async version(made, version) {
      const m = same({ made });
      if (!m || m.version === version) return;
      const a = version > m.version ? await get(`/${made}?since=${m.version}`) : {};
      if (same({ made }) !== m) return;
      if (a.ok && a.hers === true && a.version === version) {
        kept.set({ ...kept.now, list: kept.now.list.map((x) => (x === m ? { ...m, version } : x)) });
        stop(made);
        run();
      } else {
        const r = running.get(made);
        if (r) r.newer = true;
        changed();
      }
    },
    /** The row on a mod's own card. trial: its code is being tried out in the editor. */
    row(m, trial) {
      const mine = same(m),
        newer = mine && mine.version !== m.version;
      const b = el(
        'button',
        {
          type: 'button',
          role: 'switch',
          class: 'switch',
          'aria-checked': String(!!mine && on()),
          disabled: !!rests() || trial || null,
          onclick: () => {
            use(m, !(mine && on()));
          },
        },
        el('span', {}, rests() || 'Use everywhere in Hetu'),
        el('span', { class: 'switch-track' }, el('span', { class: 'switch-knob' })),
      );
      return [
        b,
        !mine && !sealed() && !safe
          ? el(
              'small',
              { class: 'mod-says' },
              'This browser can’t fully seal cards, so a mod’s code could send out where your pointer goes.',
            )
          : null,
        newer && !rests() && !trial
          ? el(
              'button',
              {
                type: 'button',
                class: 'mod-new',
                title: 'The code on this card is newer than the one in use',
                onclick: () => use(m, true),
              },
              'Use its new code',
            )
          : null,
      ];
    },
    /** On a System card (system.js): the switch for all of them, and each one in use. One that was stopped here stays in the list, to put back. Another
     *  is put to use on its own card, where its code has run already. */
    card({ fill, look, said, bar }) {
      const list = kept.now.list;
      for (const m of list) known.set(m.made, m);
      const knob = (name, yes, set) =>
        el(
          'button',
          {
            type: 'button',
            role: 'switch',
            class: 'switch',
            'aria-label': name,
            'aria-checked': String(yes),
            onclick: () => set(!yes),
          },
          el('span', { class: 'switch-track' }, el('span', { class: 'switch-knob' })),
        );
      const row = (name, more, key, yes, set) =>
        el(
          'li',
          { 'data-key': key },
          el('span', { class: 'set-what' }, el('b', {}, name), more ? el('small', {}, more) : null),
          knob(name, yes, set),
        );
      const held = look.contains(document.activeElement) && document.activeElement.closest('[data-key]')?.dataset.key,
        all = [...known.values()];
      fill(
        look,
        el(
          'ul',
          { class: 'system-list' },
          row('Mods in this browser', rests(), 'all', !kept.now.off, (yes) => {
            kept.set({ ...kept.now, off: !yes });
            run();
          }),
          all.map((m) =>
            row(m.name, '', m.made, !!same(m), (yes) => {
              use(same(m) || m, yes);
            }),
          ),
        ),
        all.length
          ? null
          : el(
              'p',
              { class: 'quiet' },
              'None in use. A mod is a card with the switch “Use everywhere in Hetu” under it.',
            ),
      );
      said.textContent = !on() || !list.length ? 'None in use' : `${list.length} in use`;
      if (held) look.querySelector(`[data-key="${held}"] .switch`)?.focus({ preventScroll: true });
      if (addStarter && !bar.querySelector('.system-add')) {
        const add = iconButton(
          'plus',
          'Add one to start from: a cursor that leaves pixels behind',
          async () => {
            add.disabled = true;
            const no = await addStarter();
            add.disabled = false;
            if (no) flash(no);
          },
          { class: 'icon system-add' },
        );
        bar.append(add);
      }
    },
    /** Its rows in Settings. beside: Developer mode's switch is on the same page. */
    rows({ fill, settingRow, line, hear, beside = false }) {
      const list = el('div', { class: 'mod-list' }),
        { node, say } = line(
          el('small', {}, 'A card whose cursor leaves pixels behind. Change it, or have your agent make another.'),
        );
      const draw = () =>
        fill(
          list,
          kept.now.list.map((m) =>
            el(
              'div',
              { class: 'set-row' },
              el('span', { class: 'set-what' }, el('span', { class: 'set-name' }, m.name)),
              iconButton('close', `Stop using ${m.name}`, () => {
                use(m, false);
                hear(`${m.name} isn’t used any more.`);
                draw();
              }),
            ),
          ),
        );
      const add = el(
        'button',
        {
          type: 'button',
          class: 'plain',
          onclick: async () => {
            add.disabled = true;
            const no = await addStarter();
            add.disabled = false;
            say(no || 'It’s on the board. Its switch puts it to use.', { bad: !!no });
          },
        },
        'Add to board',
      );
      draw();
      return [
        settingRow({
          id: 'set-mods',
          name: 'Mods in this browser',
          about:
            'A mod is a custom card that changes Hetu itself, like the cursor. Turn one on with the switch on its card. It’s told where the pointer is and nothing else, and rests while a window is open. All of them rest unless Developer mode is on, and in safe mode.',
          on: !kept.now.off,
          set: (yes) => {
            kept.set({ ...kept.now, off: !yes });
            run();
            return true;
          },
        }),
        el(
          'p',
          { class: 'mod-stuck' },
          'If a mod freezes Hetu, close its tab and open Hetu again: mods are usually off then. If it freezes again, open ',
          el('b', {}, `${location.host}/?safe`),
          ', turn mods off here, then turn safe mode off.',
        ),
        rests()
          ? el(
              'p',
              { class: 'mod-stuck' },
              beside && !safe
                ? 'Mods rest until Developer mode is on.'
                : `${rests()}${safe ? '' : ', under Developer'}.`,
            )
          : null,
        list,
        addStarter
          ? el(
              'div',
              { class: 'set-row' },
              el('span', { class: 'set-what' }, el('span', { class: 'set-name' }, 'One to start from'), node),
              add,
            )
          : null,
      ];
    },
  };
  /** The same code again, with what its card saved now. The old one's cursor stays until the new one says. */
  function again(m, r) {
    r.up = true;
    r.waits = 0;
    r.since = performance.now();
    busy();
    r.port?.close();
    r.port = null;
    const f = r.frame.cloneNode();
    f.name = frameName(r.state, scheme());
    r.frame.replaceWith(f);
    r.frame = f;
    clearTimeout(r.late);
    r.late = setTimeout(() => {
      if (running.get(m.made) === r && r.up) silent(m.made);
    }, 4 * SILENT);
  }
}
