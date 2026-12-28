/* global LEAVE */
/* What a link on a public website does, whichever card, label or part of the page it's in: it opens a new tab, which gets no hold on this page and isn't told
   where it came from. The page can ask first, and names the address then. LEAVE is written in ahead of it by ../cards/site-leaving.js:
     warn: 'away' asks before other sites, 'all' before every link, 'never' before none
     home: the domain that counts as the owner's own, like home.test
   Only http and https are looked at. A link to a place on this page, or to an email address, does what it always does. */
(() => {
  const LATE = 600, // ms after the question comes in which no press on it counts: a double click on the link would answer it unread
    framed = window !== window.top, // the preview on the desk (desk/settings/site-preview.js), whose frame opens nothing
    open = window.open.bind(window);
  const isOwn = (host) => [LEAVE.home, location.hostname].some((h) => h && (host === h || host.endsWith(`.${h}`)));
  const webOf = (address) => {
    try {
      const to = new URL(address, document.baseURI);
      return /^https?:$/.test(to.protocol) ? to : null;
    } catch {
      return null;
    }
  };
  const asks = (to) => framed || LEAVE.warn === 'all' || (LEAVE.warn === 'away' && !isOwn(to.hostname));

  let box = null, // the question, made when it's first needed
    since = 0;
  const make = (tag, props = {}, ...inside) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...inside);
    return n;
  };
  function build() {
    const style = make('style', {
      textContent: `
  #leave { box-sizing: border-box; width: min(360px, 100vw - 40px); max-height: calc(100vh - 40px); margin: auto; padding: 22px 24px 20px; border: 0; border-radius: 0; overflow: auto; background: #f4f1e8; color: #1b1a17; box-shadow: 0 1px 2px #0006, 0 12px 32px #0008; font: 400 14px/1.5 system-ui, sans-serif; text-align: left; white-space: normal; opacity: 1; transition: opacity 0.2s, transform 0.2s; }
  #leave::backdrop { background: #050507a6; transition: background 0.2s; }
  @starting-style { #leave[open] { opacity: 0; transform: translateY(6px); } #leave[open]::backdrop { background: #05050700; } }
  #leave :is(h2, p) { margin: 0; font: inherit; color: #5f5b52; }
  #leave .to { margin: 2px 0 10px; font-size: 19px; line-height: 1.3; font-weight: 600; color: #1b1a17; overflow-wrap: anywhere; } #leave .to span { font-size: 14px; font-weight: 400; color: #5f5b52; }
  #leave div { display: flex; justify-content: flex-end; align-items: center; gap: 8px; margin: 18px 0 0; }
  #leave div > * { box-sizing: border-box; display: grid; place-items: center; min-height: 44px; margin: 0; padding: 0 18px; border: 0; border-radius: 0; background: none; color: #1b1a17; font: 500 14px/1.2 system-ui, sans-serif; text-decoration: none; opacity: 1; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  #leave a { background: #1b1a17; color: #f4f1e8; } #leave a[hidden] { display: none; } #leave button:hover { text-decoration: underline; text-underline-offset: 3px; } #leave a:hover { background: #3a372f; }
  #leave :is(a, button):focus-visible { outline: 2px solid #1b1a17; outline-offset: 2px; }
  @media (prefers-reduced-motion: reduce) { #leave, #leave::backdrop { transition: none; } }`,
    });
    const what = make('h2', { id: 'leave-what' }),
      to = make('p', { className: 'to', id: 'leave-to' }),
      note = make('p', { id: 'leave-note' }),
      stay = make('button', { type: 'button' }),
      go = make('a', { target: '_blank', rel: 'noopener noreferrer' }, 'Open'),
      dialog = make('dialog', { id: 'leave' }, what, to, note, make('div', {}, stay, go));
    dialog.setAttribute('aria-labelledby', 'leave-what leave-to');
    dialog.setAttribute('aria-describedby', 'leave-note');
    const early = () => performance.now() - since < LATE;
    // A real link, so that the tab comes straight from the press: Safari opens none otherwise.
    go.addEventListener('click', (e) => {
      const counts = e.isTrusted && !early(); // a press by a person, and not one by a card's code
      if (!counts || framed) e.preventDefault();
      if (!counts) return;
      if (framed) nothing();
      else setTimeout(() => dialog.close());
    });
    dialog.addEventListener('click', (e) => {
      if (e.isTrusted && !early() && (e.target === stay || (e.target === dialog && beside(e)))) dialog.close();
    });
    const beside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.repeat) e.preventDefault(); // the key that pressed the link is still down
    });
    /** What the preview says in place of opening it. */
    const nothing = () => {
      note.textContent = 'The preview opens no links. On the website this one opens in a new tab.';
      go.hidden = true;
      stay.textContent = 'Close';
      stay.focus();
    };
    document.body.append(style, dialog);
    return { dialog, what, to, note, stay, go, nothing };
  }
  function ask(url) {
    box ||= build();
    const { dialog, what, to, note, stay, go, nothing } = box,
      rest = `${url.pathname}${url.search}`.replace(/^\/$/, '');
    what.textContent = isOwn(url.hostname) ? 'This link opens another page' : 'This link goes to another site';
    to.replaceChildren(url.host, make('span', {}, rest.length > 60 ? `${rest.slice(0, 60)}…` : rest)); // the host is as the browser reads it, so letters that only look like others show
    note.textContent = 'It opens in a new tab.';
    stay.textContent = 'Stay here';
    go.href = url.href;
    go.hidden = false;
    if (!dialog.open) dialog.showModal();
    since = performance.now();
    if (framed && LEAVE.warn !== 'all' && (LEAVE.warn === 'never' || isOwn(url.hostname))) nothing();
    else go.focus();
  }

  const pressed = (e) => {
    if (e.type === 'auxclick' && e.button !== 1) return;
    const a = e.composedPath().find((n) => n instanceof HTMLAnchorElement || n instanceof HTMLAreaElement),
      own = a?.getAttribute('href') ?? '#',
      to = own.startsWith('#') || a === box?.go ? null : webOf(own);
    if (!to) return;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    if (!asks(to)) return;
    e.preventDefault();
    ask(to);
  };
  // Before any card hears of it, since a card may keep a press to itself.
  addEventListener('click', pressed, true);
  addEventListener('auxclick', pressed, true); // the middle button opens a tab too
  window.open = (address) => {
    const to = webOf(address);
    if (to && asks(to)) ask(to);
    else if (to) open(to.href, '_blank', 'noopener,noreferrer');
    return null;
  };
})();
