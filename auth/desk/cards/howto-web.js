// How to use the Source cards (source-rules.js) that read a public page and that search the web. A part of howto.js.
import { webKind } from './source-rules.js';
/** The kind of a Source card that a tool's name for it means: 'web_page', 'web_search', or '' for any other. */
export const madeWeb = (name) =>
  /^web[\s_-]?(page|search)$/i
    .exec(String(name ?? '').trim())?.[1]
    .toLowerCase()
    .replace(/^/, 'web_') ?? '';
/** What such a card reads (its `from`), by that kind. */
export const FROM = { web_page: 'web', web_search: 'search' };
export const WEB_PAGE = `Follows a public web page. Paste its address and press **Check now**, then plug a **Timer** into **Check** and turn that on. It looks with the page closed too.
- When nothing changed, nothing after it runs.
- **News** is what came and what went, in words, for a note, a **Semantic** card or **Records**. **Data** is all the text on the page.
- It reads text only: nothing behind a sign-in, and nothing that a page’s own scripts put there. Some sites refuse programs (403) or ask them to stay away, and checking again won’t change that. Try the site’s feed (RSS), or another page.
- By a timer it reads a page every 30 minutes at most. 10 pages and 200 looks a day are the most for one person.
- An address that an AI put there is read only once you press **Allow**.`;
export const WEB_SEARCH = `Searches the web for the same words again and again. Type them and press **Check now**, then plug a **Timer** into **Check** and turn that on. It looks with the page closed too.
- **News** is the pages it hadn’t found before, each with its link, for a note, a **Semantic** card or **Records**. **Data** is all it found now.
- When it finds nothing new, nothing after it runs.
- Brave, a search company, gets the words you type, and nothing else from Hetu. Words that an AI put there are sent only once you press **Allow**.
- It searches with a Brave Search key, which goes in **Settings**, **API keys**. A search costs about half a cent.
- By a timer it searches every 30 minutes at most.`;
export const WEB_KINDS = { web_page: WEB_PAGE, web_search: WEB_SEARCH };
/** The words for a pane that is one of them, or undefined. */
export const webHowto = (p) => WEB_KINDS[webKind(p)];
