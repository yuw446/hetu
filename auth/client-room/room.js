/* global hetu */
// The room: every card a sheet cut out of the board's picture, cords between them, and you walking.
import * as T from 'three';
import { SIDES } from './panel.js';
import { makeReach } from './reach.js';
import { EYE, isPutAway, nextPlace, shelfAgain, standing } from './standing.js';
const $ = (id) => document.getElementById(id),
  clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  mix = (a, b, t) => a + (b - a) * t,
  PX = 0.00125;
const gl = new T.WebGLRenderer({ antialias: true });
gl.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.append(gl.domElement);
const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(56, 1, 0.03, 90);
scene.background = new T.Color(0x0e0c0a);
scene.fog = new T.Fog(0x0e0c0a, 5, 14);
{
  const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }),
    g = c.getContext('2d');
  g.fillStyle = '#17140f';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#5d594d';
  g.beginPath();
  g.arc(32, 32, 2.4, 0, 7);
  g.fill();
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.repeat.set(200, 200);
  t.anisotropy = 8;
  t.colorSpace = T.SRGBColorSpace;
  const f = new T.Mesh(new T.CircleGeometry(20, 64), new T.MeshBasicMaterial({ map: t }));
  f.rotation.x = -Math.PI / 2;
  f.position.set(0.41, 0, 0.23);
  scene.add(f);
  scene.floor = f;
}

// ---------- the cards' pictures, a texture for each ----------
const g = gl.getContext(),
  ext = g.getExtension('EXT_texture_filter_anisotropic');
function paint(parts) {
  g.pixelStorei(g.UNPACK_FLIP_Y_WEBGL, false);
  g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  g.pixelStorei(g.UNPACK_ALIGNMENT, 4);
  gl.state.activeTexture(g.TEXTURE0);
  for (const p of parts) {
    const k = p.id === FRONT ? front : cards.get(p.id);
    if (!k) continue;
    if (!k.raw || k.big[0] !== p.w || k.big[1] !== p.h) {
      if (k.raw) g.deleteTexture(k.raw);
      k.raw = g.createTexture();
      k.big = [p.w, p.h];
      gl.state.bindTexture(g.TEXTURE_2D, k.raw);
      g.texStorage2D(g.TEXTURE_2D, Math.floor(Math.log2(Math.max(p.w, p.h))) + 1, g.RGBA8, p.w, p.h);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
      for (const s of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, s, g.CLAMP_TO_EDGE);
      if (ext) g.texParameterf(g.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      const q = gl.properties.get(k.sheet);
      q.__webglTexture = k.raw;
      q.__webglInit = true;
      k.m.visible = true;
    }
    gl.state.bindTexture(g.TEXTURE_2D, k.raw);
    g.texSubImage2D(
      g.TEXTURE_2D,
      0,
      p.x,
      p.y,
      p.width,
      p.height,
      g.RGBA,
      g.UNSIGNED_BYTE,
      new Uint8Array(p.bits.buffer, p.bits.byteOffset, p.bits.byteLength),
    );
    g.generateMipmap(g.TEXTURE_2D);
    if (p.n) k.n = p.n;
  }
  drawn = true;
}
let drawn = false,
  inView = '';
const eye = new T.Frustum(),
  lens = new T.Matrix4();
/** Tell which cards can be seen, so that only their pictures are sent. */
function tellView() {
  eye.setFromProjectionMatrix(lens.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const ids = [...cards.values()].filter((k) => k === hand || eye.intersectsObject(k.m)).map((k) => k.id),
    s = ids.join();
  if (s !== inView) {
    inView = s;
    hetu.view(ids);
  }
}
const look = (sheet, box) =>
  new T.ShaderMaterial({
    transparent: true,
    fog: false,
    uniforms: { sheet: { value: sheet }, box: { value: box } },
    vertexShader:
      'varying vec2 u;void main(){u=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:
      'uniform sampler2D sheet;uniform vec4 box;varying vec2 u;void main(){vec2 p=u*box.zw;vec2 q=abs(p-box.zw*.5)-box.zw*.5+9.;float d=length(max(q,0.))-9.;float a=1.-smoothstep(-fwidth(d),0.,d);if(a<.01)discard;gl_FragColor=vec4(texture2D(sheet,u).bgr,a);}',
  });

// ---------- cards ----------
const SETTLES = 1500; // ms in which the cards of a board you come to may still arrive
const cards = new Map(),
  FRONT = '?front';
let front = null,
  asks = {};
let cords = [],
  first = true,
  laid = '',
  joins = '',
  boardAt = '',
  plan = null,
  now = null, // the board as the page told it last
  began = 0,
  allCords = false; // whether every cord shows; else only those of the card you hold or rest on
function board(b) {
  $('say').textContent = b.cards.length ? '' : 'This board is empty.';
  const frames = new Set(b.cards.filter((c) => c.frame).map((c) => c.id)),
    other = b.at !== boardAt;
  b = {
    ...b,
    cards: b.cards.filter((c) => !c.frame),
    cords: b.cords.filter((c) => !frames.has(c.from) && !frames.has(c.to)),
  };
  const shape = JSON.stringify(b.cards.map((c) => [c.id, isPutAway(c)]));
  if (other) {
    for (const k of cards.values()) k.moved = false;
    boardAt = b.at;
    began = performance.now();
    hand = null;
    reach.came(b.at, b.boards.find((x) => x.id === b.at)?.name || '');
  } else reach.named(b.boards.find((x) => x.id === b.at)?.name || '');
  // Laid out for a board as you come to it. After that only a new card gets a place, past the others, so that nothing you see moves by itself.
  if (other || !plan || performance.now() - began < SETTLES) plan = standing(b.cards);
  else if (shape !== laid) {
    const had = new Set(plan.places.map((p) => p.id));
    for (const c of b.cards)
      if (!isPutAway(c) && !had.has(c.id)) {
        plan.places.push(nextPlace(plan.places, c));
        const k = cards.get(c.id);
        if (k?.away && hand !== k) take(k); // it was only a bar, and you opened it
      }
    plan.places = plan.places.filter((p) => b.cards.some((c) => c.id === p.id && !isPutAway(c)));
    plan.shelf = shelfAgain(plan.shelf, b.cards.filter(isPutAway));
    if (plan.shelf && plan.shelf.x === undefined) plan.shelf = standing(b.cards).shelf;
  }
  laid = shape;
  now = b;
  const places = new Map(plan.places.map((p) => [p.id, p])),
    away = new Map((plan.shelf?.all || []).map((p) => [p.id, p]));
  for (const c of b.cards) {
    let k = cards.get(c.id);
    if (!k) {
      const box = new T.Vector4(),
        sheet = new T.Texture(),
        m = new T.Mesh(new T.PlaneGeometry(1, 1), look(sheet, box));
      m.visible = false;
      k = { id: c.id, m, box, sheet, home: new T.Object3D() };
      m.card = k;
      scene.add(m);
      cards.set(c.id, k);
    }
    Object.assign(k, c);
    k.box.set(c.x, c.y, c.w, c.h);
    const p = places.get(c.id),
      t = away.get(c.id);
    k.away = !!t;
    // Its place keeps its size: a card that grows on the board doesn't push the others about here.
    k.px = Math.min((p || t).w / c.w, (p ? p.h * 1.25 : t.h) / c.h);
    k.m.scale.set(c.w * k.px, c.h * k.px, 1);
    if (p && !k.moved) {
      k.home.position.set(p.x, p.y, p.z);
      k.home.lookAt(0, p.y, 0);
    }
  }
  for (const [id, k] of cards)
    if (!b.cards.some((c) => c.id === id)) {
      drop(k);
      cards.delete(id);
      if (hand === k) hand = null;
      if (focus === k) focus = null;
      if (rested === k) rested = null;
      inView = '';
    }
  for (const c of cords) {
    scene.remove(c.o);
    c.o?.geometry.dispose();
  }
  cords = b.cords
    .filter((c) => cards.has(c.from) && cards.has(c.to))
    .map((c, i) => ({ a: cards.get(c.from), b: cards.get(c.to), i, was: '' }));
  const wired = JSON.stringify(b.cords);
  if (wired !== joins) reach.rejoined();
  joins = wired;
  layShelf();
  first = false;
}
// ---------- the shelf, for cards that are only a bar ----------
const shelf = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ transparent: true }));
shelf.visible = false;
scene.add(shelf);
function layShelf() {
  const s = plan?.shelf;
  shelf.visible = !!s;
  if (!s) return;
  const n = 1200,
    c = Object.assign(document.createElement('canvas'), { width: Math.round(s.w * n), height: Math.round(s.h * n) }),
    g = c.getContext('2d');
  g.fillStyle = '#14130f';
  g.strokeStyle = '#34312a';
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(1, 1, c.width - 2, c.height - 2, 20);
  g.fill();
  g.stroke();
  g.fillStyle = '#b5b2a6';
  g.font = '500 34px ui-sans-serif, system-ui, sans-serif';
  g.fillText('Put away', 34, 58);
  shelf.material.map?.dispose();
  shelf.material.map = new T.CanvasTexture(c);
  shelf.material.map.colorSpace = T.SRGBColorSpace;
  shelf.material.map.anisotropy = 8;
  shelf.material.needsUpdate = true;
  shelf.scale.set(s.w, s.h, 1);
  shelf.position.set(s.x, s.y, s.z);
  shelf.lookAt(0, s.y, 0);
  for (const p of s.all) {
    const k = cards.get(p.id);
    if (!k || k.moved) continue;
    k.home.position.set(p.u, p.v, 0.004).applyQuaternion(shelf.quaternion).add(shelf.position);
    k.home.quaternion.copy(shelf.quaternion);
  }
}
function drop(k) {
  scene.remove(k.m);
  k.m.geometry.dispose();
  k.m.material.dispose();
  if (k.raw) g.deleteTexture(k.raw);
}
/** Signed out, or another board: nothing of the last one stays, its pictures least of all. */
function clear() {
  for (const k of cards.values()) drop(k);
  cards.clear();
  for (const c of cords)
    if (c.o) {
      scene.remove(c.o);
      c.o.geometry.dispose();
    }
  cords = [];
  hand = focus = rested = over = null;
  inView = '';
  first = true;
  laid = '';
  plan = now = null;
  shelf.visible = false;
  if (front) drop(front);
  front = null;
  asks = {};
}

// ---------- what asks something ----------
// It's shown whole, right in front of you, before a press can reach it (page.cjs holds presses back until then). One inside a card comes with its
// card in your hand; one that belongs to no card gets a sheet of its own.
function asked(a) {
  asks = a.cards;
  for (const k of cards.values()) if (!asks[k.id]) k.told = 0;
  if (!a.front) {
    if (front) {
      drop(front);
      if (focus === front) focus = null;
    }
    front = null;
    return;
  }
  if (!front) {
    const box = new T.Vector4(),
      sheet = new T.Texture(),
      m = new T.Mesh(new T.PlaneGeometry(1, 1), look(sheet, box));
    m.visible = false;
    m.renderOrder = 20;
    m.material.depthTest = false;
    front = { id: FRONT, m, box, sheet, bar: 0, tools: 0, px: PX, home: new T.Object3D() };
    m.card = front;
    scene.add(m);
  }
  Object.assign(front, a.front, { n: front.n, at: a.front.n });
  front.box.set(0, 0, front.w, front.h);
  front.m.scale.set(front.w * PX, front.h * PX, 1);
}
/** Tells when what asks is whole in the picture that was just drawn, and when it no longer is. */
function tellShown() {
  const say = (k, n) => {
    if ((k.told || 0) !== n) {
      k.told = n;
      hetu.shown(k.id, n);
    }
  };
  if (front) say(front, front.fits && front.m.visible && front.n === front.at ? front.at : 0);
  for (const k of cards.values()) {
    const a = asks[k.id];
    if (a) say(k, hand === k && k.m.visible && k.n === a.n && k.m.position.distanceTo(spot.position) < 0.01 ? a.n : 0);
  }
}
const askAt = (k, h) =>
  asks[k.id]?.asks.some((q) => h.x >= k.x + q.x && h.y >= k.y + q.y && h.x < k.x + q.x + q.w && h.y < k.y + q.y + q.h);
/** One line about the question in front of you, when it can't be answered here. */
function hint() {
  const a = hand && asks[hand.id],
    no = (front && !front.fits) || a?.asks.some((q) => !q.whole);
  $('hint').textContent = no ? 'This question doesn’t fit here in full. Answer it in your browser.' : '';
}
const wire = new T.MeshBasicMaterial({ color: 0xc9a26a }),
  sides = {
    up: new T.MeshBasicMaterial({ color: SIDES.up }),
    down: new T.MeshBasicMaterial({ color: SIDES.down }),
  };
let rested = null; // the card the pointer has rested on
/** A cord shows with the card you hold or point at, or all of them do when you ask for that (C). It hangs a little nearer to you than the cards. */
function follow() {
  const its = hand || rested,
    flow = hand && reach.stream(),
    side = new Map((flow?.id === hand?.id && flow?.cords.map((c) => [`${c.from}>${c.to}`, c.side])) || []);
  for (const c of cords) {
    const way = side.get(`${c.a.id}>${c.b.id}`),
      on = allCords || !!way || c.a === its || c.b === its;
    if (c.o) {
      c.o.visible = on;
      c.o.material = sides[way] || wire;
    }
    if (!on) continue;
    const s = [c.a, c.b]
      .map((k) => [...k.m.position.toArray(), ...k.m.quaternion.toArray()].map((v) => v.toFixed(3)))
      .join();
    if (s === c.was) continue;
    c.was = s;
    const end = (k, u) => new T.Vector3(u, 0, 0.004).applyMatrix4(k.m.updateMatrixWorld() ?? k.m.matrixWorld),
      p = end(c.a, 0.5),
      q = end(c.b, -0.5),
      far = p.distanceTo(q),
      mid = p.clone().lerp(q, 0.5);
    // In a circle of cards the straight way between two of them already runs nearer to you. Its middle sags like a cord's.
    mid.y -= Math.min(0.22, far * 0.12) + (c.i % 5) * 0.012;
    const out = new T.Vector3(0, 0, Math.min(0.1, far * 0.2)),
      path = new T.CubicBezierCurve3(
        p,
        mid.clone().lerp(p, 0.35).add(out.clone().applyQuaternion(c.a.m.quaternion)),
        mid.clone().lerp(q, 0.35).add(out.clone().applyQuaternion(c.b.m.quaternion)),
        q,
      ),
      shape = new T.TubeGeometry(path, 48, 0.0028, 8);
    if (c.o) {
      c.o.geometry.dispose();
      c.o.geometry = shape;
    } else {
      c.o = new T.Mesh(shape, wire);
      scene.add(c.o);
    }
  }
}

// ---------- you ----------
let yaw = 0,
  pitch = 0,
  drag = null,
  hand = null,
  glide = null,
  focus = null;
const keys = new Set(),
  ray = new T.Raycaster(),
  at = new T.Vector2(),
  v = new T.Vector3(),
  spot = new T.Object3D();
cam.position.set(0, EYE, 0);
const pose = () => ({ x: cam.position.x, z: cam.position.z, yaw, pitch });
/** Go and stand somewhere, looking a certain way. */
function stand(to, atOnce = false) {
  const way = yaw + Math.atan2(Math.sin(to.yaw - yaw), Math.cos(to.yaw - yaw)); // the short way round
  if (atOnce) {
    cam.position.set(to.x, EYE, to.z);
    yaw = way;
    pitch = to.pitch;
    glide = null;
  } else glide = { at: new T.Vector3(to.x, EYE, to.z), yaw: way, pitch: to.pitch };
}
const NEAR = 1.05; // how far from a card you stand when you go to it
/** Go to a card, and answer where that is. */
function goTo(k) {
  const p = k.home.position,
    out = new T.Vector3(0, 0, 1).applyQuaternion(k.home.quaternion).setY(0).normalize(),
    to = { x: p.x + out.x * NEAR, z: p.z + out.z * NEAR };
  to.yaw = Math.atan2(p.z - to.z, p.x - to.x);
  to.pitch = Math.atan2(p.y - EYE, NEAR) * 0.8;
  if (hand && hand !== k) hand = null;
  stand(to);
  return to;
}
const MIDDLE = { x: 0, z: 0, yaw: 0, pitch: 0 },
  mac = /Mac/.test(navigator.platform),
  reach = makeReach({
    scene,
    cam,
    mac,
    ask: hetu.ask,
    cards: () => [...cards.values()],
    pose,
    stand,
    goTo,
    hold: (k) => {
      if (hand !== k) take(k);
    },
    held: () => hand?.id || '',
    cords: () => allCords,
    showCords: (v) => {
      allCords = v;
    },
    tidy: () => {
      for (const k of cards.values()) k.moved = false;
      hand = null;
      if (now) {
        plan = null;
        board(now);
      }
      stand(MIDDLE);
    },
    asking: () => !!front || !!(hand && asks[hand.id]),
  });
/** What's drawn on top is what's pressed. */
const hit = (e) => {
  at.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(at, cam);
  const top = front?.m.visible && ray.intersectObject(front.m)[0],
    held = !top && hand && ray.intersectObject(hand.m)[0],
    h =
      top ||
      held ||
      (front?.modal ? null : ray.intersectObjects([...[...cards.values()].map((k) => k.m), scene.floor])[0]);
  if (!h) return null;
  const k = h.object.card;
  return k
    ? {
        k,
        x: k.x + h.uv.x * k.w,
        y: k.y + (1 - h.uv.y) * k.h,
        bar: (1 - h.uv.y) * k.h < k.bar && h.uv.x * k.w < k.w - k.tools - 8,
        far: h.distance,
      }
    : { floor: h.point };
};
let resting = 0,
  over = null;
/** The card you point at shows its cords once the pointer rests on it, so that they don't flicker on the way. */
function restOn(k) {
  if (k === front) k = null;
  if (k === over) return;
  over = k;
  clearTimeout(resting);
  resting = setTimeout(() => {
    rested = over;
  }, 280);
}
const send = (type, h, o = {}) => hetu.press({ type, id: h.k.id, x: h.x, y: h.y, ...o }),
  c = gl.domElement;
const rayAt = (e) => {
  at.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(at, cam);
  return ray;
};
c.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (reach.open()) return reach.close();
  const h = hit(e);
  if (h?.k && h.k !== front) reach.openMenu(h.k, ray.ray.direction.clone());
});
c.addEventListener('pointerdown', (e) => {
  if (e.button) return;
  c.setPointerCapture(e.pointerId);
  if (reach.down(rayAt(e)) || reach.open()) {
    drag = { x: e.clientX, y: e.clientY, far: 0, h: null, reach: true, beside: !reach.move(ray).on };
    return;
  }
  const h = hit(e);
  drag = { x: e.clientX, y: e.clientY, far: 0, h };
  if (h?.k && h.k !== front && !h.bar && hand !== h.k && askAt(h.k, h)) {
    take(h.k);
    drag.taken = true;
    focus = null;
    return;
  }
  if (h?.k && !h.bar) {
    drag.press = h;
    focus = h.k;
    send('mouseMove', h);
    send('mouseDown', h, { count: e.detail || 1 });
  } else focus = null;
});
c.addEventListener('pointermove', (e) => {
  if (!drag) {
    const r = reach.move(rayAt(e));
    if (r.on || reach.open()) {
      restOn(null);
      c.classList.toggle('on', r.on);
      return;
    }
  }
  const h = !drag || drag.press ? hit(e) : null;
  if (drag?.reach && !drag.beside) return;
  if (!drag) {
    restOn(h?.k);
    c.classList.toggle('on', !!h?.k && !h.bar);
    if (h?.k) send('mouseMove', h);
    return;
  }
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  drag.far += Math.abs(dx) + Math.abs(dy);
  if (drag.press) {
    if (h?.k === drag.press.k) {
      drag.press = h;
      send('mouseMove', h, { held: true });
    }
    return;
  }
  if (drag.h?.bar && drag.far > 5) {
    const k = drag.h.k;
    if (hand === k) hand = null;
    at.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    ray.setFromCamera(at, cam);
    drag.off ??= k.m.position.clone().sub(ray.ray.at(drag.h.far, new T.Vector3()));
    ray.ray.at(drag.h.far, k.home.position).add(drag.off);
    k.home.lookAt(cam.position.x, mix(k.home.position.y, cam.position.y, 0.5), cam.position.z);
    k.moved = true;
    return;
  }
  if (!drag.h?.bar && !drag.taken) {
    if (glide) glide.yaw = null;
    yaw -= dx * 0.0032;
    pitch = clamp(pitch + dy * 0.0032, -1.2, 1.2);
  }
});
c.addEventListener('pointerup', (e) => {
  const d = drag;
  drag = null;
  if (!d || d.taken) return;
  if (d.reach) {
    if (!d.beside) reach.up(rayAt(e));
    else if (d.far < 5) reach.close();
    return;
  }
  if (d.press) return send('mouseUp', d.press);
  if (d.far > 5) return;
  if (d.h?.bar) take(d.h.k);
  else if (d.h?.floor) glide = { at: d.h.floor.clone().setY(EYE), yaw: null };
});
let turned = 0;
c.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (reach.open()) {
      if (performance.now() - turned > 300) {
        turned = performance.now();
        reach.wheel(e.deltaY || e.deltaX);
      }
      return;
    }
    const h = hit(e);
    if (h?.k) send('mouseWheel', h, { dx: -e.deltaX, dy: -e.deltaY });
  },
  { passive: false },
);
/** In the hand, one of the card's pixels is one of the screen's. Its place on the board doesn't change. */
function take(k) {
  if (hand === k) {
    hand = null;
    k.moved = true;
    k.home.position.copy(k.m.position);
    k.home.quaternion.copy(k.m.quaternion);
  } else {
    hand = k;
    if (asks[k.id]) hetu.bring(k.id);
  }
}
addEventListener('keydown', (e) => {
  if (!$('door').hidden) return;
  if (front?.modal || (front && e.key === 'Escape')) focus = front; // Esc closes a small window too
  if (!front && reach.open()) {
    if (reach.key(e)) e.preventDefault();
    return;
  }
  if (focus) {
    if (e.key === 'Escape' && focus !== front) {
      focus = null;
      return;
    }
    e.preventDefault();
    const name =
      { ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Enter: 'Return' }[
        e.key
      ] ?? e.key;
    if (!['Shift', 'Meta', 'Control', 'Alt'].includes(e.key))
      hetu.press({
        type: 'key',
        key: e.key === ' ' ? ' ' : name,
        name: e.key,
        code: e.code,
        keyCode: e.keyCode,
        modifiers: [e.shiftKey && 'shift', e.metaKey && 'meta', e.ctrlKey && 'control', e.altKey && 'alt'].filter(
          Boolean,
        ),
      });
    return;
  }
  if (e.metaKey || e.ctrlKey) {
    const does = {
      '[': () => reach.step(-1),
      ']': () => reach.step(1),
      z: () => reach.again(e.shiftKey ? 'Redo' : 'Undo'),
    }[e.key.toLowerCase()];
    if (does) e.preventDefault();
    if (!e.repeat) does?.();
    return;
  }
  if (e.key === 'Escape') hand = null;
  if (e.key === ' ') {
    e.preventDefault();
    if (!e.repeat) reach.call();
    return;
  }
  if (e.code === 'KeyC') allCords = !allCords;
  if (e.code === 'KeyH') stand(MIDDLE);
  if (e.code === 'KeyM' && (hand || rested)) reach.openMenu(hand || rested, cam.getWorldDirection(new T.Vector3()));
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function size() {
  gl.setSize(innerWidth, innerHeight);
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
}
addEventListener('resize', size);
size();
let last = 0;
const fps = [];
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
  fps.push(t - last);
  if (fps.length > 120) fps.shift();
  last = t;
  const on = (...a) => (a.some((x) => keys.has(x)) ? 1 : 0),
    f = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown'),
    s = on('KeyD') - on('KeyA');
  yaw += (on('KeyE', 'ArrowRight') - on('KeyQ', 'ArrowLeft')) * dt * 1.5;
  if (f || s) {
    const q = (1.5 * dt) / Math.hypot(f, s),
      a = Math.cos(yaw),
      b = Math.sin(yaw);
    cam.position.x += (a * f - b * s) * q;
    cam.position.z += (b * f + a * s) * q;
    glide = null;
  }
  if (glide) {
    const e = Math.min(1, dt * 5);
    cam.position.lerp(glide.at, e);
    if (glide.yaw !== null) {
      yaw = mix(yaw, glide.yaw, e);
      pitch = mix(pitch, glide.pitch, e);
    }
    if (cam.position.distanceTo(glide.at) < 0.004 && Math.abs(yaw - (glide.yaw ?? yaw)) < 0.004) glide = null;
  }
  cam.lookAt(
    v.set(
      cam.position.x + Math.cos(yaw) * Math.cos(pitch),
      cam.position.y + Math.sin(pitch),
      cam.position.z + Math.sin(yaw) * Math.cos(pitch),
    ),
  );
  cam.updateMatrixWorld();
  if (hand) {
    const F = (cam.projectionMatrix.elements[5] * innerHeight) / 2,
      u = Math.min(1, (innerWidth * 0.5) / hand.w, (innerHeight * 0.8) / hand.h),
      d = (F * hand.px) / u;
    spot.position.set(((innerWidth / 2 - 16 - (hand.w * u) / 2) * d) / F, 0, -d).applyMatrix4(cam.matrixWorld);
    spot.quaternion.copy(cam.quaternion);
  }
  if (front) {
    const F = (cam.projectionMatrix.elements[5] * innerHeight) / 2,
      u = Math.min(1, (innerWidth * 0.9) / front.w, (innerHeight * 0.8) / front.h),
      d = Math.min(1.2, (F * PX) / u),
      z = (d * u) / (F * PX);
    front.m.scale.set(front.w * PX * z, front.h * PX * z, 1);
    front.m.position
      .set(0, front.modal ? 0 : (-(innerHeight / 2 - 20 - (front.h * u) / 2) * d) / F, -d)
      .applyMatrix4(cam.matrixWorld);
    front.m.quaternion.copy(cam.quaternion);
    front.m.updateMatrixWorld();
  }
  for (const k of cards.values()) {
    const to = hand === k ? spot : k.home,
      e = first ? 1 : 1 - Math.exp(-dt * 14);
    k.m.position.lerp(to.position, e);
    k.m.quaternion.slerp(to.quaternion, e);
    k.m.renderOrder = hand === k ? 9 : 0;
    k.m.material.depthTest = hand !== k;
  }
  follow();
  reach.frame(dt);
  tellView();
  gl.render(scene, cam);
  tellShown();
  hint();
  if (drawn) {
    drawn = false;
    hetu.drawn();
  }
  requestAnimationFrame(frame);
}
hetu.onPaint(paint);
hetu.onBoard(board);
hetu.onAsks(asked);
hetu.onClear(clear);
hetu.onDoor(({ at: where }) => {
  if (where === 'out') {
    boardAt = '';
    reach.over();
  } else if (where === 'in') reach.start();
});
requestAnimationFrame(frame);
if (hetu.tries)
  globalThis.room = {
    reach,
    pose,
    get plan() {
      return plan;
    },
    get front() {
      return front;
    },
    get asks() {
      return asks;
    },
    get hand() {
      return hand;
    },
    cards,
    get cords() {
      return cords;
    },
    cam,
    take,
    turn: (y, p) => {
      yaw = y;
      pitch = p;
    },
    on: (id, x, y) => {
      const k = id === FRONT ? front : cards.get(id);
      k.m.updateMatrixWorld();
      v.set(x / k.w - 0.5, 0.5 - y / k.h, 0)
        .applyMatrix4(k.m.matrixWorld)
        .project(cam);
      return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
    },
    ms: () => fps.reduce((a, b) => a + b, 0) / fps.length,
  };
