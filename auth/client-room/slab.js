// A slab: a small sheet of the room's own that floats in front of you, with buttons on it. The panel, a card's menu, the keys and the pill at the
// bottom are each one. What points at it gives a ray, so a hand controller could press it as well as the mouse does.
import * as T from 'three';

export const INK = '#ecebe4',
  SOFT = '#b5b2a6',
  FAINT = '#7d7a6f',
  LINE = '#34312a',
  GLOW = '#ff8a3d';
const SHARP = 2,
  FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

/** What a slab is drawn with, over a canvas's own context. */
export function pen(g) {
  const box = (x, y, w, h, r, fill, line) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (line) {
      g.strokeStyle = line;
      g.lineWidth = 1;
      g.stroke();
    }
  };
  /** One line of text, cut with … where it doesn't fit. y: its middle. Answers how wide it came out. */
  const text = (s, x, y, { size = 14, weight = 400, colour = INK, width = Infinity, align = 'left' } = {}) => {
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = colour;
    g.textAlign = align;
    g.textBaseline = 'middle';
    s = String(s).replace(/\s+/g, ' ');
    if (g.measureText(s).width > width) {
      let n = s.length;
      while (n > 1 && g.measureText(`${s.slice(0, n)}…`).width > width) n--;
      s = `${s.slice(0, n).trimEnd()}…`;
    }
    g.fillText(s, x, y);
    return g.measureText(s).width;
  };
  /** An icon by its lines on a 24 grid, as the desk's icons are (desk/shared/icons.js). x, y: its middle. */
  const icon = (d, x, y, { size = 20, colour = INK } = {}) => {
    if (!d) return;
    g.save();
    g.translate(x - size / 2, y - size / 2);
    g.scale(size / 24, size / 24);
    g.strokeStyle = colour;
    g.lineWidth = 2;
    g.lineCap = g.lineJoin = 'round';
    g.stroke(new Path2D(d));
    g.restore();
  };
  return { g, box, text, icon };
}

/** order: how far on top it's drawn. draw(pen, spot, over): draws it; spot({ x, y, w, h, does, … }) makes a place that can be pressed, and over is the one pointed at. */
export function makeSlab(scene, order, draw) {
  const canvas = document.createElement('canvas'),
    g = canvas.getContext('2d'),
    p = pen(g),
    material = new T.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false }),
    m = new T.Mesh(new T.PlaneGeometry(1, 1), material);
  let spots = [],
    over = null,
    size = [1, 1],
    px = 0.001;
  m.renderOrder = order;
  m.visible = false;
  scene.add(m);
  const same = (a, b) => a?.key === b?.key;
  /** w, h: its size in pixels. */
  function redraw(w = size[0], h = size[1]) {
    if (w !== size[0] || h !== size[1] || !material.map) {
      size = [w, h];
      canvas.width = w * SHARP;
      canvas.height = h * SHARP;
      material.map?.dispose();
      material.map = new T.CanvasTexture(canvas);
      material.map.colorSpace = T.SRGBColorSpace;
      material.map.anisotropy = 8;
      material.needsUpdate = true;
      m.scale.set(w * px, h * px, 1);
    }
    g.setTransform(SHARP, 0, 0, SHARP, 0, 0);
    g.clearRect(0, 0, w, h);
    const was = over;
    spots = [];
    draw(p, (s) => spots.push({ key: s.does, ...s }) && same(was, { key: s.key ?? s.does }), was);
    over = spots.find((s) => same(s, was)) || null;
    material.map.needsUpdate = true;
  }
  return {
    m,
    redraw,
    get size() {
      return size;
    },
    get spots() {
      return spots;
    },
    /** How big one of its pixels is, in metres. */
    scale(to) {
      px = to;
      m.scale.set(size[0] * px, size[1] * px, 1);
    },
    /** Where a ray meets it: { x, y, spot }, or null. */
    at(ray) {
      const h = m.visible && ray.intersectObject(m)[0];
      if (!h) return null;
      const x = h.uv.x * size[0],
        y = (1 - h.uv.y) * size[1];
      return {
        x,
        y,
        spot: spots.find((s) => !s.off && x >= s.x && y >= s.y && x < s.x + s.w && y < s.y + s.h) || null,
      };
    },
    /** What's pointed at, so that it's lit. */
    point(spot) {
      if (same(spot, over)) return;
      over = spot;
      redraw();
    },
  };
}
