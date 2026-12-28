// A page in a Browser card's frame that leads to another site. The policy of the page around it (src/cards/pages.js) stops that, and the frame turns white, so
// the card says where it leads (page.js). The browser tells only which site it was, never the address, and only that site is taken from it.

/** leads(host): the page in this frame tried to go there; '' when it isn't a web address. Answers a function that stops listening. */
export function watchLeads(frame, leads) {
  let doc = null,
    timer = 0;
  const heard = (e) => {
    if (!e.isTrusted || e.target !== doc || (e.effectiveDirective || e.violatedDirective) !== 'frame-src') return;
    let host = '';
    try {
      const u = new URL(e.blockedURI);
      if (/^https?:$/.test(u.protocol)) host = u.hostname;
    } catch {}
    stop();
    leads(host);
  };
  function stop() {
    clearInterval(timer);
    timer = 0;
    doc?.removeEventListener('securitypolicyviolation', heard);
    doc = null;
  }
  // The page around it is Hetu's own, so it can be listened to: from as soon as it's there, since a site may lead on before anything has loaded.
  const look = () => {
    let now = null;
    try {
      now = frame.contentDocument;
    } catch {}
    if (!now || now === doc || !now.URL.includes('/desk/page')) return;
    doc = now;
    doc.addEventListener('securitypolicyviolation', heard);
    clearInterval(timer);
  };
  timer = setInterval(look, 10);
  frame.addEventListener('load', look);
  look();
  return stop;
}
