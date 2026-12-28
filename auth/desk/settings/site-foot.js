// The foot of the window for websites (site.js): the address with a link to its page, what's known of it behind an icon, and in the open only what's in the way.
import { icon } from '../shared/icons.js';

const when = (ms) =>
  new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** field, after: the name and what comes behind it. also: the row of the second address. key: what this window's website is kept under, and thing what it is, in words. */
export function siteFoot({ el, iconButton }, { field, after, also, key, thing }) {
  const said = el('p', { class: 'said', role: 'status', hidden: true }),
    tip = el('span', { class: 'card-tip', id: 'site-about', role: 'tooltip' }),
    about = el(
      'span',
      { class: 'card-info', hidden: true },
      iconButton('info', 'About this address', () => {}, {
        'aria-expanded': 'false',
        'aria-describedby': 'site-about',
      }),
      tip,
    ),
    page = el('a', { class: 'icon', target: '_blank', rel: 'noopener noreferrer', hidden: true }, icon('open')),
    at = el('div', { class: 'site-name' }, field, after, page, about);
  /** In the open, or nothing. bad: it went wrong, or keeps this from going out. */
  const say = (text, bad = false) => {
    said.textContent = text;
    said.hidden = !text;
    said.classList.toggle('bad', bad);
  };
  const usual = (live, same) => {
    if (!live) return 'Nothing is online at this address.';
    const since = `Online since ${when(live.at)}`;
    if (live.card !== key) return `${since}, with “${live.title}”.`;
    return same ? `${since}, the same as shown here.` : `${since}. It changes when you press Update.`;
  };
  return {
    at,
    say,
    to: el('div', { class: 'site-to' }, el('div', { class: 'site-places' }, at, also), said),
    /** now: the last look at the address, or null after one that failed. host: what comes after a website's name. typed: something stands in a field. */
    show(now, host, typed) {
      const live = now?.live,
        held = now?.hold || now?.wrong;
      page.hidden = !live;
      if (live) {
        page.href = `https://${live.name}.${host}/`;
        page.title = `Open ${live.name}.${host}`;
        page.setAttribute('aria-label', page.title);
      }
      about.hidden = !now || (!!held && !live);
      tip.textContent = usual(live, !!live && live.hash === now.hash);
      if (held) say(held, typed);
      else if (live && live.card !== key) say(`Update puts this ${thing} in place of “${live.title}”.`);
      else say('');
    },
  };
}
