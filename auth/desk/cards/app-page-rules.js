// A card that shows a page of a connected app: what of it the server needs to know too. No page in here.

/** What it gives out: the page's name as a heading, and its text. '' before a page is chosen or read. */
export const textOut = (page) => (page?.at ? `# ${page.title}\n\n${page.text}`.trim() : '');
