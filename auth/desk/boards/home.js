// Only in the copy of Hetu on a person's own computer (../home), before anything else on the page. Its cookie goes to every port of
// this computer, so other programs there can see it. So whatever this page asks also carries a key that only this address was
// given (localStorage, set when the menu bar app opened it). The key for a custom card's page is another one, because its code can read it.
(() => {
  const keys = () => {
    try {
      return JSON.parse(localStorage.getItem('hetu-home')) || {};
    } catch {
      return {};
    }
  };
  const plain = window.fetch.bind(window);
  window.fetch = async (what, how = {}) => {
    const url = new URL(what instanceof Request ? what.url : what, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/desk/api/')) return plain(what, how);
    const headers = new Headers(how.headers || (what instanceof Request ? what.headers : undefined));
    headers.set('x-hetu-home', keys().page || '');
    const r = await plain(what, { ...how, headers });
    if (r.status === 401) location.replace('/open/'); // it was started again since: that page says what to do
    return r;
  };
  // An event stream takes no headers, so for the one here the key goes in the address.
  const Stream = window.EventSource;
  window.EventSource = class extends Stream {
    constructor(what, how) {
      const url = new URL(what, location.href);
      if (url.origin === location.origin && url.pathname === '/desk/api/ai/watch')
        url.searchParams.set('home', keys().page || '');
      super(url, how);
    }
  };
  window.hetuFrameKey = () => keys().frame || '';
})();
