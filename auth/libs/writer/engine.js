// The part of the writing box that comes from outside: Tiptap, set up with exactly what a note's Markdown can hold.
// ../../desk/writer.js is the rest: the bar, the menus, and Markdown in and out.
import { Editor, Extension, Node, InputRule, markInputRule, mergeAttributes } from '@tiptap/core';
import { DOMParser, Slice, Fragment } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { Bold } from '@tiptap/extension-bold';
import { Italic } from '@tiptap/extension-italic';
import { ListItem } from '@tiptap/extension-list';
import { Heading } from '@tiptap/extension-heading';
import { CodeBlock } from '@tiptap/extension-code-block';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';

export { openPlain } from './plain.js';

// The note's title is its card's name, so a # in it is drawn as an h2, here and where it's read.
const NoteHeading = Heading.extend({
  addAttributes() { return { level: { default: 1, rendered: false } }; },
  parseHTML() { return [2, 3, 4, 5, 6].map((n) => ({ tag: `h${n}`, getAttrs: (el) => ({ level: Number(el.dataset.level) || n - 1 }) })).concat({ tag: 'h1', attrs: { level: 1 } }); },
  renderHTML({ node, HTMLAttributes }) { return [`h${Math.min(6, node.attrs.level + 1)}`, HTMLAttributes, 0]; },
});
const NoteCode = CodeBlock.extend({
  addAttributes() { return { language: { default: null, rendered: false, parseHTML: (el) => el.dataset.lang || null } }; },
  renderHTML() { return ['pre', {}, ['code', {}, 0]]; },
});
// *so* and **so**, but not 2 * 3 * 4: the stars hold on to the words.
const typed = (mark, ...find) => mark.extend({ addInputRules() { return find.map((f) => markInputRule({ find: f, type: this.type })); } });
const NoteBold = typed(Bold, /(?:^|[^*])(\*\*((?!\s)[^*]+(?<!\s))\*\*)$/, /(?:^|[^\w_])(__((?!\s)[^_]+(?<!\s))__)$/);
const NoteItalic = typed(Italic, /(?:^|[^*])(\*((?!\s)[^*]+(?<!\s))\*)$/, /(?:^|[^\w_])(_((?!\s)[^_]+(?<!\s))_)$/);
// One kind of list item, with a box to tick or without, so a list can hold both, as it can in Markdown.
const Item = ListItem.extend({
  content: 'paragraph (paragraph | bulletList | orderedList)*',
  addAttributes() { return { checked: { default: null, rendered: false, parseHTML: (el) => { const box = el.querySelector(':scope > input[type=checkbox]'); return box ? box.checked : null; } } }; },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const dom = document.createElement('li'), contentDOM = document.createElement('div'), box = document.createElement('input');
      box.type = 'checkbox'; box.contentEditable = 'false'; box.setAttribute('aria-label', 'Done');
      box.addEventListener('mousedown', (e) => e.preventDefault());   // the caret stays where it is
      box.addEventListener('change', () => { const at = getPos(), now = editor.state.doc.nodeAt(at); if (editor.isEditable && now) editor.view.dispatch(editor.state.tr.setNodeMarkup(at, null, { ...now.attrs, checked: box.checked })); else box.checked = !box.checked; });
      dom.append(contentDOM);
      const draw = (n) => {
        const task = typeof n.attrs.checked === 'boolean';
        dom.classList.toggle('task', task);
        if (task) { box.checked = n.attrs.checked; if (!box.isConnected || box.parentNode !== dom) dom.prepend(box); } else box.remove();
      };
      draw(node);
      return { dom, contentDOM, update: (n) => { if (n.type !== node.type) return false; node = n; draw(n); return true; }, stopEvent: (e) => e.target === box, ignoreMutation: (m) => m.type !== 'selection' && !contentDOM.contains(m.target) };
    };
  },
  addInputRules() {
    // [ ] at the start of an item, or of a line.
    return [new InputRule({ find: /^\s*(?:\[([ xX]?)\]|【([ xX]?)】)\s$/, handler: ({ state, range, match, chain }) => {
      const checked = /x/i.test(match[1] || match[2] || ''), $at = state.doc.resolve(range.from), inItem = $at.depth > 1 && $at.node(-1).type.name === 'listItem' && $at.index(-1) === 0;
      const c = chain().deleteRange(range);
      (inItem ? c : c.toggleBulletList()).updateAttributes('listItem', { checked }).run();
    } })];
  },
  addKeyboardShortcuts() {
    const name = this.name, next = ({ editor }) => {
      const { $from } = editor.state.selection, item = $from.depth > 1 && $from.node(-1).type.name === name ? $from.node(-1) : null;
      return editor.commands.splitListItem(name, item && typeof item.attrs.checked === 'boolean' ? { checked: false } : {});
    };
    return { Enter: next, Tab: () => this.editor.commands.sinkListItem(name), 'Shift-Tab': () => this.editor.commands.liftListItem(name) };
  },
});
// [[Another note]]: one thing, passed and deleted whole.
const Wiki = Node.create({
  name: 'wiki', group: 'inline', inline: true, atom: true, selectable: true, marks: '_',
  addAttributes() { return { title: { default: '', rendered: false, parseHTML: (el) => el.textContent } }; },
  parseHTML() { return [{ tag: 'span.wiki' }]; },
  renderHTML({ node, HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { class: 'wiki' }), node.attrs.title]; },
  renderText: ({ node }) => `[[${node.attrs.title}]]`,
  addInputRules() {
    return [new InputRule({ find: /(?:\[\[|【【)([^[\]【】\n]{1,300})(?:\]\]|】】)$/, handler: ({ state, range, match }) => { const title = match[1].trim(); if (title) state.tr.replaceWith(range.from, range.to, this.type.create({ title })); } })];
  },
});
// A picture, video, sound or other file: one thing too, drawn by the desk (draw) the way it looks when it's read.
const File = Node.create({
  name: 'file', group: 'inline', inline: true, atom: true, selectable: true, draggable: true, marks: '',
  addOptions() { return { draw: null, isFile: () => false }; },
  addAttributes() { return Object.fromEntries(['name', 'href', 'shown'].map((k) => [k, { default: '', rendered: false }])); },
  parseHTML() { return [{ tag: 'span.note-file', priority: 60, getAttrs: (el) => { const { name, href, shown } = el.dataset; return name && this.options.isFile(href) ? { name, href, shown: shown === 'true' } : false; } }]; },
  renderHTML({ node: { attrs: a } }) { return ['span', { class: 'note-file', 'data-name': a.name, 'data-href': a.href, 'data-shown': String(a.shown) }, a.name]; },
  addNodeView() {
    return ({ node }) => ({ dom: this.options.draw(node.attrs), ignoreMutation: () => true,
      // Its own buttons are its own; a press anywhere else on it picks it, to move or delete.
      stopEvent: (e) => !/^(drag|drop)/.test(e.type) && !!e.target.closest?.('button, input, a, video[controls]') });
  },
});
/** Writing while a file is picked goes on under it: one wrong key shouldn't put a picture out. */
function under(view, text = '') {
  const { selection: sel, schema, tr } = view.state;
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'file') return false;
  const at = sel.$from.after(1);
  tr.insert(at, schema.nodes.paragraph.create(null, text ? schema.text(text) : null));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1 + text.length)).scrollIntoView()); return true;
}
// What's still on its way has a place in the text but isn't in it, so it's never saved half done, or undone.
const COMING = new PluginKey('coming');
const Coming = Extension.create({
  name: 'coming',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: COMING,
      state: { init: () => DecorationSet.empty, apply(tr, set) {
        set = set.map(tr.mapping, tr.doc);
        const { add, gone } = tr.getMeta(COMING) || {};
        if (gone) set = set.remove(set.find(undefined, undefined, (x) => x.dom === gone));
        return add ? set.add(tr.doc, [Decoration.widget(add.at, add.dom, { side: 1, dom: add.dom, stopEvent: () => true, ignoreSelection: true })]) : set;
      } },
      props: { decorations: (state) => COMING.getState(state) },
    })];
  },
});
const align = { align: { default: null, rendered: false, parseHTML: (el) => (el.classList.contains('center') ? 'center' : el.classList.contains('end') ? 'right' : null) } };
const cell = (tag) => ({
  content: 'paragraph', addAttributes: () => ({ colspan: { default: 1, rendered: false }, rowspan: { default: 1, rendered: false }, colwidth: { default: null, rendered: false }, ...align }),
  renderHTML: ({ node }) => [tag, node.attrs.align ? { class: node.attrs.align === 'center' ? 'center' : 'end' } : {}, 0],
});
const NoteTable = Table.extend({ addNodeView: null, renderHTML: () => ['div', { class: 'table' }, ['table', ['tbody', 0]]] });
// Backspace at the start of a heading makes it plain text.
const PlainHeading = Extension.create({
  name: 'plainHeading', priority: 99,
  addKeyboardShortcuts() { return { Backspace: ({ editor }) => { const { empty, $from } = editor.state.selection; return empty && !$from.parentOffset && $from.parent.type.name === 'heading' && editor.commands.setParagraph(); } }; },
});

/**
 * A writing box inside `parent`. blocks: the note's blocks as nodes of the page, as markdown.js draws them.
 * read(text): pasted Markdown as such nodes. plain(list): blocks as Markdown, for copying. key(event): true when it was
 * for a menu that's open. label, placeholder: words. draw({ name, href, shown }): a file's node; isFile(href): whether that's
 * where a file can be. files(list, at): files were pasted or dropped; at: the place, for hold().
 */
export function open({ parent, blocks, read, plain, key, change, select, label, placeholder, draw, isFile, files }) {
  let editor;
  const parse = (node, options) => { const box = document.createElement('div'); box.append(node); return DOMParser.fromSchema(editor.schema)[options?.slice ? 'parseSlice' : 'parse'](box, { preserveWhitespace: true }); };
  editor = new Editor({
    element: parent, injectCSS: false, content: '',
    extensions: [
      StarterKit.configure({ bold: false, italic: false, heading: false, codeBlock: false, listItem: false, underline: false, link: { openOnClick: false, autolink: true, shouldAutoLink: (t) => /^https?:\/\//i.test(t), defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer', target: '_blank' } }, dropcursor: { color: false, class: 'writer-drop' } }),
      NoteBold, NoteItalic, NoteHeading, NoteCode, Item, Wiki, File.configure({ draw, isFile }), Coming, NoteTable, TableRow, TableHeader.extend(cell('th')), TableCell.extend(cell('td')), PlainHeading,
      Placeholder.configure({ placeholder: ({ editor: e, node }) => (e.state.doc.childCount === 1 && node.type.name === 'paragraph' ? placeholder : '') }),
    ],
    editorProps: {
      attributes: { class: 'notes-view writer-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, spellcheck: 'true' },
      handleKeyDown: (view, e) => key(e) || (e.key === 'Enter' && !e.isComposing && under(view)),
      handleTextInput: (view, _, __, text) => under(view, text),
      handleClick: (_, __, e) => { const a = e.target.closest?.('a[href]'); if (a && (e.metaKey || e.ctrlKey)) { globalThis.open(a.href, '_blank', 'noopener,noreferrer'); return true; } return false; },
      // A picture that's been copied comes as a file. What also comes as words (a spreadsheet's cells) is pasted as those.
      handlePaste: (_, e) => { const list = [...(e.clipboardData?.files || [])]; if (!files || !list.length || e.clipboardData.getData('text/plain').trim()) return false; files(list); return true; },
      handleDrop: (view, e) => {
        const list = [...(e.dataTransfer?.files || [])]; if (!list.length) return false;
        e.preventDefault(); files?.(list, place(view, e.clientX, e.clientY)); return true;
      },
      clipboardTextParser: (text, $at, asPlain) => {
        if (asPlain || $at.parent.type.spec.code) return new Slice(Fragment.fromArray(text.split(/\r?\n/).map((t) => editor.schema.node('paragraph', null, t ? [editor.schema.text(t)] : []))), 1, 1);
        return parse(read(text), { slice: true });
      },
      clipboardTextSerializer: (slice) => { const list = slice.content.toJSON() || []; return list.length === 1 && slice.openStart && ['paragraph', 'heading', 'codeBlock'].includes(list[0].type) ? slice.content.textBetween(0, slice.content.size, '\n', (n) => (n.type.name === 'wiki' ? `[[${n.attrs.title}]]` : n.type.name === 'file' ? plain([{ type: 'paragraph', content: [n.toJSON()] }]) : '\n')) : plain(list); },
    },
  });
  const content = blocks.map((b) => { const doc = parse(b); if (doc.childCount !== 1) throw new Error('A block that is not one block'); return doc.firstChild; });
  if (content.length) {
    // What's there at the start isn't a step to undo.
    const tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, content).setMeta('addToHistory', false).setMeta('preventUpdate', true);
    editor.view.dispatch(tr);
  }
  const list = () => { const out = []; editor.state.doc.forEach((n) => out.push(n)); return out; };
  const opened = list().slice(0, content.length);
  editor.on('update', () => change()); editor.on('selectionUpdate', () => select()); editor.on('transaction', () => select());
  /** Between the blocks nearest a point of the page. */
  function place(view, x, y) {
    const hit = view.posAtCoords({ left: x, top: y }); if (!hit) return view.state.doc.content.size;
    const $p = view.state.doc.resolve(hit.pos); if (!$p.depth) return hit.pos;
    const box = view.nodeDOM($p.before(1))?.getBoundingClientRect?.();
    return box && y < box.top + box.height / 2 ? $p.before(1) : $p.after(1);
  }
  /** Keeps a place for something that's coming, dom, after the block the caret is in, with a line under it to go on writing. */
  function hold(dom, at) {
    const { state } = editor, tr = state.tr, $from = state.selection.$from, block = $from.depth ? $from.node(1) : null;
    if (at === undefined) at = !block ? $from.pos : block.type.name === 'paragraph' && !block.content.size ? $from.before(1) : $from.after(1);
    if (at === tr.doc.content.size) tr.insert(at, state.schema.nodes.paragraph.create()).setSelection(TextSelection.create(tr.doc, at + 1)).setMeta('addToHistory', false);
    editor.view.dispatch(tr.setMeta(COMING, { add: { at, dom } }).scrollIntoView());
  }
  /** It's here: attrs, to put in its place, or it isn't coming: null. */
  function settle(dom, attrs) {
    const { state } = editor, [found] = COMING.getState(state).find(undefined, undefined, (x) => x.dom === dom); if (!found) return false;
    const tr = state.tr.setMeta(COMING, { gone: dom });
    if (attrs) { const { paragraph, file } = state.schema.nodes; tr.insert(found.from, paragraph.create(null, file.create(attrs))); }
    editor.view.dispatch(tr); return true;
  }
  return { editor, opened, now: list, hold, settle };
}
