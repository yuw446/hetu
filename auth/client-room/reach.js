// What's always within reach in the room: the panel you call up in front of you (boards, the cards here, a new card, back and forward, undo), a card's
// own menu, the keys, and the pill at the bottom that says which board you're on. What they look like is in panel.js.
//
// It hears pointers as rays and never as places on the screen, so that a hand controller could do the same. The panel is put in front of you when it's
// called and stays there while you look about. What asks something (room.js) always comes before all of it.
import * as T from 'three';
import {
  drawFlow,
  drawKeys,
  drawMenu,
  drawPanel,
  drawPill,
  FLOW,
  holds,
  KEYS_SIZE,
  menuSize,
  PANEL,
  PILL,
  rowsOf,
  TABS,
} from './panel.js';
import { makeSlab } from './slab.js';
import { makeTrail } from './trail.js';

const FAR = 1.05, // metres from your eyes to a slab
  KNOWN = 'hetu-room:keys';

/** on: scene, cam, and from the room: ask(what, …) of the desk, cards() (all of them), pose(), stand(pose), goTo(card), hold(card), held() (the id of the card in your hand, or ''), cords() and
 *  showCords(), tidy(), asking() (whether a question is open), mac. */
export function makeReach(on) {
  const { scene, cam } = on,
    trail = makeTrail(),
    s = {
      tab: 'boards',
      words: '',
      items: [],
      page: 0,
      picked: -1,
      counts: { boards: null, cards: 0, add: null },
      look: null,
      says: '',
      none: '',
      back: '',
      on: '',
      cords: false,
      busy: true,
    },
    m = { id: '', title: '', items: [], way: [], names: [], page: 0, picked: -1, at: null };
  let kinds = null,
    board = '',
    name = '',
    coming = null, // where to stand once the board you go to is there
    turn = 0,
    begun = false;
  // Behind an open slab the room goes darker.
  const veil = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { dark: { value: 0 } },
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: 'uniform float dark;void main(){gl_FragColor=vec4(.02,.018,.014,dark);}',
    }),
  );
  veil.frustumCulled = false;
  veil.renderOrder = 14;
  scene.add(veil);
  const panel = makeSlab(scene, 15, (p, spot) => drawPanel(p, spot, s)),
    menu = makeSlab(scene, 16, (p, spot) => drawMenu(p, spot, m)),
    keys = makeSlab(scene, 17, (p, spot) => drawKeys(p, spot, { mac: on.mac })),
    pill = makeSlab(scene, 12, (p, spot) => drawPill(p, spot, { name }));
  let flow = null, // { id, name, whole, up, down, cords } of the card you hold, as the desk says it (desk/boards/in-room.js)
    held = '',
    wholeChain = false;
  const stream = makeSlab(scene, 12, (p, spot) => flow && drawFlow(p, spot, flow));
  stream.redraw(...FLOW);
  panel.redraw(...PANEL);
  keys.redraw(...KEYS_SIZE);
  pill.redraw(...PILL);
  const slabs = [keys, menu, panel, stream, pill], // the one on top first
    open = () => (keys.m.visible ? keys : menu.m.visible ? menu : panel.m.visible ? panel : null);

  // ---------- where they float ----------
  const toward = new T.Vector3(),
    lens = () => (cam.projectionMatrix.elements[5] * innerHeight) / 2; // pixels of the screen to a metre at one metre
  /** One of its pixels is one of the screen's, or less where the window is small. */
  const fits = ([w, h]) => Math.min(1, (innerWidth * 0.94) / w, (innerHeight * 0.88) / h);
  function float(slab, dir) {
    slab.scale((FAR / lens()) * fits(slab.size));
    slab.m.position.copy(cam.position).addScaledVector(dir, FAR);
    slab.m.lookAt(cam.position);
    slab.m.updateMatrixWorld();
  }
  /** Straight ahead, a little below your eyes, wherever you look up or down to. */
  function ahead(slab) {
    cam.getWorldDirection(toward);
    float(slab, toward);
  }

  // ---------- the panel ----------
  const fitsWords = (it) => {
    const all = `${it.name} ${it.about || ''} ${it.title || ''}`.toLowerCase();
    return s.words
      .toLowerCase()
      .split(/\s+/)
      .every((w) => all.includes(w));
  };
  const lists = {
    boards: () =>
      (s.look?.boards || []).map((b) => ({
        ...b,
        here: b.id === s.look.at,
        says: b.id === s.look.at ? `${b.name}, where you are` : `Go to ${b.name}`,
        does: () => goToBoard(b),
      })),
    cards: () =>
      on.cards().map((k) => ({
        id: k.id,
        name: k.title || 'A card',
        about: k.away ? 'Put away' : '',
        colour: k.colour,
        says: `Go to ${k.title || 'this card'}`,
        does: () => goToCard(k.id),
      })),
    add: () => (kinds || []).map((k) => ({ ...k, says: k.about || `Add ${k.name}`, does: () => add(k) })),
  };
  function list(again = false) {
    const all = Object.fromEntries(TABS.map((t) => [t.id, lists[t.id]()]));
    for (const t of TABS) all[t.id] = s.words ? all[t.id].filter(fitsWords) : all[t.id];
    s.counts = {
      boards: s.look ? all.boards.length : null,
      cards: all.cards.length,
      add: kinds ? all.add.length : null,
    };
    s.items = all[s.tab];
    s.busy = (s.tab === 'boards' && !s.look) || (s.tab === 'add' && !kinds);
    s.none = s.words
      ? 'Nothing here has that name.'
      : {
          boards: 'No boards yet.',
          cards: 'This board is empty.',
          add: 'This Hetu can’t add cards from the room yet.',
        }[s.tab];
    if (!again) {
      s.page = 0;
      s.picked = s.words && s.items.length ? 0 : -1;
    }
    s.page = Math.min(s.page, Math.max(0, Math.ceil(s.items.length / holds(TABS.find((t) => t.id === s.tab))) - 1));
    const boards = (p) => !s.look || s.look.boards.some((b) => b.id === p.board);
    s.back = trail.ahead(-1, boards)?.name || '';
    s.on = trail.ahead(1, boards)?.name || '';
    s.cords = on.cords();
    panel.redraw();
  }
  async function learn() {
    const n = ++turn,
      look = await on.ask('look');
    if (n !== turn) return;
    if (look) s.look = look;
    if (panel.m.visible) list(true);
    if (!kinds) {
      kinds = (await on.ask('kinds')) || (s.look?.older ? [] : null);
      if (panel.m.visible) list(true);
    }
  }
  function call(tab = 'boards') {
    if (on.asking()) return;
    close();
    Object.assign(s, { tab, words: '', says: '' });
    ahead(panel);
    panel.m.visible = true;
    list();
    learn();
  }
  function close() {
    panel.m.visible = menu.m.visible = keys.m.visible = false;
  }

  // ---------- going somewhere ----------
  const here = () => ({ board, name, ...on.pose() });
  async function goToBoard(b) {
    close();
    if (b.id === board) return;
    await on.ask('open', b.id);
  }
  function goToCard(id) {
    const k = on.cards().find((x) => x.id === id);
    close();
    if (!k) return;
    const from = on.pose();
    trail.go(from, { board, name: k.title || name, ...on.goTo(k) });
  }
  async function step(by) {
    const to = trail.step(by, on.pose(), (p) => !s.look || s.look.boards.some((b) => b.id === p.board));
    if (!to) return;
    close();
    if (to.board === board) return on.stand(to);
    coming = to;
    await on.ask('open', to.board);
  }
  /** Another board is in the room. */
  function came(id, itsName) {
    const from = board ? on.pose() : null,
      was = board;
    board = id;
    if (coming?.board === id) on.stand(coming, true);
    else {
      const start = { x: 0, z: 0, yaw: 0, pitch: 0 };
      on.stand(start, true);
      if (was || !trail.ahead(-1)) trail.go(from, { board, name: itsName, ...start });
    }
    coming = null;
    s.look = null;
    named(itsName);
  }
  function named(n) {
    if (n === name) return;
    name = n;
    pill.redraw();
  }

  // ---------- doing something ----------
  let waits = null; // the card just made, until it's in the room
  async function add(k) {
    close();
    const id = await on.ask('add', k.key);
    if (id) waits = { id, until: performance.now() + 6000 };
  }
  async function again(word) {
    await on.ask('step', word);
    setTimeout(learn, 250);
  }
  // ---------- what feeds the card you hold, and what it feeds ----------
  /** The desk singles it out, as it does a card whose bar is pressed: the rest fades and arrows show on the cards. */
  async function follow(id) {
    held = id;
    if (flow?.id !== id) flow = null;
    const got = await on.ask('stream', id, wholeChain);
    if (held !== id) return;
    flow = got && got.up.length + got.down.length ? { ...got, id, whole: wholeChain, name: titleOf(id) } : null;
    stream.redraw();
  }
  const titleOf = (id) => on.cards().find((k) => k.id === id)?.title || 'This card';
  /** On to a card up or down the chain: it comes to your hand, so you can go on from there, and back leads here. */
  function along(id) {
    goToCard(id);
    const k = on.cards().find((x) => x.id === id);
    if (k) on.hold(k);
  }
  function way(side) {
    const ids = flow?.[side].filter((id) => on.cards().some((k) => k.id === id)) || [];
    if (ids.length < 2) return ids.length ? along(ids[0]) : undefined;
    const items = ids.map((id) => ({ label: titleOf(id), does: () => along(id) }));
    close();
    Object.assign(m, { id: '', title: `Go ${side}stream to`, items, way: [], names: [], page: 0, picked: -1 });
    menu.redraw(...menuSize(m));
    ahead(menu);
    menu.m.visible = true;
  }
  function press(does) {
    const [what, a, b] = does.split(':');
    if (what === 'back') step(-1);
    else if (what === 'on') step(1);
    else if (what === 'undo') again('Undo');
    else if (what === 'redo') again('Redo');
    else if (what === 'cords') {
      on.showCords(!on.cords());
      list(true);
    } else if (what === 'tidy') {
      close();
      on.tidy();
    } else if (what === 'keys') showKeys();
    else if (what === 'open') call();
    else if (what === 'close') closeKeys();
    else if (what === 'tab') {
      s.tab = a;
      list();
    } else if (what === 'page') {
      const pages = Math.ceil(s.items.length / holds(TABS.find((t) => t.id === s.tab)));
      s.page = Math.min(pages - 1, Math.max(0, s.page + Number(a)));
      s.picked = -1;
      panel.redraw();
    } else if (what === 'pick') s.items[Number(a)]?.does();
    else if (what === 'way') way(a);
    else if (what === 'whole') {
      wholeChain = !wholeChain;
      follow(held);
    } else if (what === 'up') menuUp();
    else if (what === 'row') pickRow(rowsOf(m)[Number(a)]);
    else if (what === 'chip') {
      const row = rowsOf(m)[Number(a)];
      choose(row.row[Number(b)].way, row.row[Number(b)].label);
    }
  }
  function showKeys() {
    close();
    ahead(keys);
    keys.m.visible = true;
  }
  function closeKeys() {
    keys.m.visible = false;
    try {
      localStorage.setItem(KNOWN, '1');
    } catch {
      /* it's shown again next time */
    }
  }
  const knows = () => {
    try {
      return !!localStorage.getItem(KNOWN);
    } catch {
      return false;
    }
  };

  // ---------- a card's menu ----------
  async function openMenu(k, dir) {
    if (on.asking()) return;
    const items = await on.ask('menu', k.id);
    if (!items?.length || on.asking()) return;
    close();
    Object.assign(m, { id: k.id, title: k.title || 'This card', items, way: [], names: [], page: 0, picked: -1 });
    menu.redraw(...menuSize(m));
    // Whole in view, beside where you pointed.
    const spot = dir.clone().multiplyScalar(FAR).add(cam.position).project(cam),
      u = fits(menu.size),
      half = [(menu.size[0] * u) / innerWidth, (menu.size[1] * u) / innerHeight],
      keep = (v, by) => Math.min(1 - by - 0.02, Math.max(-1 + by + 0.02, v));
    spot.x = keep(spot.x + half[0], half[0]);
    spot.y = keep(spot.y - half[1], half[1]);
    // Level with your eyes' own plane, not turned to you: at the edge of the view that would stretch it out of sight.
    float(menu, spot.unproject(cam).sub(cam.position).normalize());
    cam.getWorldDirection(toward);
    menu.m.position.sub(cam.position);
    menu.m.position.multiplyScalar(FAR / menu.m.position.dot(toward)).add(cam.position);
    menu.m.quaternion.copy(cam.quaternion);
    menu.m.updateMatrixWorld();
    menu.m.visible = true;
  }
  function menuShows(items, way, names) {
    Object.assign(m, {
      items,
      way,
      names,
      page: 0,
      picked: -1,
      title: names.at(-1) || on.cards().find((k) => k.id === m.id)?.title || '',
    });
    menu.redraw(...menuSize(m));
  }
  async function menuUp() {
    const way = m.way.slice(0, -1),
      items = await on.ask('menu', m.id, way);
    if (items) menuShows(items, way, m.names.slice(0, -1));
    else close();
  }
  async function pickRow(it) {
    if (!it || it.off || it.hint || it.row) return;
    if (it.turns) {
      m.page = (m.page + 1) % Math.ceil(m.items.filter((x) => x !== 'sep').length / 14);
      m.picked = -1;
      return menu.redraw(...menuSize(m));
    }
    if (it.does) {
      close();
      return it.does();
    }
    if (!it.more) return choose(it.way, it.label);
    const items = await on.ask('menu', m.id, it.way);
    if (items?.length) menuShows(items, it.way, [...m.names, it.label]);
  }
  async function choose(way, label) {
    close();
    await on.ask('choose', m.id, way, label);
  }

  // ---------- pointing, pressing and typing ----------
  let down = null;
  const at = (ray) => {
    if (on.asking()) return null;
    for (const slab of slabs) {
      const h = slab.at(ray);
      if (h) return { slab, ...h };
      if (slab !== pill && slab !== stream && slab.m.visible) return null; // what's behind an open one waits
    }
    return null;
  };
  return {
    came,
    named,
    call,
    close,
    openMenu,
    step,
    again,
    start: () => {
      if (!begun && !knows()) showKeys();
      begun = true;
    },
    over: () => {
      board = '';
      coming = null;
      kinds = null;
      s.look = null;
      flow = null;
      held = '';
      trail.clear();
      close();
    },
    open: () => !!open(),
    /** The cords along the held card's stream, or nothing. */
    stream: () => flow,
    /** The board's cords have changed. */
    rejoined: () => held && follow(held),
    /** A ray moved. Answers whether it's on something of this file's, and if that can be pressed. */
    move(ray) {
      const h = at(ray);
      for (const slab of slabs) if (slab.m.visible) slab.point(h?.slab === slab ? h.spot : null);
      const says = h?.slab === panel ? h.spot?.says || '' : '';
      if (panel.m.visible && says !== s.says) {
        s.says = says;
        panel.redraw();
      }
      return h ? { on: true, press: !!h.spot } : { on: false };
    },
    /** Answers whether the press was for this file. */
    down(ray) {
      const h = at(ray);
      down = h?.spot?.does || null;
      return !!h;
    },
    up(ray) {
      const h = at(ray),
        was = down;
      down = null;
      if (was && h?.spot?.does === was) press(was);
    },
    wheel(by) {
      if (panel.m.visible) press(`page:${Math.sign(by)}`);
    },
    /** A key while one of them is open. Answers whether it was for it. */
    key(e) {
      const slab = open();
      if (!slab) return false;
      if (slab === keys) {
        if (!['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) closeKeys();
        return true;
      }
      if (e.key === 'Escape') {
        if (slab === menu && m.way.length) menuUp();
        else if (slab === panel && s.words) {
          s.words = '';
          list();
        } else close();
        return true;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return false;
      const by = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] }[e.key];
      if (slab === menu) {
        const rows = rowsOf(m),
          free = rows.flatMap((r, i) => (r.off || r.hint || r.row ? [] : [i]));
        if (by?.[1] && free.length) {
          const i = free.indexOf(m.picked);
          m.picked = free[i < 0 ? (by[1] > 0 ? 0 : free.length - 1) : (i + by[1] + free.length) % free.length];
          menu.redraw();
        } else if (e.key === 'Enter' || (e.key === 'ArrowRight' && rows[m.picked]?.more)) pickRow(rows[m.picked]);
        else if (e.key === 'ArrowLeft' && m.way.length) menuUp();
        return true;
      }
      const tab = TABS.find((t) => t.id === s.tab);
      if (by) {
        const n = s.items.length;
        if (n)
          s.picked =
            s.picked < 0 ? s.page * holds(tab) : Math.min(n - 1, Math.max(0, s.picked + by[0] + by[1] * tab.across));
        s.page = Math.max(0, Math.floor(s.picked / holds(tab)));
        s.says = s.items[s.picked]?.says || '';
        panel.redraw();
      } else if (e.key === 'Enter') s.items[s.picked]?.does();
      else if (e.key === 'Tab') {
        s.tab = TABS[(TABS.indexOf(tab) + (e.shiftKey ? 2 : 1)) % 3].id;
        list();
      } else if (e.key === ' ' && !s.words) close();
      else if (e.key === 'Backspace') {
        s.words = s.words.slice(0, -1);
        list();
      } else if (e.key.length === 1 && s.words.length < 60) {
        s.words += e.key;
        list();
      }
      return true;
    },
    /** Once a picture. */
    frame(dt) {
      if (on.asking() && open()) close();
      const dark = veil.material.uniforms.dark,
        want = open() ? 0.62 : 0;
      dark.value += (want - dark.value) * (1 - Math.exp(-dt * 14));
      veil.visible = dark.value > 0.01;
      if (!on.asking() && on.held() !== held) follow(on.held());
      const quiet = !!board && !open() && !on.asking();
      stream.m.visible = quiet && !!flow;
      pill.m.visible = quiet && !flow;
      for (const [slab, [, h]] of [
        [pill, PILL],
        [stream, FLOW],
      ]) {
        if (!slab.m.visible) continue;
        const F = lens();
        slab.scale(FAR / F);
        slab.m.position.set(0, (-(innerHeight / 2 - 16 - h / 2) * FAR) / F, -FAR).applyMatrix4(cam.matrixWorld);
        slab.m.quaternion.copy(cam.quaternion);
        slab.m.updateMatrixWorld();
      }
      if (waits) {
        const k = on.cards().find((x) => x.id === waits.id);
        if (k) on.hold(k);
        if (k || performance.now() > waits.until) waits = null;
      }
    },
    /** For the tests. */
    s,
    m,
    press,
    slabs: { panel, menu, keys, pill, stream },
  };
}
