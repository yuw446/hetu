// A field for plain text that's drawn with its styling, for the chats: every line is a line of the text, to the letter, and what makes it bold or a list
// is only how it's drawn. A card or board that's named in it is one block (`place`), which stands for the words it has in the text. ../../desk/agents/chat-field.js is the rest: it says what's drawn how, and what to do where this doesn't come.
import { baseKeymap, splitBlock } from '@tiptap/pm/commands';
import { history, redo, undo, undoDepth } from '@tiptap/pm/history';
import { keymap } from '@tiptap/pm/keymap';
import { Fragment, Schema, Slice } from '@tiptap/pm/model';
import { EditorState, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet, EditorView } from '@tiptap/pm/view';

const schema = new Schema({
  nodes: {
    doc: { content: 'line+' },
    line: { content: '(text | place)*', whitespace: 'pre', parseDOM: ['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre'].map((tag) => ({ tag, preserveWhitespace: 'full' })), toDOM: () => ['p', 0] },
    text: {},
    // text: what it is in the text. place: where it leads, { card or board, picked: it's the owner's own pick, … }.
    place: { inline: true, atom: true, selectable: false, draggable: false, attrs: { text: {}, place: {} }, leafText: (n) => n.attrs.text, toDOM: (n) => ['span', n.attrs.text] },
  },
});
const lines = (text) => text.replace(/\r\n?/g, '\n').split('\n').map((t) => schema.node('line', null, t ? [schema.text(t)] : []));
const textOf = (doc, leaf) => { const out = []; doc.forEach((n) => out.push(n.textBetween(0, n.content.size, '', leaf))); return out.join('\n'); };
/** The text with something else, as long, where its blocks are, so a sign in a card's name styles nothing. */
const masked = (doc) => textOf(doc, (n) => '\uFFFC'.repeat(n.attrs.text.length));
/** A place in the document as one in the text. */
const toText = (doc, pos) => {
  const $p = doc.resolve(pos), i = $p.index(0); let at = 0;
  for (let k = 0; k < i; k++) at += doc.child(k).textContent.length + 1;
  return $p.depth ? at + $p.parent.textBetween(0, $p.parentOffset).length : Math.max(0, i === doc.childCount ? at - 1 : at);
};
/** And back. One inside a block is after it, or before it with side -1. */
const toDoc = (doc, at, side = 1) => {
  let left = Math.max(0, at), pos = 1;
  for (let i = 0; i < doc.childCount; i++) {
    const line = doc.child(i), n = line.textContent.length;
    if (left > n) { left -= n + 1; pos += line.nodeSize; continue; }
    for (let k = 0; k < line.childCount && left > 0; k++) {
      const c = line.child(k), w = c.isText ? c.text.length : c.attrs.text.length;
      if (left >= w) pos += c.nodeSize; else pos += c.isText ? left : side > 0 ? 1 : 0;
      left -= w;
    }
    return pos;
  }
  return doc.content.size - 1;
};
const QUIET = 'quiet'; // only how the text is held changed, not the text
let carried = null; // what was last copied or cut in such a field, if there are blocks in it: { text, slice }

const STYLE = new PluginKey('style');
/**
 * Make `mount`, an element of the page, such a field; it keeps the focus if it has it. text, from, to: what's in it and what's chosen. most: the letters it takes.
 * style(text): how it's drawn, { lines: [{ class, style } or null], spans: [{ from, to, class }] }, by places in the text.
 * change(): it was changed, by hand or by put(). found(text): the cards and boards that are written out in it, [{ from, to, open: more letters could still belong to it, place }]. draw(place, words): such a block's element.
 */
export function openPlain({ mount, text, from, to, most, style, change, shown, found = () => [], draw }) {
  const drawn = (doc) => {
    const how = style(masked(doc)), all = [];
    doc.forEach((n, pos, i) => { if (how.lines[i]) all.push(Decoration.node(pos, pos + n.nodeSize, how.lines[i])); });
    // No span goes over the end of a line.
    for (const s of how.spans) all.push(Decoration.inline(toDoc(doc, s.from, -1), toDoc(doc, s.to), { class: s.class }));
    return DecorationSet.create(doc, all);
  };
  let view = null;
  const styled = new Plugin({
    key: STYLE,
    state: {
      init: (_, state) => drawn(state.doc),
      // While an input method is at work (Chinese, say) the letters under it are left as they are.
      apply: (tr, set, _, state) => (tr.getMeta(STYLE) || (tr.docChanged && !view?.composing) ? drawn(state.doc) : set.map(tr.mapping, tr.doc)),
    },
    props: {
      // A block that's chosen along with the words round it shows it as a whole.
      decorations(state) {
        const { from, to, empty } = state.selection, all = [];
        if (!empty) state.doc.nodesBetween(from, to, (n, pos) => { if (n.type.name === 'place') all.push(Decoration.node(pos, pos + 1, { class: 'chosen' })); });
        return all.length ? STYLE.getState(state).add(state.doc, all) : STYLE.getState(state);
      },
    },
    // What's written out becomes a block once the caret has left it, or it came at once. Not as it's undone, or undoing would never get past it.
    appendTransaction(all, _, state) {
      if (!view || view.composing || !all.some((tr) => tr.docChanged || tr.selectionSet || tr.getMeta(STYLE)) || all.some((tr) => tr.getMeta(STYLE) === 'undo')) return null;
      const { from, to } = state.selection, whole = !view.hasFocus() || all.some((tr) => tr.getMeta(STYLE) === 'put');
      const a = toText(state.doc, from), b = toText(state.doc, to);
      const tr = blocked(state, found(masked(state.doc)).filter((x) => whole || b <= x.from || (x.open ? a > x.to : a >= x.to)));
      return tr.docChanged ? tr : null;
    },
    filterTransaction: (tr, state) => !tr.docChanged || tr.getMeta(STYLE) || textOf(tr.doc).length <= Math.max(most, textOf(state.doc).length),
  });
  /** Blocks in place of words: [{ from, to, place }]. Words over two lines stay words. */
  function blocked(state, list) {
    const { tr, doc } = state, text = textOf(doc);
    for (const { from, to, place } of [...list].sort((x, y) => y.from - x.from)) {
      const a = toDoc(doc, from, -1), b = toDoc(doc, to), words = text.slice(from, to), is = doc.nodeAt(a);
      if (!words || words.includes('\n') || (is?.type.name === 'place' && b === a + 1 && is.attrs.place.picked === place.picked && is.attrs.place.card === place.card && is.attrs.place.board === place.board)) continue;
      tr.replaceWith(a, b, schema.node('place', { text: words, place }));
    }
    return tr.setMeta(STYLE, true).setMeta(QUIET, true);
  }
  /** Take off the block beside the caret, whole. */
  const off = (side) => (state, dispatch) => {
    const { $cursor } = state.selection, n = side < 0 ? $cursor?.nodeBefore : $cursor?.nodeAfter;
    if (n?.type.name !== 'place') return false;
    dispatch?.(state.tr.delete(...(side < 0 ? [$cursor.pos - 1, $cursor.pos] : [$cursor.pos, $cursor.pos + 1])).scrollIntoView());
    return true;
  };
  // With nothing left to undo the key is still the field's: the browser would undo things of its own.
  const back = (does) => (state, dispatch) => { does(state, dispatch && ((tr) => dispatch(tr.setMeta(STYLE, 'undo')))); return true; };
  const was = back(undo), again = back(redo), before = off(-1), after = off(1);
  /** Stars round what's chosen, or off again. */
  const wrap = (mark) => (state, dispatch) => {
    const t = masked(state.doc), a = toText(state.doc, state.selection.from), b = toText(state.doc, state.selection.to), n = mark.length;
    const on = t.slice(a - n, a) === mark && t.slice(b, b + n) === mark && (n > 1 || t[a - 2] !== '*' || t.slice(a - 3, a) === '***');
    if (t.slice(a, b).includes('\n')) return true;
    if (dispatch) {
      const tr = state.tr, p = state.selection.from, q = state.selection.to;
      if (on) tr.delete(q, q + n).delete(p - n, p); else tr.insertText(mark, q).insertText(mark, p);
      const by = on ? -n : n;
      dispatch(tr.setSelection(TextSelection.create(tr.doc, p + by, q + by)).scrollIntoView());
    }
    return true;
  };
  const plugins = [
    styled, history(),
    keymap({ Backspace: before, 'Alt-Backspace': before, 'Mod-Backspace': before, Delete: after, 'Alt-Delete': after, 'Mod-Delete': after }),
    keymap({ 'Mod-z': was, 'Shift-Mod-z': again, 'Mod-y': again, 'Shift-Enter': splitBlock, 'Mod-b': wrap('**'), 'Mod-i': wrap('*'), 'Mod-u': () => true }),
    keymap(baseKeymap),
  ];
  const stateOf = (t, a, b = a) => { const doc = schema.node('doc', null, lines(t)); return EditorState.create({ doc, plugins, selection: TextSelection.create(doc, toDoc(doc, a), toDoc(doc, b)) }); };
  mount.textContent = '';
  view = new EditorView({ mount }, {
    state: stateOf(text, from, to),
    dispatchTransaction(tr) {
      const next = view.state.applyTransaction(tr);
      view.updateState(next.state);
      if (next.transactions.some((x) => x.docChanged && !x.getMeta(QUIET))) change();
    },
    // An Enter that only picks an input method's words isn't one for the field. Safari sends it as the words are in already.
    handleDOMEvents: {
      keydown: (_, e) => e.key === 'Enter' && e.keyCode === 229,
      // Several lines at once, as from dictation: the browser would lay them out its own way, and leave the caret elsewhere.
      beforeinput(v, e) {
        // A tablet's keyboard and the browser's own menu ask this way.
        const does = !v.composing && e.cancelable && { historyUndo: was, historyRedo: again, deleteContentBackward: before, deleteContentForward: after }[e.inputType];
        if (does && does(v.state, v.dispatch)) { e.preventDefault(); return true; }
        if (v.composing || !e.cancelable || !/^insert(Text|ReplacementText|FromDictation)$/.test(e.inputType) || !e.data?.includes('\n')) return false;
        e.preventDefault(); const [a, b] = chosen(); put(a, b, within(e.data, a, b)); return true;
      },
    },
    nodeViews: {
      place(node, v, at) {
        const dom = draw(node.attrs.place, node.attrs.text); dom.contentEditable = 'false';
        // A press on it puts the caret at that side of it.
        dom.addEventListener('mousedown', (e) => {
          if (e.button || e.shiftKey) return;
          e.preventDefault(); const r = dom.getBoundingClientRect(), pos = at() + (e.clientX > r.left + r.width / 2 ? 1 : 0);
          v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, pos))); mount.focus({ preventScroll: true });
        });
        return { dom, ignoreMutation: () => true };
      },
    },
    handlePaste(v, e) {
      const got = e.clipboardData?.getData('text/plain'); if (!got) return false;
      if (got.replace(/\r\n?/g, '\n') === carried?.text) { v.dispatch(v.state.tr.replaceSelection(carried.slice).scrollIntoView()); return true; }
      const [a, b] = chosen(); put(a, b, within(got, a, b)); return true;
    },
    clipboardTextParser: (t) => new Slice(Fragment.fromArray(lines(t)), 1, 1),
    clipboardTextSerializer(slice) {
      const text = textOf(slice.content); let some = false;
      slice.content.descendants((n) => { some ||= n.type.name === 'place'; });
      carried = some ? { text, slice: Slice.maxOpen(slice.content) } : null;
      return text;
    },
    // Only the field scrolls: the browser's own way would move the board it stands on.
    handleScrollToSelection(v) { shown(v.coordsAtPos(v.state.selection.head)); return true; },
  });
  mount.addEventListener('compositionend', () => setTimeout(() => { if (!view.isDestroyed && !view.composing) redraw(); }, 60));
  mount.addEventListener('blur', () => { if (!view.isDestroyed && !view.composing) redraw(); });
  function redraw() { view.dispatch(view.state.tr.setMeta(STYLE, true).setMeta('addToHistory', false)); }
  /** Words in place of what's from a to b, as one step that can be undone. The caret goes after them. */
  function put(a, b, words) {
    const { doc } = view.state, tr = view.state.tr.replace(toDoc(doc, a, -1), toDoc(doc, b), new Slice(Fragment.fromArray(lines(words)), 1, 1));
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, toDoc(tr.doc, a + words.length))).setMeta(STYLE, 'put').scrollIntoView());
  }
  /** As much of it as there's room for. */
  const within = (words, a, b) => words.replace(/\r\n?/g, '\n').slice(0, Math.max(0, most - textOf(view.state.doc).length + b - a));
  /** What's chosen, as the page has it now: the field hears of that a moment later. */
  function chosen() {
    const s = view.hasFocus() && view.root.getSelection();
    if (s && s.rangeCount && !view.composing && mount.contains(s.anchorNode) && mount.contains(s.focusNode)) {
      const x = toText(view.state.doc, view.posAtDOM(s.anchorNode, s.anchorOffset)), y = toText(view.state.doc, view.posAtDOM(s.focusNode, s.focusOffset));
      return [Math.min(x, y), Math.max(x, y)];
    }
    const { from: a, to: b } = view.state.selection; return [toText(view.state.doc, a), toText(view.state.doc, b)];
  }
  return {
    text: () => textOf(view.state.doc),
    /** Other text altogether, which isn't a step to undo. */
    set(t) { view.updateState(stateOf(t, t.length)); redraw(); },
    put, chosen, redraw,
    /** Draw these words, which the owner picked a card or board for, as blocks: [{ from, to, place }]. In a text that wasn't touched yet it's no step to undo. */
    block(list) {
      const tr = blocked(view.state, list.map((x) => ({ ...x, place: { ...x.place, picked: true } })));
      if (tr.docChanged) view.dispatch(undoDepth(view.state) ? tr : tr.setMeta('addToHistory', false));
    },
    /** The blocks that were picked, by their places in the text: [{ from, to, place }]. */
    blocks() {
      const all = [], { doc } = view.state;
      doc.descendants((n, pos) => { if (n.attrs.place?.picked) { const from = toText(doc, pos); all.push({ from, to: from + n.attrs.text.length, place: n.attrs.place }); } });
      return all;
    },
    choose: (a, b) => view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, toDoc(view.state.doc, a), toDoc(view.state.doc, b))).scrollIntoView()),
    /** Put the page's caret where the field has it, as when it took over an element that was being typed in, or gets the focus. */
    settle() { const { anchor, head } = view.state.selection, x = view.domAtPos(anchor), y = view.domAtPos(head); view.root.getSelection().setBaseAndExtent(x.node, x.offset, y.node, y.offset); },
    composing: () => view.composing,
    close: () => view.destroy(),
  };
}
