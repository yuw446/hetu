/* The message box: a small page of Hetu's own in a frame (letter.html), so nothing on this page can read what's typed there. It goes into the empty element a
   card marks with `data-letter`, or else on a paper of its own behind a button. It's here only when the page's owner turned it on. */
(() => {
  const main = document.querySelector('main[data-letter]'),
    stage = document.getElementById('stage'),
    title = main.dataset.letter ? `Write to ${main.dataset.letter}` : 'Write a message',
    preview = 'preview' in main.dataset,
    MOST = 400,
    frames = new Map(); // each frame, and what Escape in it does
  function say(place, words) {
    const p = document.createElement('p');
    p.textContent = words;
    p.style.cssText = 'margin: 0; font: 400 14px/1.5 system-ui, sans-serif';
    place.replaceChildren(p);
  }
  /** Hetu's page is asked for only when its frame is in sight, so whoever never opens the box asks for nothing. none(): it was turned off since. */
  function fill(place, close, none) {
    if (place.firstChild) return;
    if (preview) {
      say(place, 'Visitors can write to you here. A preview sends nothing.');
      return;
    }
    const f = document.createElement('iframe');
    f.title = title;
    f.style.cssText = 'display: block; width: 100%; height: 0; border: 0';
    frames.set(f, close);
    place.append(f);
    near.observe(f);
    // An answer of "not there" says no height.
    f.addEventListener('load', () => {
      if (f.src) setTimeout(() => f.style.height === '0px' && none(), 500);
    });
  }
  const near = new IntersectionObserver((all) => {
    for (const { isIntersecting, target } of all)
      if (isIntersecting) {
        near.unobserve(target);
        target.src = '/letter';
      }
  });
  addEventListener('message', (e) => {
    const [f, close] = [...frames].find(([x]) => x.contentWindow === e.source) || [];
    if (!f || e.data?.letter !== 1) return;
    if (Number.isFinite(e.data.height)) f.style.height = `${Math.min(MOST, Math.max(0, e.data.height))}px`;
    if (e.data.close === true) close();
  });

  const seen = new Set();
  const look = () => {
    for (const box of stage.children)
      for (const place of box.shadowRoot?.querySelectorAll('[data-letter]') ?? [])
        if (!seen.has(place)) {
          seen.add(place);
          fill(
            place,
            () => place.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true })),
            () => place.replaceChildren(),
          );
          stage.removeAttribute('aria-hidden'); // there's something to read in it now
        }
  };
  look();
  if (seen.size) {
    new MutationObserver(look).observe(stage, { childList: true }); // a card for another shape of screen takes its place
    return;
  }
  const button = document.createElement('button'),
    paper = document.createElement('section');
  button.type = 'button';
  button.id = 'write';
  button.textContent = 'write';
  button.title = title;
  button.setAttribute('aria-label', title);
  button.setAttribute('aria-expanded', 'false');
  paper.id = 'letter';
  paper.hidden = true;
  paper.setAttribute('aria-label', title);
  const show = (on) => {
    paper.hidden = !on;
    button.setAttribute('aria-expanded', String(on));
    if (on)
      fill(
        paper,
        () => {
          show(false);
          button.focus();
        },
        () => say(paper, 'Messages are off just now.'),
      );
  };
  button.addEventListener('click', () => show(paper.hidden));
  addEventListener('keydown', (e) => e.key === 'Escape' && !paper.hidden && show(false));
  stage.addEventListener('pointerdown', () => show(false));
  (document.querySelector('footer') || document.querySelector('nav')).append(button);
  main.after(paper);
})();
