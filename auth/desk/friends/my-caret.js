// Where your caret is in a note of a board you work on with somebody (visiting.js): the owner sees it there (carets.js).
// Only a line and a place in it are sent, and only once the words before it are saved.
const PACE = 150, // ms between two places
  STILL = 15_000; // the same one is said again, so that it stays

/** tell(note, text, at): at is [line, column], or null once it's nowhere. Answers whether that's settled. */
export function followCaret(tell) {
  let last = null, // { id, key }
    timer = 0,
    busy = false,
    asked = false;
  const box = () => {
    const body = document.hasFocus() && document.activeElement?.closest('.notes-body.rich'),
      id = body && body.closest('.notes')?.card?.id;
    return id && body.caret ? { id, body } : null;
  };
  const soon = (ms = PACE) => {
    clearTimeout(timer);
    timer = setTimeout(go, ms);
  };
  async function go() {
    if (busy) return void (asked = true);
    busy = true;
    asked = false;
    const here = box(),
      at = here?.body.caret() ?? null;
    let settled = true;
    if (last && last.id !== here?.id) {
      const { id } = last;
      last = null;
      await tell(id, '', null);
    }
    if (at) {
      settled = await tell(here.id, here.body.value, at);
      if (settled) last = { id: here.id };
    }
    busy = false;
    if (asked) soon();
    else if (at) soon(settled ? STILL : 2 * PACE);
  }
  const moved = () => (box() || last) && soon();
  for (const on of ['selectionchange', 'focusin', 'focusout']) document.addEventListener(on, moved);
  for (const on of ['focus', 'blur']) addEventListener(on, moved);
  return {
    end() {
      clearTimeout(timer);
      for (const on of ['selectionchange', 'focusin', 'focusout']) document.removeEventListener(on, moved);
      for (const on of ['focus', 'blur']) removeEventListener(on, moved);
    },
  };
}
