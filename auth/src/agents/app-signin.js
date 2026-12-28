// Signing in to a connected app on its own page (OAuth 2.1, as MCP's authorization page describes it), and keeping that sign-in going.
//
// - Where to sign in is what the app itself says (RFC 9728), and what that place says of itself (RFC 8414). For an app Hetu knows it has to be the
//   one in app-checked.js. Every address is checked like the app's own (app-net.js).
// - The way back counts once, within STARTED, for the person and the browser session that began it, and only from the issuer it was sent to: the
//   code goes nowhere else. PKCE always, and nothing without it.
// - Asked for is what the app lists: only what reads, where it has that. For changes Fran signs in once more, and then for what writes too.
// - A renewed sign-in may end the one before it at once, so an app is renewed by one request at a time, and what came back is saved before it's used.
import crypto from 'node:crypto';
import { wayOf } from './app-google.js';
import { AppTrouble, clean } from './app-net.js';

export const BACK = '/auth/apps/callback',
  CLIENT = '/auth/apps/client.json';
const STARTED = 10 * 60_000,
  EARLY = 5 * 60_000,
  MOST = 20;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('base64url');
const FORM = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' };
const word = (v, max = 4000) =>
  typeof v === 'string' && v.length > 0 && v.length <= max && /^[\x20-\x7e]+$/.test(v) ? v : '';

const READS = /(^|[:._/-])read(_?only)?$/i,
  WRITES = /(^|[:._/-])(write|edit|update|create|insert|modify|add|read_?write)$/i;
const scopesIn = (v) =>
  (Array.isArray(v) ? v : [])
    .filter((s) => typeof s === 'string' && /^[\x21\x23-\x5b\x5d-\x7e]{1,200}$/.test(s))
    .slice(0, 50);
/** What to ask for. told: what the app wanted when it refused, listed: all it has. Only what reads, there or else in the list, and only else all of it. */
export function scopesFrom(told, listed, changes = false) {
  const [a, b] = [scopesIn(told), scopesIn(listed)],
    reads = [a, b].map((all) => all.filter((s) => READS.test(s))).find((all) => all.length),
    writes = [...new Set([...a, ...b])].filter((s) => WRITES.test(s));
  if (changes && writes.length) return [...new Set([...(reads ?? []), ...writes])];
  if (changes && reads) return [...new Set([...a, ...b])]; // nothing says which one writes, so the page before the sign-in names them all
  return reads ?? (a.length ? a : b);
}
/** What Hetu says of itself to a place that reads it at this address instead of keeping a list. base: Hetu's own address. */
export const cardOf = (base) => ({
  client_id: base + CLIENT,
  client_name: 'Hetu',
  client_uri: base,
  redirect_uris: [base + BACK],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
  application_type: 'web',
});
/** One value of a WWW-Authenticate header. */
const inHeader = (h, name) => new RegExp(`(?:^|[\\s,])${name}="([^"]*)"`, 'i').exec(String(h ?? ''))?.[1] ?? '';

/**
 * base: Hetu's own address. clients: { get(issuer), put(issuer, client) }, how Hetu is known where people sign in, sealed (app-store.js).
 * kept: { read(id), write(id, tokens), over(id) } for one app's sign-in.
 */
export function makeAppSignIn({ net, base, clients, kept, now = Date.now }) {
  const started = new Map(), // state → what was begun
    renewing = new Map(); // app id → the renewal that's under way
  const back = base + BACK,
    mine = base + CLIENT;
  /** Where an app has people sign in: { resource, issuer, meta, scopes }. issuer: the one it has to be, or ''. */
  async function find(url, issuer = '') {
    const u = net.place(url);
    const first = await net.ask(url, {
      method: 'POST',
      enough: () => true,
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'tools/list', params: {} }),
    });
    const told = first.headers['www-authenticate'],
      at = inHeader(told, 'resource_metadata'),
      path = u.pathname.replace(/\/$/, ''),
      places = [
        ...(at ? [at] : []),
        `${u.origin}/.well-known/oauth-protected-resource${path}`,
        `${u.origin}/.well-known/oauth-protected-resource`,
      ];
    let about = null;
    for (const p of [...new Set(places)]) {
      if (new URL(net.place(p)).origin !== u.origin) continue; // an app speaks for itself alone
      const r = await net.json(p);
      if (r.status === 200 && r.body?.authorization_servers) {
        about = r.body;
        break;
      }
    }
    if (!about) throw new AppTrouble('That app doesn’t say where to sign in. It may want a key instead.');
    const resource = word(about.resource, 500),
      covers = resource && net.place(resource);
    if (
      !covers ||
      covers.origin !== u.origin ||
      !(u.pathname === covers.pathname || u.pathname.startsWith(covers.pathname.replace(/\/?$/, '/')))
    )
      throw new AppTrouble('What the app says of its sign-in is about another address.');
    const all = (Array.isArray(about.authorization_servers) ? about.authorization_servers : []).filter((x) =>
        word(x, 500),
      ),
      its = issuer ? all.some((x) => x === issuer || x === `${issuer}/`) && issuer : all[0]; // Google writes its own name with a slash there
    if (!its) throw new AppTrouble('The app names another place to sign in than the one Hetu knows.');
    const meta = await metaOf(its);
    return {
      resource,
      issuer: its,
      meta,
      scopes: word(inHeader(told, 'scope'), 2000).split(' ').filter(Boolean),
      listed: about.scopes_supported,
    };
  }
  async function metaOf(issuer) {
    const u = net.place(issuer),
      path = u.pathname.replace(/\/$/, '');
    for (const p of [
      `${u.origin}/.well-known/oauth-authorization-server${path}`,
      ...(path ? [`${u.origin}/.well-known/openid-configuration${path}`] : []),
      `${u.origin}${path}/.well-known/openid-configuration`,
    ]) {
      const { status, body: m } = await net.json(p);
      if (status !== 200 || !m) continue;
      if (m.issuer !== issuer) throw new AppTrouble('The sign-in page gives another name than its own.');
      for (const k of ['authorization_endpoint', 'token_endpoint']) net.place(m[k]);
      if (!Array.isArray(m.code_challenge_methods_supported) || !m.code_challenge_methods_supported.includes('S256'))
        throw new AppTrouble('That app’s sign-in lacks a safeguard Hetu needs (PKCE).');
      return m;
    }
    throw new AppTrouble('The app’s sign-in page can’t be found.');
  }
  /** How Hetu is known there: { id, secret, how }. known: the app is in the table, and asks for what stands there. */
  async function clientAt(issuer, meta, known) {
    // Only for an app in the table: any other could name this place as its own, and would get what Hetu may ask for there.
    if (wayOf(issuer).byHand && !known)
      throw new AppTrouble('That app only takes programs it was told about before, so Hetu can’t sign in there.');
    if (meta.client_id_metadata_document_supported === true && mine.startsWith('https://'))
      return { id: mine, secret: '', how: 'none' };
    const had = clients.get(issuer);
    if (had && had.back === back && !(had.until && had.until < now())) return had;
    if (wayOf(issuer).byHand)
      throw new AppTrouble(`${wayOf(issuer).byHand.at} has to know Hetu first. Paste the ID and secret from there.`);
    if (!meta.registration_endpoint)
      throw new AppTrouble('That app only takes programs it was told about before, so Hetu can’t sign in there.');
    const { status, body } = await net.json(String(meta.registration_endpoint), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(Object.entries(cardOf(base)).filter(([k]) => k !== 'client_id'))),
    });
    const id = word(body?.client_id, 1000);
    if (status < 200 || status > 299 || !id) throw new AppTrouble('That app didn’t let Hetu introduce itself.');
    const secret = word(body.client_secret),
      client = {
        id,
        secret,
        how: secret ? (body.token_endpoint_auth_method === 'client_secret_post' ? 'post' : 'basic') : 'none',
        back,
        until: Number(body.client_secret_expires_at) * 1000 || 0,
      };
    clients.put(issuer, client);
    return client;
  }

  /** Keeps how Hetu is known where that was set up by hand, as Fran pasted it: { id, secret }. Answers what's wrong with it, or ''. put: whether to keep it now. */
  function byHand(issuer, { id, secret } = {}, put = false) {
    const { byHand: its } = wayOf(issuer);
    if (!its) return 'That app needs no ID.';
    if (!its.id.test(String(id))) return `That isn’t a client ID from ${its.at}. Copy it again.`;
    if (!its.secret.test(String(secret))) return `That isn’t a client secret from ${its.at}. Copy it again.`;
    if (put) clients.put(issuer, { id, secret, how: 'post', back, until: 0 });
    return '';
  }
  /** For the window, where Hetu has to be made known by hand: { page, at, back, set }, or null. */
  const handOf = (issuer) => {
    const { byHand: its } = wayOf(issuer);
    return its ? { page: its.page, at: its.at, back, set: clients.get(issuer)?.back === back } : null;
  };

  /** Starts a sign-in. asks: exactly these scopes (app-checked.js), or null for what the app lists. app: what's being connected, which comes back from finish(). Answers { go, place, more }: the page, its host, and what's asked for if that isn't only reading. */
  async function begin(app, { email, session, issuer = '', changes = false, asks = null }) {
    const w = await find(app.url, issuer),
      client = await clientAt(w.issuer, w.meta, !!asks),
      state = crypto.randomBytes(24).toString('base64url'),
      proof = crypto.randomBytes(48).toString('base64url'),
      go = new URL(w.meta.authorization_endpoint),
      way = wayOf(w.issuer),
      scopes = asks ? [...asks] : scopesFrom(w.scopes, w.listed, changes),
      more = scopes.every((s) => READS.test(s)) ? [] : [...scopes];
    if (
      !asks &&
      Array.isArray(w.meta.scopes_supported) &&
      w.meta.scopes_supported.includes('offline_access') &&
      !scopes.includes('offline_access')
    )
      scopes.push('offline_access');
    for (const [k, v] of Object.entries({
      response_type: 'code',
      client_id: client.id,
      redirect_uri: back,
      state,
      code_challenge: sha(proof),
      code_challenge_method: 'S256',
      ...(way.noResource ? {} : { resource: w.resource }),
      ...way.adds,
      ...(scopes.length ? { scope: scopes.join(' ') } : {}),
    }))
      go.searchParams.set(k, v);
    for (const [k, s] of started) if (s.until < now()) started.delete(k);
    while (started.size >= MOST) started.delete(started.keys().next().value);
    const reads = scopes.some((s) => READS.test(s)) && !more.length;
    started.set(state, { app, email, session: sha(session), proof, w, client, reads, asks, until: now() + STARTED });
    return { go: go.toString(), place: go.hostname, more };
  }
  /** Whether this browser has a sign-in under way with this state. */
  const began = (email, session, params) => {
    const s = started.get(params.get('state') || '');
    return !!s && s.email === email && s.session === sha(session) && s.until >= now();
  };
  /** Back from there: { app, tokens }, or it throws. */
  async function finish(email, session, params) {
    const state = params.get('state') || '',
      s = began(email, session, params) ? started.get(state) : null;
    if (!s) throw new AppTrouble('That took too long, or was started somewhere else. Start again from Settings.');
    started.delete(state);
    const iss = params.get('iss');
    if (iss === null ? s.w.meta.authorization_response_iss_parameter_supported === true : iss !== s.w.issuer)
      throw new AppTrouble(
        'The answer came from another place than the one you signed in at, so nothing was connected.',
      );
    if (params.get('error') || !params.get('code'))
      throw new AppTrouble('It wasn’t connected, since it was cancelled there.');
    const how = {
      token: s.w.meta.token_endpoint,
      revoke: word(s.w.meta.revocation_endpoint, 500),
      resource: s.w.resource,
      issuer: s.w.issuer,
      client: s.client,
    };
    const t = await trade(how, {
      grant_type: 'authorization_code',
      code: params.get('code'),
      redirect_uri: back,
      code_verifier: s.proof,
    });
    if (t.error === 'invalid_client' && wayOf(s.w.issuer).byHand)
      throw new AppTrouble(`${wayOf(s.w.issuer).byHand.at} didn’t take that ID and secret. Paste them again.`);
    if (!t.access) throw new AppTrouble('The app didn’t confirm the sign-in. Start again from Settings.');
    if (s.asks) {
      // Not less, since a person can untick what's asked for, and not more either.
      const given = new Set(t.scope.split(' ').filter(Boolean));
      if (given.size !== s.asks.length || !s.asks.every((x) => given.has(x))) {
        await revoke({ ...how, ...t });
        throw new AppTrouble(
          'It wasn’t connected, since the sign-in doesn’t allow exactly what Hetu asked for. Start again, and leave every box there ticked.',
        );
      }
    }
    return { app: s.app, tokens: { ...how, ...t, reads: s.reads } };
  }
  const proven = (client, fields) => ({
    headers: {
      ...FORM,
      ...(client.how === 'basic'
        ? {
            authorization: `Basic ${Buffer.from(`${encodeURIComponent(client.id)}:${encodeURIComponent(client.secret)}`).toString('base64')}`,
          }
        : {}),
    },
    body: new URLSearchParams({
      ...fields,
      ...(client.how === 'basic' ? {} : { client_id: client.id }),
      ...(client.how === 'post' ? { client_secret: client.secret } : {}),
    }).toString(),
  });
  async function trade(how, fields) {
    const { status, body } = await net.json(how.token, {
      method: 'POST',
      ...proven(how.client, { ...fields, ...(wayOf(how.issuer).noResource ? {} : { resource: how.resource }) }),
    });
    const access = word(body?.access_token, 16_000);
    if (status !== 200 || !access || !/^bearer$/i.test(String(body.token_type ?? 'bearer')))
      return { error: word(body?.error, 100) || String(status) };
    const lasts = Number(body.expires_in);
    return {
      access,
      refresh: word(body.refresh_token, 16_000),
      scope: word(body.scope),
      where: clean(body.workspace_name, 60),
      until: lasts > 0 ? now() + Math.min(lasts, 366 * 86_400) * 1000 : 0,
    };
  }

  /** What to call an app with now. fresh: the one it had wasn't taken. */
  async function token(id, { fresh = false } = {}) {
    if (renewing.has(id)) return renewing.get(id);
    const t = kept.read(id);
    if (!t) throw new AppTrouble('Hetu can’t open that sign-in any more. Connect the app again.', { signIn: true });
    if (!fresh && (!t.until || t.until - EARLY > now())) return t.access;
    if (!t.refresh) {
      if (!fresh && t.until > now()) return t.access;
      kept.over(id);
      throw new AppTrouble('The sign-in ran out. Connect the app again.', { signIn: true });
    }
    const go = (async () => {
      const next = await trade(t, { grant_type: 'refresh_token', refresh_token: t.refresh });
      if (next.error) {
        if (['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(next.error)) {
          kept.over(id);
          throw new AppTrouble('The app ended the sign-in. Connect it again.', { signIn: true });
        }
        throw new AppTrouble('The app’s sign-in can’t be renewed just now. Try again in a moment.');
      }
      const later = { ...t, ...next, refresh: next.refresh || t.refresh };
      if (!kept.write(id, later)) {
        await revoke(later); // disconnected meanwhile, so this one mustn't live on
        throw new AppTrouble('That app was disconnected.');
      }
      return next.access;
    })().finally(() => renewing.delete(id));
    renewing.set(id, go);
    return go;
  }
  /** Asks the app to end a sign-in. Answers whether it said so. */
  async function revoke(t) {
    if (!t?.revoke) return false;
    let ended = true;
    const all = [
      ['refresh_token', t.refresh],
      ['access_token', t.access],
    ].filter(([, one]) => one);
    for (const [hint, one] of wayOf(t.issuer).endsAll ? all.slice(0, 1) : all) {
      const r = await net
        .ask(t.revoke, { method: 'POST', ms: 10_000, ...proven(t.client, { token: one, token_type_hint: hint }) })
        .catch(() => null);
      if (r?.status !== 200) ended = false;
    }
    return ended;
  }
  /** Whether ending an older sign-in would end the newer one with it. */
  const endsAll = (t) => wayOf(t.issuer).endsAll === true;
  return { begin, began, finish, token, revoke, byHand, handOf, endsAll };
}
