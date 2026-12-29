import { renderWithCopy } from '../notes/code-copy.js';
// How an AI's answer is drawn on a card: whole, while it's being written, and with only the new words fading in.

export function makeAnswers(ai) {
  const { el, fill, iconButton } = ai;
  const answerEl = (text, extra = '') => {
    let body;
    try {
      body = renderWithCopy(iconButton, text, { onWiki: (t) => el('span', { class: 'wiki' }, t) });
    } catch {
      body = el('pre', {}, text);
    }
    return el('div', { class: `notes-view ai-text ${extra}` }, body);
  };
  /** A result while its next version is being written: the new blocks that are whole, then the last version's others, dimmed.
   *  So nothing jumps, and what stays the same doesn't move. */
  function partly(text, last) {
    const next = answerEl(text),
      old = [...answerEl(last).childNodes],
      whole = Math.max(0, next.childNodes.length - 1);
    if (old.length > whole) {
      next.lastChild?.remove();
      for (const n of old.slice(whole)) {
        if (n.classList) n.classList.add('ai-old');
        next.append(n);
      }
    }
    return next;
  }
  const FADE_IN = 200; // ms, as --fade in guide/card.css
  /** Put an answer in its place, leaving the blocks that haven't changed as they are, with what is selected in them.
   *  marks: while it's being written, when each length of it came, [{ from, at }], so that only new words fade in. */
  function grow(out, fresh, marks = null) {
    const old =
        out.childNodes.length === 1 && out.firstElementChild?.classList.contains('ai-text')
          ? out.firstElementChild
          : null,
      box = old || fresh;
    // What each block was before its new words were wrapped to fade in, to compare with.
    const plain = [...fresh.childNodes].map((n) => n.cloneNode(true)),
      was = (old && drawn.get(old)) || [];
    let n = 0;
    if (old) {
      while (n < was.length && n < plain.length && plain[n].isEqualNode(was[n])) n++;
      while (old.childNodes.length > n) old.lastChild.remove();
      old.append(...[...fresh.childNodes].slice(n));
    } else fill(out, fresh);
    drawn.set(box, plain);
    if (!marks) return;
    const now = performance.now(),
      start = [...box.childNodes].slice(0, n).reduce((sum, x) => sum + x.textContent.length, 0),
      had = was.reduce((sum, x) => sum + x.textContent.length, 0);
    marks.push({ from: marks.length || marks.begun ? had : 0, at: now });
    marks.begun = true; // a new answer is new from its first word
    while (marks.length && now - marks[0].at > FADE_IN) marks.shift();
    if (!marks.length) return;
    // Each redraw makes the last paragraph anew, so words still on their way in go on from where they were.
    const texts = [],
      collect = (x) => {
        if (x.nodeType === Node.TEXT_NODE) texts.push(x);
        else x.childNodes.forEach(collect);
      };
    let at = start;
    [...box.childNodes].slice(n).forEach(collect);
    for (let t of texts) {
      const end = at + t.length;
      for (const [i, m] of marks.entries()) {
        const a = Math.max(at, m.from),
          z = Math.min(end, marks[i + 1]?.from ?? Infinity);
        if (a >= z || !t.data.trim()) continue;
        if (a > at) {
          t = t.splitText(a - at);
          at = a;
        }
        const rest = z < end ? t.splitText(z - at) : null,
          span = el('span', { class: 'ai-new', style: { 'animation-delay': `${Math.round(m.at - now)}ms` } });
        t.replaceWith(span);
        span.append(t);
        if (!rest) break;
        t = rest;
        at = z;
      }
      at = end;
    }
  }
  const drawn = new WeakMap(); // an answer on the page → its blocks as they were made

  return { answerEl, partly, grow };
}
