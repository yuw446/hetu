// A quick look at what a sign in Hetu's bar stands for, while the mouse rests on it or the keyboard is on it. It holds only words and figures: a press on the sign still
// opens its list, where things can be done, and a finger goes straight there.

const REST = 350,
  LEAVE = 200;

/** bar(): the bar, beside or under which it opens. */
export function makeGlance({ el, fill }, { bar }) {
  const box = el('div', { class: 'spend glance', id: 'glance', role: 'tooltip', hidden: true });
  let on = null,
    timer = 0;
  document.body.append(box);
  function shut() {
    clearTimeout(timer);
    on?.removeAttribute('aria-describedby');
    on = null;
    box.hidden = true;
  }
  const later = (what, ms) => {
    clearTimeout(timer);
    timer = setTimeout(what, ms);
  };
  function show(b, says) {
    const now = b.isConnected && !b.hidden && b.getAttribute('aria-expanded') !== 'true' && says();
    shut();
    if (!now) return;
    on = b;
    fill(box, now);
    box.hidden = false;
    b.setAttribute('aria-describedby', 'glance');
    const at = b.getBoundingClientRect(),
      its = bar().getBoundingClientRect(),
      side = document.body.classList.contains('side'),
      within = (x, most) => `${Math.max(8, Math.min(most - 8, x))}px`;
    Object.assign(box.style, {
      right: 'auto',
      bottom: 'auto',
      left: within(side ? its.right + 8 : at.right - box.offsetWidth, innerWidth - box.offsetWidth),
      top: within(side ? at.bottom - box.offsetHeight : its.bottom + 8, innerHeight - box.offsetHeight),
    });
  }
  box.addEventListener('pointerenter', () => clearTimeout(timer));
  box.addEventListener('pointerleave', () => later(shut, LEAVE));
  addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && on) {
        e.stopPropagation();
        shut();
      }
    },
    true,
  );
  addEventListener('blur', shut);
  addEventListener(
    'pointerdown',
    (e) => {
      if (!box.contains(e.target)) shut();
    },
    true,
  );
  return {
    /** b: the sign. says(): what to show, or null for nothing. */
    of(b, says) {
      let pressed = false; // closing its list gives the sign the keyboard back, and that's no wish to look at it
      b.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse' && !e.buttons) later(() => show(b, says), on ? 0 : REST);
      });
      b.addEventListener('pointerleave', () => later(shut, LEAVE));
      b.addEventListener('click', () => {
        pressed = true;
        shut();
      });
      b.addEventListener('focus', () => {
        if (!pressed && b.matches(':focus-visible')) later(() => show(b, says), REST);
        pressed = false;
      });
      b.addEventListener('blur', shut);
    },
    shut,
  };
}
