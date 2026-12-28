// The services Hetu knows how to send a key to: from its server (src/people/keys.js), and from the browser on the open board (local-ai.js).

/** Where the open board keeps a visitor's keys in the browser (local-ai.js). Settings looks there too, once they've signed in. */
export const KEYS = 'hetu-open:keys';

/** Services whose host and way of sending a key are known. check: a free call that tells whether the key is good. */
export const SERVICES = {
  anthropic: {
    name: 'Anthropic (Claude)',
    host: 'api.anthropic.com',
    how: 'header',
    field: 'x-api-key',
    check: { path: '/v1/models?limit=1', headers: { 'anthropic-version': '2023-06-01' } },
  },
  openai: { name: 'OpenAI', host: 'api.openai.com', how: 'bearer', field: '', check: { path: '/v1/models' } },
  // For the Repo card (repo.js). Only the kind of token that can be kept to reading, and to chosen repositories.
  github: {
    name: 'GitHub',
    host: 'api.github.com',
    how: 'bearer',
    field: '',
    check: { path: '/rate_limit' },
    looks: /^github_pat_\w{20,}$/,
    wants: 'Use a fine-grained token, which starts with github_pat_. The older kind can also change your repos.',
  },
  gemini: {
    name: 'Google Gemini',
    host: 'generativelanguage.googleapis.com',
    how: 'header',
    field: 'x-goog-api-key',
    check: { path: '/v1beta/models?pageSize=1' },
  },
  openrouter: {
    name: 'OpenRouter',
    host: 'openrouter.ai',
    base: '/api/v1',
    how: 'bearer',
    field: '',
    check: { path: '/api/v1/key' },
  },
  // For searching the web (src/cards/web-search.js). It has no free call, so telling whether a key is good takes one search.
  brave: {
    name: 'Brave Search',
    host: 'api.search.brave.com',
    how: 'header',
    field: 'x-subscription-token',
    check: { path: '/res/v1/web/search?q=hetu&count=1' },
  },
};
/** The services whose key anyone who signs in may save: AIs at an address known here, for their Semantic cards. The rest are for an owner.
 *  The open board's page may reach these addresses and no others (src/system/open.js). */
export const FOR_ALL = ['anthropic', 'openai', 'gemini', 'openrouter'];
/** And the one for searching the web, which only this server asks: anyone who signs in may save its key, though they search only once an owner says so. */
export const SEARCH = 'brave';
