// A note is one Markdown text whose first line is its title. Shared by the page (src/editor.js)
// and Claude's tools (server/tools.js) so both read titles the same way.

// The plain text of one Markdown line: no heading, list or quote marks, no emphasis, link syntax or escapes.
export function plainLine(line) {
  return String(line)
    .replace(/\\([\\`*_{}\[\]()#+\-.!>~|<&])/g, (_, c) => String.fromCharCode(0xe000 + c.charCodeAt(0))) // an escaped mark is a letter: out of sight of the rules below
    .replace(/^\s{0,3}(#{1,6}\s+|>\s*|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/, '')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|\W)([*_])(\S.*?)\2(?=\W|$)/g, '$1$3')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[\ue020-\ue07e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xe000))
    .trim();
}
export const titleOfMarkdown = (md) =>
  plainLine(
    String(md)
      .split('\n')
      .find((l) => plainLine(l)) || '',
  );
// A title written as Markdown, so it reads back as the same text.
export const escapeTitle = (title) => String(title).replace(/([\\`*_\[\]<#])/g, '\\$1');

// Does the text already start with this title? Older notes were titled with the first 60 characters
// of their text, or "Untitled ...", so those count too.
export function startsWithTitle(title, body) {
  const t = String(title || '')
      .trim()
      .toLowerCase(),
    first = titleOfMarkdown(body).toLowerCase();
  if (!t || first === t) return true;
  if (/^untitled (note|thought)$/.test(t) && first) return true;
  return t.length >= 60 && first.startsWith(t);
}
