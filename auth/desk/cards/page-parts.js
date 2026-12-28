// What a Page card says goes under the picture of a website, read in one way by the Website card (website.js) and by what looks for where each part comes
// from (src/boards/page-source.js). src/site/foot.js checks it before it goes out.

/** { label, links: [{ text, url }] } from the texts plugged into Page, or null when they say none. */
export function pageParts(parts) {
  try {
    const v = JSON.parse(parts.find((x) => x.text?.trim())?.text ?? '');
    if (v?.kind !== 'page') return null;
    const label = String(v.label ?? ''),
      links = (Array.isArray(v.links) ? v.links : [])
        .filter((l) => l?.text && l.url)
        .map((l) => ({ text: String(l.text), url: String(l.url) }));
    return label || links.length ? { label, links: links.slice(0, 6) } : null;
  } catch {
    return null;
  }
}
