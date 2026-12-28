// What a Webcam card does to its picture before it goes on: mirror, turn, zoom, shape, and light and colour. No page in here, only the
// rules, so tests can run them; gpu.js draws it, in one go on the graphics card, and every card after the webcam gets the result.
//
// On a pane: framing: { mirror: true, turn: 1 to 3 (quarters, clockwise), zoom: 1 to 4, x, y: which part is shown, 0 to 1 from the left
// and the top, shape, light, contrast, colour: -1 to 1 }. Only what isn't as the camera gives it is kept.

/** The shapes a picture can be cut to: how wide for its height. */
export const SHAPES = {
  whole: { label: 'Whole' },
  wide: { label: 'Wide', is: 16 / 9 },
  square: { label: 'Square', is: 1 },
  tall: { label: 'Tall', is: 9 / 16 },
  circle: { label: 'Circle', is: 1 },
};
export const PLAIN = {
  mirror: false,
  turn: 0,
  zoom: 1,
  x: 0.5,
  y: 0.5,
  shape: 'whole',
  light: 0,
  contrast: 0,
  colour: 0,
};
const RANGE = { zoom: [1, 4], x: [0, 1], y: [0, 1], light: [-1, 1], contrast: [-1, 1], colour: [-1, 1] };

/** A pane's framing, made whole: what's missing or wrong is as the camera gives it. */
export function framingOf(pane) {
  const f = pane?.framing || {},
    out = { ...PLAIN };
  if (f.mirror === true) out.mirror = true;
  if ([1, 2, 3].includes(f.turn)) out.turn = f.turn;
  if (Object.hasOwn(SHAPES, String(f.shape))) out.shape = f.shape;
  for (const [k, [least, most]] of Object.entries(RANGE))
    if (Number.isFinite(f[k])) out[k] = Math.round(Math.max(least, Math.min(most, f[k])) * 1000) / 1000;
  return out;
}
/** What of it is kept with the board, or null when the picture is as the camera gives it. */
export function keptFraming(f) {
  const whole = framingOf({ framing: f }),
    out = Object.fromEntries(Object.entries(whole).filter(([k, v]) => v !== PLAIN[k]));
  return Object.keys(out).length ? out : null;
}

/**
 * How to draw it, for a camera's picture of w by h: the size it goes on in, and where each point of it comes from in the camera's picture.
 * A point (x, y) from 0 to 1, y going up as on a graphics card, comes from off + across * x + up * y. Zooming doesn't change the size,
 * so a recording goes on. round: only a circle shows. tone: [light, contrast, colour]. moves: which ways there's more to see.
 */
export function planOf(framing, w, h) {
  const f = framingOf({ framing }),
    onSide = f.turn % 2 === 1,
    W = onSide ? h : w,
    H = onSide ? w : h,
    is = SHAPES[f.shape].is || W / H;
  const wide = Math.max(1, Math.round(Math.min(W, H * is))),
    high = Math.max(1, Math.round(Math.min(H, W / is)));
  const across = wide / W / f.zoom,
    up = high / H / f.zoom; // how much of the turned picture is shown
  const left = f.x * (1 - across),
    low = (1 - f.y) * (1 - up);
  // From a point of what's shown, to the turned picture (mirrored as seen), to the camera's own.
  const from = (x, y) => {
    let a = left + across * x;
    const b = low + up * y;
    if (f.mirror) a = 1 - a;
    return [
      [a, b],
      [1 - b, a],
      [1 - a, 1 - b],
      [b, 1 - a],
    ][f.turn];
  };
  const off = from(0, 0),
    x = from(1, 0),
    y = from(0, 1);
  return {
    w: wide,
    h: high,
    off,
    across: [x[0] - off[0], x[1] - off[1]],
    up: [y[0] - off[0], y[1] - off[1]],
    round: f.shape === 'circle',
    tone: [f.light, f.contrast, f.colour],
    moves: { x: across < 0.999, y: up < 0.999 },
    part: { across, up },
  };
}
/** Drag the picture by dx and dy, each a share of what's shown: the framing with another part in it. */
export function dragged(framing, dx, dy, w, h) {
  const f = framingOf({ framing }),
    { part, moves } = planOf(f, w, h),
    to = (at, by, share, can) => (can ? Math.max(0, Math.min(1, at - (by * share) / (1 - share))) : at);
  return { ...f, x: to(f.x, dx, part.across, moves.x), y: to(f.y, dy, part.up, moves.y) };
}

/** GLSL for gpu.js: v is the point drawn. */
export const GLSL = `vec2 q = v - 0.5;
  vec3 s = at(off + across * v.x + up * v.y);
  s = pow(s, vec3(exp2(-1.6 * tone.x)));
  s = (s - 0.5) * (tone.y < 0.0 ? 1.0 + 0.85 * tone.y : 1.0 + 1.5 * tone.y) + 0.5;
  s = mix(vec3(luma(s)), s, tone.z < 0.0 ? 1.0 + tone.z : 1.0 + 1.5 * tone.z);
  return ring > 0.5 ? s * smoothstep(0.0, 1.5, (0.5 - length(q)) * size.x) : s;`;
