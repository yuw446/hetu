/* Notes on a friend's page, before write.js in the same script: how their words are drawn. */
// eslint-disable-next-line no-unused-vars -- write.js uses it
const reading = (() => {
  const el = (tag, more = {}, ...inside) => {
    const n = Object.assign(document.createElement(tag), more);
    n.append(...inside.filter((x) => x !== null));
    return n;
  };
  const INLINE =
    /(`[^`]+`)|\*\*(?=\S)(.+?)\*\*|(?<![\w*])[*_](?=\S)([^*_]+?)[*_](?![\w*])|~~(.+?)~~|\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()[\]"']+)/g;
  const link = (words, href) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, words || href);
  function inline(text) {
    const out = [];
    let at = 0;
    for (const m of text.matchAll(INLINE)) {
      out.push(text.slice(at, m.index));
      const [whole, code, bold, slanted, struck, words, href, bare] = m;
      out.push(
        code
          ? el('code', {}, code.slice(1, -1))
          : bold
            ? el('strong', {}, ...inline(bold))
            : slanted
              ? el('em', {}, ...inline(slanted))
              : struck
                ? el('s', {}, ...inline(struck))
                : link(words, href || bare),
      );
      at = m.index + whole.length;
    }
    return [...out, text.slice(at)].filter((x) => x !== '');
  }
  /** Markdown as a page shows it: the few things a note is mostly made of. All of it is text to the browser, never HTML. */
  function drawn(lines) {
    const out = [];
    let text = null,
      list = null,
      code = null;
    const ends = () => {
      text = null;
      list = null;
    };
    for (const line of lines) {
      if (/^\s*(```|~~~)/.test(line)) {
        if (code) code = null;
        else {
          ends();
          out.push((code = el('pre')));
        }
        continue;
      }
      if (code) {
        code.append(`${line}\n`);
        continue;
      }
      const [, head] = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line) || [],
        [, deep, mark, item] = /^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/.exec(line) || [],
        [, quote] = /^\s{0,3}>\s?(.*)$/.exec(line) || [];
      if (!line.trim()) ends();
      else if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
        ends();
        out.push(el('hr'));
      } else if (head !== undefined) {
        ends();
        out.push(el('h3', {}, ...inline(head)));
      } else if (item !== undefined) {
        const [, box, rest] = /^\[([ xX])\]\s+(.*)$/.exec(item) || [];
        text = null;
        if (!list) out.push((list = el('ul')));
        const li = el(
          'li',
          {},
          el('span', { className: 'mark' }, box ? (box === ' ' ? '☐' : '☑') : /\d/.test(mark) ? mark : '•'),
          el('span', {}, ...inline(rest ?? item)),
        );
        li.style.marginLeft = `${Math.min(6, Math.floor(deep.length / 2)) * 1.25}rem`;
        list.append(li);
      } else {
        list = null;
        const kind = quote === undefined ? 'P' : 'BLOCKQUOTE';
        if (text?.nodeName !== kind) out.push((text = el(kind)));
        else text.append(el('br'));
        text.append(...inline(quote ?? line));
      }
    }
    return out;
  }
  return { el, drawn };
})();
