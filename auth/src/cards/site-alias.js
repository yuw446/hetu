// A second address for a website (site.js), such as neotype.home.test beside neotype.hetu.home.test. It shows the same page.
//   - A name is only there once the server has it: in nginx (deploy/nginx-alias.conf) and in SITES_ALIASES. Nothing in Hetu can add one.
//   - Its owner picks it in the window for websites, where it's part of the press that publishes: the check there covers the page, its name and this.
//   - It's on a neighbour of Hetu's address too, so it has the websites' sandbox (deploy/nginx-alias.conf).

/** Names that apps of ours have or had, and that nobody should meet a page of cards at. */
export const RESERVED =
  'www hetu graph mcp api app auth oauth admin root login signin account sso id mail email smtp ns1 ns2 staging preview pieces notes invento garden erb todo live link friends wish n8n status privacy terms hetu-staging garden-staging todo-staging erb-staging invento-staging'.split(
    ' ',
  );
const LABEL = /^(?=.{2,32}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The addresses that may show a website. text: SITES_ALIASES. host: Hetu's own address, whose neighbours they have to be. */
export function aliasesOf(text, host) {
  const parent = `.${host.split('.').slice(1).join('.')}`;
  return [
    ...new Set(
      String(text || '')
        .toLowerCase()
        .split(/[\s,]+/)
        .filter((a) => {
          const label = a.slice(0, -parent.length);
          return (
            parent.includes('.', 1) &&
            a.endsWith(parent) &&
            LABEL.test(label) &&
            !RESERVED.includes(label) &&
            !label.startsWith('preview')
          );
        }),
    ),
  ];
}

/** What the check at a press is for: the page at its name, and the second address when it has one. */
export const boundTo = (hash, also, sha) => (also ? sha(`${also}\n${hash}`) : hash);

/** The list of websites with their second address. list: those that may be one, from aliasesOf. */
export function makeAliases(db, list) {
  const columns = db.prepare('PRAGMA table_info(desk_site)').all();
  if (!columns.some((c) => c.name === 'also'))
    db.exec("ALTER TABLE desk_site ADD COLUMN also TEXT NOT NULL DEFAULT ''");
  const q = {
    page: db.prepare('SELECT email, page, hash FROM desk_site WHERE also = ?'),
    owner: db.prepare('SELECT name FROM desk_site WHERE also = ?'),
    of: db.prepare('SELECT also FROM desk_site WHERE name = ?'),
    set: db.prepare('UPDATE desk_site SET also = ? WHERE name = ?'),
  };
  const has = (a) => list.includes(a),
    shows = (a) => q.owner.get(a)?.name || '';
  /** The second address a website would have. asked: '' for none, null for the one it has. */
  const pick = (name, asked) => {
    const now = asked === null ? q.of.get(name)?.also || '' : String(asked);
    return asked === null && !has(now) ? '' : now;
  };
  /** Why a website can't have that one, or ''. */
  const wrong = (name, also) => {
    if (!also) return '';
    if (!has(also)) return `${also} isn’t open for websites on this server.`;
    const other = shows(also);
    return other && other !== name ? `${also} shows the website “${other}” now. Take it off that one first.` : '';
  };
  return {
    has,
    pick,
    wrong,
    /** All there are, each with the website it shows. */
    all: () => list.map((address) => ({ address, site: shows(address) })),
    set: (name, also) => q.set.run(also, name),
    siteAt: (a) => (has(a) ? shows(a) : ''),
    row: (a) => (has(a) ? q.page.get(a) : null),
  };
}
