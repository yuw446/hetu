// A question about something Live (src/agents/live-uses.js, live-asks.js): a yes there may not be possible to take back, so its button works only once all of what's
// asked was in view.

/** button works once the end of box was seen, and a line under the box says so. A box without a scroll bar is seen as soon as it's there. */
export function untilSeen(el, box, button) {
  const hint = el('p', { class: 'to-the-end', hidden: true }, 'Scroll to the end of it to allow it.');
  box.after(hint);
  button.disabled = true;
  const look = () => {
    if (!box.clientHeight) return;
    if (box.scrollTop + box.clientHeight < box.scrollHeight - 4) {
      hint.hidden = false;
      return;
    }
    button.disabled = false;
    hint.classList.add('done'); // its place stays, so nothing moves under the pointer
    box.removeEventListener('scroll', look);
    size.disconnect();
  };
  const size = new ResizeObserver(look);
  size.observe(box);
  box.addEventListener('scroll', look, { passive: true });
}

/** Where a use goes and what that means, in Hetu's own words. offs: from the server. */
export function goesTo(el, offs) {
  const to = [...new Set(offs.filter((o) => o.why === 'live').flatMap((o) => o.to || []))];
  return to.length
    ? el('p', { class: 'tool-to' }, 'To ', el('b', {}, to.join(', ')), ', outside Hetu. It can’t be taken back.')
    : null;
}
