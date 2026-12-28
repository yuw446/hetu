// What a Source card (source.js, and src/cards/sources.js on the server) can read. No page in here, so the server and tests read it too.

/** By the name in a card's `from`: what it's called, and the setting that says which one. all: for everyone who's signed in, and not only an owner. host: the site that's asked, where it's always the same. */
export const SOURCES = {
  github: { name: 'GitHub', field: 'repo', host: 'api.github.com' },
  web: { name: 'Web page', field: 'url', all: true, icon: 'webpage' },
  search: { name: 'Web search', field: 'words', all: true, icon: 'search' },
};
export const REPO = /^(?!-)[\w-]{1,39}\/(?!\.{1,2}$)[\w.-]{1,100}$/;
/** What can't be seen, or changes how the text around it reads. */
export const DROP = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu;
const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/,
  INDOORS = /\.(?:local|localhost|internal|lan|home|test|invalid|onion|home\.arpa)$/;
/** The address of a public page, whole, from what someone types or pastes; '' when it can't be one. */
export function pageIn(said) {
  const t = String(said ?? '').trim();
  if (!t || t.length > 1000 || /[\s\\]/.test(t)) return '';
  let u = null;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t.replace(/^http:/i, 'https:') : `https://${t}`);
  } catch {
    return '';
  }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return '';
  if (!HOST.test(u.hostname) || INDOORS.test(u.hostname)) return '';
  u.hash = '';
  return u.href.length <= 1000 ? u.href : '';
}
/** Words to search the web for, as one line; '' when there are none, or over 200 characters. */
export function wordsIn(said) {
  if (typeof said !== 'string' || said.length > 1000) return '';
  const t = said.replace(/\s+/g, ' ').replace(DROP, '').trim();
  return t.length <= 200 ? t : '';
}
/** The site of a page, short, for a title. */
export const siteOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
/** A Source card's own fields, made safe (layout.js). */
export function sourceFields(p) {
  const from = Object.hasOwn(SOURCES, String(p.from)) ? String(p.from) : 'github';
  return {
    from,
    ...(from === 'github' && REPO.test(String(p.repo)) ? { repo: String(p.repo) } : {}),
    ...(from === 'web' && p.url && pageIn(p.url) === p.url ? { url: p.url } : {}),
    ...(from === 'search' && p.words && wordsIn(p.words) === p.words ? { words: p.words } : {}),
  };
}
/** A page from before version 80 doesn't know a card that reads the web, nor one from before 81 a card that searches it: what it sends keeps what's stored. */
export function keepPages(sent, stored) {
  if (!stored || !sent || sent.v >= 81 || !Array.isArray(sent.panes)) return sent;
  const had = new Map(
    (stored.panes || [])
      .filter((p) => isSearch(p) || (isWebPage(p) && !(sent.v >= 80)))
      .map((p) => [p.id, sourceFields(p)]),
  );
  return had.size
    ? { ...sent, panes: sent.panes.map((p) => (p?.app === 'source' && had.has(p.id) ? { ...p, ...had.get(p.id) } : p)) }
    : sent;
}
/** In a board file, whether a card is an empty place for something of whoever installs it. That's called a source there too, and says for which app; a Source card says none. */
export const isPlace = (c) => c?.kind === 'source' && c.app !== undefined;
export const isWebPage = (p) => p?.app === 'source' && p.from === 'web';
export const isSearch = (p) => p?.app === 'source' && p.from === 'search';
/** Whether it's a card that gives what strangers wrote on the web, and nothing of the person's. */
export const seeks = (p) => isWebPage(p) || isSearch(p);
/** What tools call such a card, which has a kind of its own there; '' for any other. */
export const webKind = (p) => (isWebPage(p) ? 'web_page' : isSearch(p) ? 'web_search' : '');
/** What a card is set to read, in one line: what was read of anything else isn't its own any more. */
export const sourceKey = (p) => `${p.from} ${p[SOURCES[p.from]?.field] ?? ''}`;
/** The same for people, short: "GitHub: owner/name", "Web page: example.com". */
export const sourceSays = (p, none = 'nothing yet') =>
  `${SOURCES[p.from]?.name}: ${(p.from === 'web' ? siteOf(p.url) : p.from === 'search' ? p.words : p.repo) || none}`;
/** "owner/name", from that or from an address on GitHub; '' when it's neither. */
export function repoOf(said) {
  const t = String(said ?? '')
    .trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/[?#].*$/, '')
    .split('/')
    .slice(0, 2)
    .join('/')
    .replace(/\.git$/, '');
  return REPO.test(t) ? t : '';
}

/** The Source cards in the add panel (adding.js): the app, what it does, its size, what it starts with, its key and its name. */
export const ADDED = [
  ['source', 'What’s new in a repo, as it changes', 408, 312, { from: 'github' }, 'source', 'GitHub'],
  ['source', 'What changes on a public page', 408, 336, { from: 'web' }, 'web_page', 'Web page'],
  ['source', 'What’s new on the web about something', 408, 336, { from: 'search' }, 'web_search', 'Web search'],
];
/** Whether everyone who's signed in may add the one that starts with this. */
export const forAll = (extra) => !!SOURCES[extra?.from]?.all;
