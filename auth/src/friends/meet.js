/* global makePointers, placeAmong, makeHolds, CARDS, by, ABOUT, stage, view, world */
/* Everybody's pointers on a friend's page: the owner's, the other friends', and where this one points, which is said only while they follow (follow.js). The pointers themselves are
   the desk's own (desk/friends/pointers.js). What's typed as a name goes to the others with it. Nothing else a friend does is sent. */
window.meet = (() => {
  const at = (id) => document.getElementById(id),
    PACE = 110, // ms between two places
    LIFTED = 1000; // ms a place stays after a finger left it
  const own = at('mine'),
    panel = at('meeting'),
    field = at('called'),
    tick = at('pointing'),
    layer = document.createElement('div');
  layer.className = 'pointers';
  layer.setAttribute('aria-hidden', 'true');
  world.append(layer);
  const all = makePointers({
    layer,
    boxOf(id) {
      const c = by.get(id);
      return c && !c.pane.hidden ? c : null;
    },
  });
  const rings = makeHolds({ paneOf: (id) => (follows && by.get(id)?.pane) || null });
  let holds = [];
  let you = 0,
    follows = false, // this friend follows, and doesn't try a copy
    allowed = true, // the owner lets friends' pointers be seen
    there = false, // this page's line to Hetu is open: before that nothing said counts
    works = true, // the address for it answers
    place = null,
    said = 'null',
    last = -Infinity,
    waits = 0,
    lifts = 0,
    busy = false;
  const on = () => follows && allowed && works && tick.checked;

  async function send(more = {}) {
    clearTimeout(waits);
    waits = 0;
    if (!works || !there) return;
    if (busy) return void later(more);
    const now = on() ? place : null;
    busy = true;
    said = JSON.stringify(now);
    last = performance.now();
    try {
      const r = await fetch('hand', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...now, ...more, show: ABOUT.show }),
      });
      if (r.ok) {
        const x = await r.json();
        if (x.you !== you) {
          you = x.you || 0;
          all.show(String(you), null);
          own.dataset.look = (you - 1) % 8;
          if (document.activeElement !== field) field.value = x.name || '';
        }
        // The owner's own look beside friends isn't one more person.
        if (!you) works = false;
      } else if ([401, 403, 404, 405].includes(r.status)) works = false;
      if (!works) draw();
    } catch {
      said = ''; // it's said again with the next one
    } finally {
      busy = false;
    }
  }
  let extra = {};
  function later(more = {}) {
    extra = { ...extra, ...more };
    waits ||= setTimeout(
      () => {
        const x = extra;
        extra = {};
        waits = 0;
        if (Object.keys(x).length || JSON.stringify(on() ? place : null) !== said) send(x);
      },
      Math.max(20, last + PACE - performance.now()),
    );
  }
  let was = null; // the last place on the page: { x, y, over, down, touch }
  /** Where the pointer is, by the cards here. In the bars, or off the page, it's nowhere. */
  function points(e) {
    was = {
      x: e.clientX,
      y: e.clientY,
      over: !panel.contains(e.target) && !e.target.closest?.('header, .zoom'),
      down: e.buttons > 0,
      touch: e.pointerType === 'touch',
    };
    clearTimeout(lifts);
    spots();
  }
  function spots() {
    if (!on() || !was) return;
    const r = stage.getBoundingClientRect(),
      over = was.over && was.y > r.top,
      spot =
        over &&
        placeAmong(
          CARDS.filter((c) => !c.pane.hidden),
          (was.x - r.left - view.x) / view.k,
          (was.y - r.top - view.y) / view.k,
        );
    place = spot ? { ...spot, down: was.down, touch: was.touch } : null;
    later();
  }
  function gone() {
    was = place = null;
    if (on()) later();
  }
  // Before moves.js, which keeps a press that moves the board to itself.
  for (const t of ['pointermove', 'pointerdown', 'pointerup'])
    document.addEventListener(
      t,
      (e) => {
        points(e);
        if (t === 'pointerup' && e.pointerType === 'touch') lifts = setTimeout(gone, LIFTED);
      },
      true,
    );
  document.addEventListener('pointercancel', gone);
  document.documentElement.addEventListener('pointerleave', (e) => e.pointerType !== 'touch' && gone());
  document.addEventListener('visibilitychange', () => document.hidden && gone());

  function draw() {
    own.hidden = !allowed || !works;
    own.classList.toggle('rests', !follows);
    if (own.hidden || !follows) panel.hidePopover?.();
    own.classList.toggle('off', !tick.checked);
    layer.classList.toggle('alone', !on());
  }
  tick.addEventListener('change', () => {
    draw();
    send();
  });
  field.addEventListener('input', () => {
    clearTimeout(field.waits);
    field.waits = setTimeout(() => later({ name: field.value }), 400);
  });
  field.addEventListener('keydown', (e) => e.key === 'Enter' && panel.hidePopover?.());
  return {
    /** The owner's place, or null. */
    owner: (hand, name) => all.show('owner', hand && { ...hand, name }),
    /** Friends' places, by number, as they change. */
    others(hands) {
      for (const [n, x] of Object.entries(hands)) if (Number(n) !== you) all.show(n, x);
    },
    /** Whose hands are on which card. name: the owner's, '' while they're away. */
    hold(list, name) {
      holds = list
        .filter((x) => x.by !== you && (x.by !== 'owner' || name))
        .map((x) => (x.by === 'owner' ? { ...x, name } : x));
      rings.show(follows ? holds : []);
      all.hold(holds);
    },
    /** All there are now: whoever isn't named is gone. */
    anew() {
      all.clear('owner');
      there = true;
      send(); // which number is this friend's
    },
    allow(x) {
      if (allowed === x) return;
      allowed = x;
      draw();
    },
    /** The page follows now, or doesn't any more. */
    mode(x) {
      follows = x;
      place = null;
      rings.show(x ? holds : []);
      draw();
      send();
    },
    /** The board was moved, or is drawn at another size: what's under the pointer is another place. */
    moved() {
      layer.style.setProperty('--back', String(1 / view.k));
      spots();
    },
    again: all.again,
    on,
  };
})();
