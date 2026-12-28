// The pages for invite codes (codes.js): what Fran sees on the account page, a code to hold up, where a friend types one, and what they
// read while they wait. page, esc and label are the account page's own (core.js).
import { LASTS, MOST_PEOPLE } from './codes.js';

const CSS = `<style>
.code{display:grid;justify-items:center;gap:1rem;text-align:center}.code .qr{width:min(18rem,100%);aspect-ratio:1}.code .qr svg{display:block;width:100%;border-radius:var(--radius)}.came>form{margin:.75rem 0 0}
.off .qr{opacity:.12}.letters{font:600 1.5rem/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;margin:0}.off .letters{color:var(--dim);text-decoration:line-through}
.code p{margin:0}.came{min-height:4.5rem}
.join input{width:100%;min-height:3rem;padding:0 .9rem;border-radius:var(--radius);border:1px solid var(--rule);background:var(--surface);font:600 1.25rem/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.06em;text-align:center;text-transform:uppercase}
.join input::placeholder{color:var(--dim);font-weight:400}.warn{min-height:1.5rem}
</style>`;
const people = (n) => (n === 1 ? '1 person' : `${n} people`);
/** How long is left, in words. */
export function leftOf(ms) {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'}`;
  return `${Math.round(h / 24)} days`;
}

export function makeCodePages({ page, esc, label, base, now = Date.now }) {
  const toWhat = (apps) =>
    ['Hetu', ...apps.map(label)].reduce((a, b, i, all) => `${a}${i === all.length - 1 ? ' and ' : ', '}${b}`);
  const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
  const waits = (x) =>
    `<form method="post" action="/codes/answer">${hidden('id', x.id)}${hidden('yes', '1')}<button class="small" aria-label="Let in: ${esc(x.email)}">Let in</button></form><form method="post" action="/codes/answer">${hidden('id', x.id)}${hidden('yes', '0')}<button class="small" aria-label="No: ${esc(x.email)}">No</button></form>`;
  const stands = (c) =>
    !c.on
      ? c.ended
        ? 'Cancelled.'
        : c.left < 1
          ? c.most === 1
            ? 'Used.'
            : `All ${c.most} are in.`
          : 'Ended.'
      : `${c.most === 1 ? 'For 1 person' : `${c.most - c.left} of ${c.most} are in`}, for ${leftOf(c.until - now())} more.`;

  /** On the account page. apps: the names Fran may invite to. others: the invitations to Hetu itself. */
  function card(codes, apps, others) {
    const options = (all, on) =>
      all.map(([v, text]) => `<option value="${v}"${v === on ? ' selected' : ''}>${text}</option>`).join('');
    const rows = codes
      .map(
        (c) =>
          `<li class="row"><span class="grow">Into ${esc(toWhat(c.apps))}<br><span class="meta">${esc(stands(c))}</span></span><a class="btn small" href="/codes/${c.id}" aria-label="Open the code into ${esc(toWhat(c.apps))}">Open</a></li>${c.people
            .filter((x) => x.state === 'waits')
            .map(
              (x) =>
                `<li class="row" style="padding-left:1.25rem"><span class="grow">${esc(x.email)}<br><span class="meta">came with this code and waits for you</span></span>${waits(x)}</li>`,
            )
            .join('')}`,
      )
      .join('');
    return `<section class="card" id="codes"><h2>Invite with a code</h2>${rows ? `<ul class="rows">${rows}</ul>` : '<p class="empty">Friends scan it or type it in, and sign in with their own Google account.</p>'}
<form class="invite" method="post" action="/codes"><label>For <select name="most" aria-label="For how many people">${options(
      [1, 2, 3, 5, 10, MOST_PEOPLE].map((n) => [n, people(n)]),
      1,
    )}</select></label><label>Works for <select name="lasts" aria-label="How long it works">${options(
      Object.entries(LASTS).map(([k, [, text]]) => [k, text]),
      'day',
    )}</select></label>${apps
      .map((a) => `<label><input type="checkbox" name="app_${esc(a)}" value="1"> ${esc(label(a))} too</label>`)
      .join('')}<button class="primary">Make a code</button></form>
<p class="meta">A code for 1 person, for a day at most and without an app, lets the first one who uses it straight in. With any other, you say yes to each.</p></section>${
      others.length
        ? `<section class="card"><h2>People in Hetu by code</h2><ul class="rows">${others
            .map(
              (m) =>
                `<li class="row"><span class="grow">${esc(m.email)}</span><form method="post" action="/cutoff">${hidden('email', m.email)}${hidden('app', '')}<button class="small danger" aria-label="Cut off ${esc(m.email)}">Cut off</button></form></li>`,
            )
            .join('')}</ul></section>`
        : ''
    }`;
  }

  /** A code. letters: only right after a check, to hold up to a friend. The rest is looked at again every few seconds (desk/settings/code-page.js). */
  function show(c, script, letters = '') {
    const came = c.people.filter((x) => x.state !== 'no'),
      inside = came.filter((x) => x.state === 'in');
    const code = letters
      ? `<div class="qr" id="qr" data-link="${esc(`${base}/join#${letters}`)}"></div><p class="letters">${esc(letters)}</p><p class="meta">Scan it, or type it at ${esc(base.replace(/^https?:\/\//, ''))}/join</p>`
      : c.on
        ? `<form method="post" action="/codes/show">${hidden('id', c.id)}<button class="primary">Show the code</button></form>`
        : '';
    return page(
      'Invite code',
      `${CSS}<header class="top"><span class="mark">Hetu <small>河图</small></span><a class="btn small" href="/account">Your account</a></header>
<section class="card code" id="code">${code}<p id="stands" data-on="${c.on ? 1 : 0}">Into ${esc(toWhat(c.apps))}. ${esc(stands(c))}</p></section>
<section class="card came" id="came"><h2>Who came</h2>${
        came.length
          ? `<ul class="rows">${came
              .map(
                (x) =>
                  `<li class="row"><span class="grow">${esc(x.email)}<br><span class="meta">${x.state === 'in' ? 'is in' : 'waits for you'}</span></span>${
                    x.state === 'waits'
                      ? waits(x)
                      : `<form method="post" action="/cutoff">${hidden('email', x.email)}${hidden('app', '')}<button class="small danger" aria-label="Cut off ${esc(x.email)}">Cut off</button></form>`
                  }</li>`,
              )
              .join('')}</ul>${
              inside.length > 1
                ? `<form method="post" action="/codes/cutoff">${hidden('id', c.id)}<button class="small danger">Cut off all ${inside.length}</button></form>`
                : ''
            }`
          : '<p class="empty">Nobody yet. They show here by themselves.</p>'
      }</section>
${c.on ? `<div class="end" id="end">${letters ? '<button type="button" id="copy">Copy the link</button>' : ''}<form method="post" action="/codes/end">${hidden('id', c.id)}<button class="danger">Cancel this code</button></form></div>` : ''}<script type="module" src="${esc(script)}" data-at="/codes/${c.id}" id="script"></script>`,
    );
  }

  /** Where a friend types a code, or lands with one from the QR code: desk/settings/join.js puts it in the field. */
  const join = (script, { said = '', why = '' } = {}) =>
    page(
      'Join Hetu',
      `${CSS}<h1>Join Hetu <small>河图</small></h1><p>Fran’s Hetu is by invitation. The code you were given goes here.</p>
<form class="join" method="post" action="/join"><input name="code" id="code" value="${esc(said)}" required maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" aria-label="Your code"${why ? ' aria-describedby="why" aria-invalid="true"' : ''}><p class="warn" id="why" role="alert">${esc(why)}</p><button class="primary">Go on</button></form>
<p class="meta"><a href="/login">Been here before? Sign in</a></p><script type="module" src="${esc(script)}"></script>`,
    );
  /** The code works: who invites them and to what, before Google. */
  const invited = (code, c, straight) =>
    page(
      'You’re invited',
      `<h1>Fran invites you to ${esc(toWhat(c.apps))}</h1><p>In Hetu you get a desk of your own, for boards that you make.${straight ? '' : ' Fran says yes to each person who comes, so it may take a moment.'}</p>
<form method="post" action="/join">${hidden('code', code)}${hidden('go', '1')}<button class="primary">Sign in with Google</button></form><p class="meta">Hetu gets your email address from Google, and nothing else.</p>`,
    );
  const waiting = (letters) =>
    page(
      'Almost there',
      `<h1>Almost there</h1><p>Fran can see now that you’d like to come in, and has to say yes. Then sign in again, here.</p><form method="post" action="/join">${hidden('code', letters)}${hidden('go', '1')}<button class="primary">Try again</button></form>`,
    );
  /** Someone who's here already came with a code for an app. */
  const already = () =>
    page(
      'You’re in already',
      '<h1>You’re in already</h1><p>Codes are for people who are new to Hetu, so yours wasn’t used. If it was for an app, ask Fran to add you to it.</p><p><a class="btn" href="/">Open your desk</a></p>',
    );
  return { card, show, join, invited, waiting, already, toWhat };
}
