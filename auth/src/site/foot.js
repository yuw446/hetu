// What stands under the picture of a website: a label and links, from a Page card.
import { No, escaped } from './text.js';

const LINKS = 6;
/** What lies under the picture: a label, links, and whether the page's own buttons show. It comes from the text plugged into the inlet `page` of the last
 *  card, as a Page card gives it: { kind: 'page', label, links: [{ text, url }], buttons }. Only words and https addresses get through, and a link
 *  without an address is left out. */
export function footParts(parts) {
  const given = (parts || []).filter((x) => x.text?.trim());
  if (!given.length) return null;
  let v;
  try {
    v = JSON.parse(given[0].text);
  } catch {}
  if (given.length > 1) throw new No('Only one Page card can be plugged into “Page”.');
  if (v?.kind !== 'page') throw new No('What’s plugged into “Page” isn’t from a Page card.');
  const words = (s, most) =>
    [...String(s ?? '').replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, ' ')].slice(0, most).join('').trim();
  const links = (Array.isArray(v.links) ? v.links : []).slice(0, LINKS).flatMap((l) => {
    const text = words(l?.text, 40),
      url = String(l?.url ?? '').trim();
    if (!text || !url) return [];
    let to;
    try {
      to = new URL(url);
    } catch {}
    if (to?.protocol !== 'https:' || to.username || to.password || to.href.length > 500)
      throw new No(`The address of “${text}” has to be a whole one that starts with https://.`);
    return [{ text, url: to.href }];
  });
  return { label: words(v.label, 80), links, buttons: v.buttons === true };
}
/** That, as the page has it. */
export function footOf(parts) {
  const foot = footParts(parts);
  if (!foot) return '';
  const { label, buttons } = foot,
    links = foot.links.map((l) => `<a href="${escaped(l.url)}">${escaped(l.text)}</a>`);
  return `<footer${buttons ? '' : ' class="alone"'}>${label ? `<span>${escaped(label)}</span>` : ''}${links.length ? `<div>${links.join('')}</div>` : ''}</footer>\n`;
}
