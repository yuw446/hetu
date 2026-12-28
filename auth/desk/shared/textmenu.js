// The menu of a text field: Cut, Copy, Paste and Select all, and the menu of the card it's in. The browser's own menu, with its spelling, stays on
// Shift and right click. A field in a custom card is in a sealed page: made-frame.js says what's chosen there, and does what's picked here.
//
// Paste reads the clipboard, which browsers guard: Firefox and Safari show a small Paste button of their own when the text came from another site or
// app, and Chrome asks once. ⌘V or Ctrl+V never asks.
import { keyboard } from '../settings/safe.js';
const MAC = /Mac|iP(hone|ad|od)/.test(globalThis.navigator?.platform || ''),
  KEY = MAC ? '⌘' : 'Ctrl+';
const TEXT =
  'textarea, input:not([type]), input:is([type="text"], [type="search"], [type="url"], [type="email"], [type="tel"], [type="number"], [type="password"])';

/**
 * The items. can: { write: it can be changed, secret: it's a password, picked: some of it is chosen, any: there's text in it, paste: the clipboard can be read }.
 * act: { cut, copy, paste, all }. card: the items of the card it's in, a function, or null.
 */
export function textItems(can, act, card = null) {
  return [
    can.write ? { label: 'Cut', key: `${KEY}X`, disabled: !can.picked || can.secret, onSelect: act.cut } : null,
    { label: 'Copy', key: `${KEY}C`, disabled: !can.picked || can.secret, onSelect: act.copy },
    can.write && can.paste ? { label: 'Paste', key: `${KEY}V`, onSelect: act.paste } : null,
    { label: 'Select all', key: `${KEY}A`, disabled: !can.any, onSelect: act.all },
    'sep',
    card ? { label: 'This card', items: card } : null,
    'sep',
    { label: 'Spelling: Shift and right click', hint: true },
  ];
}
/** Whether a page may read the clipboard at all here. */
export const canPaste = () => typeof globalThis.navigator?.clipboard?.readText === 'function';
/** What's in the clipboard as text. '' for none, null when the browser or the person said no. */
export const readClip = () => navigator.clipboard.readText().catch(() => null);
/** The same with its bold and links, for a field that keeps those: { text, html }, or null. */
async function readRich() {
  if (!navigator.clipboard.read) {
    const text = await readClip();
    return text === null ? null : { text, html: '' };
  }
  try {
    const got = { text: '', html: '' };
    for (const x of await navigator.clipboard.read())
      for (const [k, type] of [
        ['text', 'text/plain'],
        ['html', 'text/html'],
      ])
        if (x.types.includes(type)) got[k] ||= await (await x.getType(type)).text();
    return got;
  } catch {
    return null;
  }
}

/** Put text where the caret is, as a paste would: the field hears a paste first, and may take it its own way. */
export function putIn(field, text, html = '') {
  // Whatever watches over a card hears of it first: a sensitive one asks for its check (desk.js).
  if (
    !field.dispatchEvent(
      new InputEvent('beforeinput', { inputType: 'insertFromPaste', data: text, bubbles: true, cancelable: true }),
    )
  )
    return;
  let taken = false;
  try {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    if (html) data.setData('text/html', html);
    taken = !field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  } catch {}
  if (!taken && !document.execCommand('insertText', false, text) && field.setRangeText) {
    field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end');
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: text }));
  }
}

/** The menu for a field on this page, or null for one that isn't for text. fixed(field): it can't be changed now. card(field): the items of its card. */
export function textMenu(field, { fixed = () => false, card = () => null, said = () => {} } = {}) {
  const rich = !field.matches('input, textarea, select');
  if (!rich && !field.matches(TEXT)) return null;
  const at = getSelection(),
    range = rich && at.rangeCount && field.contains(at.anchorNode) ? at.getRangeAt(0).cloneRange() : null,
    secret = field.type === 'password';
  let picked;
  if (rich) picked = !!range && !range.collapsed;
  else {
    try {
      picked = field.selectionStart === null ? !!String(at) : field.selectionStart !== field.selectionEnd;
    } catch {
      picked = false;
    }
  }
  /** Back in the field, with what was chosen. */
  const back = () => {
    field.focus({ preventScroll: true });
    if (range && field.contains(range.startContainer)) {
      at.removeAllRanges();
      at.addRange(range);
    }
  };
  const copy = (how) => {
    back();
    if (!document.execCommand(how)) said(`That didn’t work. ${KEY}${how === 'cut' ? 'X' : 'C'} does it.`);
  };
  const can = {
    write: !(field.readOnly || field.disabled) && !fixed(field),
    secret,
    picked,
    any: rich ? !!field.textContent : !!field.value,
    paste: canPaste(),
  };
  const inside = card(field);
  return {
    title: 'Text',
    restore: field,
    quiet: true,
    into: field.closest('dialog[open]') || document.body,
    items: textItems(
      can,
      {
        cut: () => copy('cut'),
        copy: () => copy('copy'),
        paste: async () => {
          back();
          const got = rich ? await readRich() : { text: await readClip() };
          if (!got || got.text === null) return said(`The browser didn’t let Hetu paste. ${KEY}V does it.`);
          if (got.text && field.isConnected) {
            back();
            putIn(field, got.text, got.html);
          }
        },
        all: () => {
          back();
          if (rich) {
            const r = document.createRange();
            r.selectNodeContents(field);
            at.removeAllRanges();
            at.addRange(r);
          } else field.select();
        },
      },
      inside,
    ),
  };
}

/**
 * The same for a field in a custom card. can: what its page said, which could be anything. tell({ do, value }): hand it on to that page. frame: where it is.
 * Its page has no clipboard, so this one copies and pastes for it. The menu is opened with asked, since the card chose when and where (asked.js).
 */
export function madeTextMenu(m, { frame, tell, card = null, said = () => {} }) {
  const text = typeof m.picked === 'string' && m.secret !== true ? m.picked.slice(0, 100_000) : '';
  let busy = false;
  const back = (what) => {
    keyboard.give(frame);
    tell(what);
  };
  const act = (fn) => async () => {
    busy = true;
    back(await fn());
  };
  // The page that has the focus is the one that may use the clipboard, so the card gets it back afterwards.
  const write = async (then) => {
    try {
      await navigator.clipboard.writeText(text);
      return { do: then };
    } catch {
      said('The browser didn’t let Hetu copy.');
      return { do: 'back' };
    }
  };
  return {
    title: 'Text',
    restore: {
      isConnected: true,
      focus: () =>
        setTimeout(() => {
          if (!busy) back({ do: 'back' });
        }, 0),
    },
    items: textItems(
      { write: m.write === true, secret: m.secret === true, picked: !!text, any: m.any === true, paste: canPaste() },
      {
        cut: act(() => write('cut')),
        copy: act(() => write('back')),
        paste: act(async () => {
          const value = await readClip();
          if (value === null) said(`The browser didn’t let Hetu paste. ${KEY}V does it.`);
          return value ? { do: 'paste', value } : { do: 'back' };
        }),
        all: act(async () => ({ do: 'all' })),
      },
      card,
    ),
  };
}
