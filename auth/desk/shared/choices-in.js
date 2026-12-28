// The rows of a <select> whose choices come and go while it's on the page, also while it's open or has the keyboard.

/**
 * Show these choices, [[value, text]], with this one chosen. Rows that stay are kept and only their words change, since a list that's filled
 * anew falls back to its first row. What's chosen is always set, whoever has the focus: a pick is only over when it's saved, and then it's this one.
 */
export function choicesIn(el, select, rows, chosen) {
  const had = new Map([...select.options].map((o) => [o.value, o])),
    want = rows.filter(Boolean),
    keep = new Set(want.map(([value]) => value));
  for (const [value, o] of had) if (!keep.has(value)) o.remove();
  for (const [i, [value, text]] of want.entries()) {
    const o = had.get(value) || el('option', { value }, text);
    if (o.textContent !== text) o.textContent = text;
    if (select.options[i] !== o) select.insertBefore(o, select.options[i] || null);
  }
  if (select.value !== chosen) select.value = chosen;
}

/** What's under the choice while the model on a computer can't be asked: the row in the list may be too narrow to say so. its: { name, on }, or nothing. */
export const offNow = (its, waits) =>
  its?.on === false ? `${its.name} isn’t connected now, so a run ${waits ? 'waits for it' : 'stops'}.` : '';
