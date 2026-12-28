// Bringing Fran to a place on the desk and back, when someone else points at it: an agent's tour (tour.js), or a question to come and look (come-look.js).
// desk: what touring.js lets them do there.
const FAR = 2.5; // more windows away than this, it fades over: a long sweep is hard on the eyes

const middle = (cam, w, h) => ({ x: (w / 2 - cam.x) / cam.scale, y: (h / 2 - cam.y) / cam.scale });
/** The camera on its way from a to b in a window of w × h, at t from 0 to 1: the middle goes straight, the zoom evenly. */
export function between(a, b, w, h, t) {
  const from = middle(a, w, h),
    to = middle(b, w, h),
    e = t * t * (3 - 2 * t),
    scale = a.scale * (b.scale / a.scale) ** e;
  return {
    scale,
    x: w / 2 - (from.x + (to.x - from.x) * e) * scale,
    y: h / 2 - (from.y + (to.y - from.y) * e) * scale,
  };
}
/** How far apart two views are, in windows, a doubling of the zoom counting as one. */
export function farness(a, b, w, h) {
  const p = middle(a, w, h),
    q = middle(b, w, h),
    scale = Math.min(a.scale, b.scale);
  return Math.hypot(((p.x - q.x) * scale) / w, ((p.y - q.y) * scale) / h) + Math.abs(Math.log2(a.scale / b.scale));
}
/** How long a move takes, in ms. Never under 450, so a short one isn't a jerk. */
export const glideFor = (far) => Math.round(Math.min(1300, 450 + 500 * far));

export function makeGliding(desk) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  /** Do something out of sight: the board fades, changes and comes back. */
  async function fade(change) {
    if (still.matches) return change();
    document.body.classList.add('tour-away');
    await new Promise((go) => {
      setTimeout(go, 180);
    });
    try {
      change();
    } finally {
      document.body.classList.remove('tour-away');
    }
  }
  async function glide(to, off) {
    const from = desk.camera(),
      { width: w, height: h } = desk.size(),
      far = farness(from, to, w, h);
    if (far < 0.005) return;
    if (still.matches) {
      desk.camera(to);
      return;
    }
    if (far > FAR)
      return fade(() => {
        if (!off()) desk.camera(to);
      });
    const ms = glideFor(far),
      began = performance.now();
    await new Promise((done) => {
      const step = () => {
        if (off()) return done();
        const at = Math.min(1, (performance.now() - began) / ms);
        desk.camera(at === 1 ? to : between(from, to, w, h, at));
        if (at < 1) requestAnimationFrame(step);
        else done();
      };
      requestAnimationFrame(step);
      setTimeout(done, ms + 3000); // a tab put away draws no frames
    });
  }
  /** Go to { board, cards, near, shows }, with a ring round the cards. The stacks opened for it are added to folders. off(): whether it has to stop. */
  async function arrive({ board, cards, near = [], shows = null }, folders, off) {
    if (desk.here() !== board) {
      desk.mark([]);
      await fade(() => {
        desk.fold(folders);
        desk.open(board);
      });
      if (off()) return;
    }
    for (const id of cards) folders.push(...desk.reveal(id));
    desk.mark(cards);
    if (desk.phone()) await desk.scrollTo(cards[0] || (shows && desk.within(shows)), still.matches);
    else await glide(shows ? desk.viewOf(shows) : desk.viewFor([...cards, ...near]), off);
  }
  /** Back to { board, at }, with the stacks folded again. */
  function goBack({ board, at }, folders) {
    if (desk.here() !== board) {
      desk.fold(folders);
      desk.open(board);
    }
    desk.fold(folders);
    desk.goTo(at);
    desk.keepCamera();
  }
  return { arrive, goBack };
}
