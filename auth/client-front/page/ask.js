// Shows one question of the app (../question.go) and passes on the answer. It decides nothing: the app takes one answer, with the word it gave this
// question, and a yes only once its own clock allows one. Everything is put in as text, never as HTML, and the page can't reach any address.
'use strict';
(() => {
  const ICONS = /*icons*/ {};
  const $ = (id) => document.getElementById(id);
  let key = '',
    over = false,
    since = Infinity, // when the question came to the front
    settled = false; // the window has the size for these words

  const send = (x) =>
    (window.chrome?.webview ?? window.webkit?.messageHandlers?.hetu ?? window.hetuTest).postMessage(
      JSON.stringify({ key, ...x }),
    );
  const say = (at) => {
    if (over) return;
    over = true;
    send({ do: 'answer', at });
  };
  const icon = (name) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', ICONS[name]);
    s.append(p);
    return s;
  };
  // The system calls back only for a page that it draws, so nothing counts as seen on a window that stayed empty.
  const drawn = (then) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => (document.visibilityState === 'visible' ? then() : drawn(then))),
    );
  let read = false;
  // The answers stay in sight. When the words are longer than the window, a line over the answers says so until their end was seen, and a yes waits for that.
  const size = () => {
    const w = $('words'),
      left = w.scrollHeight - w.clientHeight - w.scrollTop;
    document.body.classList.toggle('more', left > 2);
    if (left <= 2 && settled && !read) {
      read = true;
      drawn(() => send({ do: 'read' }));
    }
  };

  window.hetu = {
    ask(q) {
      key = q.key;
      for (const id of ['from', 'here', 'title', 'why', 'no']) $(id).textContent = q[id] || '';
      $('why').hidden = !q.why;
      $('facts').hidden = !q.facts?.length;
      for (const f of q.facts || []) {
        const name = document.createElement('dt'),
          is = document.createElement('dd');
        name.textContent = f.name;
        const words = document.createElement('bdi');
        words.dir = 'auto';
        words.textContent = f.is;
        if (f.theirs) is.className = 'theirs';
        is.append(words);
        if (f.link) {
          const b = document.createElement('button');
          b.textContent = f.link;
          b.addEventListener('click', (e) => e.isTrusted && send({ do: 'link' })); // the app knows where to
          is.prepend(b);
        }
        $('facts').append(name, is);
      }
      (q.yes || []).forEach((y, i) => {
        const b = document.createElement('button');
        if (y.icon && ICONS[y.icon]) b.append(icon(y.icon));
        b.append(y.title);
        b.disabled = true;
        b.addEventListener('click', (e) => e.isTrusted && e.detail && say(i + 1)); // by the mouse or a finger. The keyboard's way is below
        $('yes').append(b);
      });
      document.body.hidden = false;
      $('no').focus();
      const last = [...$('words').children].filter((x) => !x.hidden).pop(), // what the whole question needs, whatever the window has now
        words = last.getBoundingClientRect().bottom - $('words').getBoundingClientRect().top + 4;
      const high =
        document.querySelector('header').offsetHeight + words + document.querySelector('footer').offsetHeight;
      send({ do: 'shown', high: Math.ceil(high * devicePixelRatio) });
      drawn(() => {
        since = performance.now();
        send({ do: 'drawn' });
      });
      setTimeout(() => ((settled = true), size()), 150);
    },
    /** Whether a yes can be pressed now. The app holds it for a second each time the window comes to the front. */
    let(may) {
      for (const b of $('yes').children) b.disabled = !may;
      if (!may) $('no').focus();
    },
  };
  $('no').addEventListener('click', () => say(0));
  addEventListener('focus', () => since < Infinity && (since = performance.now()));
  // A key in the first second was likely meant for the window that was in front before, so it says nothing, not even no.
  const early = () => performance.now() - since < 1000;
  // Escape says no, and so does Return until Tab has gone to another button. A key that is held down never says yes.
  addEventListener(
    'keydown',
    (e) => {
      const at = [...$('yes').children].indexOf(e.target.closest?.('button'));
      if (['Escape', 'Enter', ' '].includes(e.key) && early()) return e.preventDefault();
      if (e.key === 'Escape') say(0);
      else if (e.key !== 'Enter' && e.key !== ' ') return;
      else if (at >= 0) {
        if (e.isTrusted && !e.repeat) say(at + 1);
      } else if (e.target.closest?.('dd button')) return;
      else if (e.key === 'Enter' && !e.repeat) say(0);
      e.preventDefault();
    },
    true,
  );
  addEventListener('resize', size);
  $('words').addEventListener('scroll', size);
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => e.preventDefault());
  send({ do: 'ready' });
})();
