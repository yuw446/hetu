// The Markdown of Hetu's docs to HTML: headings, lists, tables, code, quotes, pictures, and [[a page's title]] as a link. Everything else is shown as text.
export const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
/** The words alone, without the marks. */
export const plain = (md) =>
  md
    .replace(/^```.*$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\|[\s|:-]+\|$/gm, '')
    .replace(/[*`|]|^#+ |^> ?/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The marks inside a line. Code is taken out first, so nothing in it counts as a mark. */
function inline(text, links) {
  const kept = [],
    keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  let s = text
    .replace(/(`+)(.+?)\1/g, (_, t, code) => keep(`<code>${esc(code.replace(/^ (.*) $/, '$1'))}</code>`))
    .replace(/\\([\\`*_[\]{}|<>#.-])/g, (_, c) => keep(esc(c)));
  s = esc(s)
    .replace(
      /\[\[([^\]]+)\]\]/g,
      (_, title) => `<a href="${esc(links.page(title.replaceAll('&amp;', '&')))}">${title}</a>`,
    )
    .replace(
      /\[([^\]]+)\]\(([^)\s]+)\)/g,
      (_, words, to) => `<a href="${esc(links.href(to.replaceAll('&amp;', '&')))}">${words}</a>`,
    )
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^\p{L}\p{N}*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\p{L}\p{N}*])/gu, '$1<em>$2</em>');
  // Kept pieces can be inside kept pieces' neighbours, never inside each other.
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => kept[n]);
}
const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replaceAll('\\|', '|'));
const ITEM = /^(\s*)([-*]|\d+\.)\s+(.*)$/,
  BLOCK = /^(\s*([-*]|\d+\.)\s|#{1,6}\s|\s*```|\||>|!\[)/;

/** { html, heads: [{ level, text, id }], parts: [{ head, id, text }] } */
export function toHtml(md, links) {
  const heads = [],
    parts = [{ head: '', id: '', text: '' }],
    used = new Map();
  const blocks = (lines) => {
    let out = '',
      i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        i++;
        continue;
      }
      const fence = /^\s*(`{3,})\s*(\w*)/.exec(line);
      if (fence) {
        const pad = /^\s*/.exec(line)[0].length,
          code = [];
        for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++)
          code.push(lines[i].slice(Math.min(pad, /^\s*/.exec(lines[i])[0].length)));
        i++;
        out += `<pre tabindex="0"${fence[2] ? ` data-lang="${fence[2]}"` : ''}><code>${esc(code.join('\n'))}</code></pre>`;
        continue;
      }
      const h = /^(#{1,6})\s+(.*?)(?:\s+\{(#[0-9a-f]{6})\})?$/i.exec(line);
      if (h) {
        const level = Math.max(2, h[1].length),
          text = plain(h[2]);
        let id = slug(text) || 'part';
        const n = used.get(id) || 0;
        used.set(id, n + 1);
        if (n) id += `-${n}`;
        id = links.heading(id);
        heads.push({ level, text, id });
        parts.push({ head: text, id, text: '' });
        out += `<h${level} id="${esc(id)}"${h[3] ? ` class="card" style="--c:${h[3]}"` : ''}>${inline(h[2], links)}<a class="here" href="#${esc(id)}" aria-label="Link to ${esc(text)}">#</a></h${level}>`;
        i++;
        continue;
      }
      if (line.startsWith('|') && /^\|?[\s|:-]+\|?$/.test(lines[i + 1] || '')) {
        const head = cells(line),
          rows = [];
        for (i += 2; i < lines.length && lines[i].startsWith('|'); i++) rows.push(cells(lines[i]));
        out += `<div class="table" tabindex="0"><table><thead><tr>${head.map((c) => `<th>${inline(c, links)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, n) => `<td>${inline(r[n] || '', links)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
        continue;
      }
      if (line.startsWith('>')) {
        const said = [];
        for (; i < lines.length && lines[i].startsWith('>'); i++) said.push(lines[i].replace(/^> ?/, ''));
        out += `<blockquote>${blocks(said)}</blockquote>`;
        continue;
      }
      const pic = /^!\[([^\]]*)\]\(\.\.\/images\/([\w-]+)-light\.webp\)$/.exec(line.trim());
      if (pic) {
        const at = links.image(pic[2]);
        out += `<p class="pic ${pic[2]}"><img class="in-light" src="${at('light')}" alt="${esc(pic[1])}" loading="lazy"><img class="in-dark" src="${at('dark')}" alt="${esc(pic[1])}" loading="lazy"></p>`;
        i++;
        continue;
      }
      const item = ITEM.exec(line);
      if (item) {
        const pad = item[1].length,
          tag = /\d/.test(item[2]) ? 'ol' : 'ul',
          start = tag === 'ol' ? Number.parseInt(item[2], 10) : 1,
          all = [];
        while (i < lines.length) {
          const m = ITEM.exec(lines[i]);
          if (!m || m[1].length !== pad || /\d/.test(m[2]) !== (tag === 'ol')) break;
          const own = [m[3]];
          const wide = m[1].length + m[2].length + 1;
          for (i++; i < lines.length; i++) {
            const l = lines[i],
              deep = /^\s*/.exec(l)[0].length;
            if (!l.trim()) {
              const next = lines.slice(i).find((x) => x.trim());
              if (!next || /^\s*/.exec(next)[0].length <= pad) break;
              own.push('');
            } else if (deep > pad) own.push(l.slice(Math.min(deep, wide)));
            else if (!BLOCK.test(l)) own.push(l);
            else break;
          }
          all.push(own);
          let j = i;
          while (j < lines.length && !lines[j].trim()) j++;
          const again = ITEM.exec(lines[j] || '');
          if (again && again[1].length === pad && /\d/.test(again[2]) === (tag === 'ol')) i = j;
        }
        out += `<${tag}${start > 1 ? ` start="${start}"` : ''}>${all.map((own) => `<li>${blocks(own).replace(/^<p>([\s\S]*?)<\/p>/, '$1')}</li>`).join('')}</${tag}>`;
        continue;
      }
      if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
        out += '<hr>';
        i++;
        continue;
      }
      const words = [line.trim()];
      for (i++; i < lines.length && lines[i].trim() && !BLOCK.test(lines[i]); i++) words.push(lines[i].trim());
      out += `<p>${inline(words.join(' '), links)}</p>`;
    }
    return out;
  };
  const lines = md.split('\n');
  const html = blocks(lines);
  // The words under each heading, for the search.
  let at = 0,
    code = false;
  for (const l of lines) {
    if (/^\s*```/.test(l)) code = !code;
    if (!code && /^#{1,6}\s/.test(l)) at++;
    else parts[at].text += `${l}\n`;
  }
  return { html, heads, parts: parts.filter((p) => p.head || p.text.trim()) };
}
