// What the desk and the page that draws a card for it say to each other: how they describe themselves, and how messages are cut to pieces. The same file is in
// auth/client-go/draw/ and auth/desk/custom/drawn-wire.js; auth/test/cards/drawn.test.js checks that.
//
// Neither side hands on a raw description of itself. Only these named fields go through Hetu, everyone on the way checks them (fieldsAre, and drawn.go and drawn.js
// again), and each side writes the text its browser needs by itself.

const PRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/,
  WORD = /^[A-Za-z0-9+/_-]{4,64}$/,
  PROFILE = /^[0-9a-f]{6}$/,
  LOCAL = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.local$/,
  PART = 48_000, // characters
  MOST = 8_000_000,
  EXTS = {
    mid: 'urn:ietf:params:rtp-hdrext:sdes:mid',
    cc: 'http://www.ietf.org/id/draft-holmer-rmcat-transport-wide-cc-extensions-01',
    time: 'http://www.webrtc.org/experiments/rtp-hdrext/abs-send-time',
  };

/** Whether an address is on a home network: a plain number in a private range, or the name a browser hides its number behind. */
export function near(at) {
  if (LOCAL.test(at)) return true;
  const n = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(at) ? at.split('.').map(Number) : [];
  if (n.length !== 4 || n.some((x, i) => x > 255 || String(x) !== at.split('.')[i])) return false;
  return n[0] === 10 || (n[0] === 172 && n[1] >= 16 && n[1] < 32) || (n[0] === 192 && n[1] === 168);
}
const whole = (n, from, to) => Number.isInteger(n) && n >= from && n <= to;
/** The fields, and nothing but them, or null. asks: of the side that asks for the picture, which also says how it wants it numbered. */
export function fieldsAre(f, asks) {
  if (!f || typeof f !== 'object' || !PRINT.test(f.print) || !WORD.test(f.name) || !WORD.test(f.word)) return null;
  if (!Array.isArray(f.at) || !f.at.length || f.at.length > 4) return null;
  if (!f.at.every((x) => near(x?.[0]) && whole(x[1], 1024, 65535))) return null;
  const v = f.video;
  if (asks && !(v && whole(v.h264, 35, 127) && PROFILE.test(v.profile) && (v.again === 0 || whole(v.again, 35, 127))))
    return null;
  if (asks && !Object.keys(EXTS).every((k) => whole(v[k], 0, 14))) return null;
  return {
    print: f.print,
    name: f.name,
    word: f.word,
    at: f.at.map((x) => [x[0], x[1]]),
    ...(asks
      ? { video: { h264: v.h264, profile: v.profile, again: v.again, mid: v.mid, cc: v.cc, time: v.time } }
      : {}),
  };
}
/** The fields of a browser's own description. */
export function fieldsOf(sdp, asks) {
  const one = (re) => re.exec(sdp)?.[1],
    f = {
      print: one(/^a=fingerprint:sha-256 (\S+)/im)?.toUpperCase(),
      name: one(/^a=ice-ufrag:(\S+)/m),
      word: one(/^a=ice-pwd:(\S+)/m),
      at: [
        ...new Map(
          [...sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)]
            .filter((m) => near(m[1]))
            .map((m) => [`${m[1]} ${m[2]}`, [m[1], Number(m[2])]]),
        ).values(),
      ].slice(0, 4),
    };
  if (asks) {
    const all = [
        ...sdp.matchAll(/^a=fmtp:(\d+) (?=.*packetization-mode=1).*profile-level-id=(42[0-9a-f]{4}|64[0-9a-f]{4})/gim),
      ],
      m = all.find((x) => /^42e0/i.test(x[2])) || all[0];
    if (!m) return null;
    const ext = (uri) =>
      Number(
        sdp
          .split(/\r?\n/)
          .find((l) => l.startsWith('a=extmap:') && l.endsWith(` ${uri}`))
          ?.match(/:(\d+)/)?.[1],
      ) || 0;
    f.video = {
      h264: Number(m[1]),
      profile: m[2].toLowerCase(),
      again: Number(one(new RegExp(`^a=fmtp:(\\d+) apt=${m[1]}\\b`, 'm'))) || 0,
      ...Object.fromEntries(Object.entries(EXTS).map(([k, uri]) => [k, ext(uri)])),
    };
  }
  return fieldsAre(f, asks);
}
/** The text a browser needs about the other side. asks: the other side is the one that asks. video: how the picture is numbered, which only that side says. */
export function describe(f, video, asks) {
  const { h264: n, again } = video,
    // The picture has as many dots as the card on that screen, which is more than the level most browsers name. 5.2 covers them all.
    profile = `${video.profile.slice(0, 4)}34`,
    both = [
      'c=IN IP4 0.0.0.0',
      `a=ice-ufrag:${f.name}`,
      `a=ice-pwd:${f.word}`,
      `a=fingerprint:sha-256 ${f.print}`,
      `a=setup:${asks ? 'actpass' : 'active'}`,
    ],
    there = f.at.map(([at, port], i) => `a=candidate:${i + 1} 1 udp ${2122260223 - i} ${at} ${port} typ host`);
  return [
    'v=0',
    'o=- 1 1 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0 1',
    `m=video 9 UDP/TLS/RTP/SAVPF ${n}${again ? ` ${again}` : ''}`,
    ...both,
    'a=mid:0',
    ...Object.entries(EXTS).flatMap(([k, uri]) => (video[k] ? [`a=extmap:${video[k]} ${uri}`] : [])),
    ...(asks ? ['a=recvonly'] : ['a=sendonly', 'a=msid:hetu card']),
    'a=rtcp-mux',
    'a=rtcp-rsize',
    `a=rtpmap:${n} H264/90000`,
    ...['goog-remb', 'transport-cc', 'ccm fir', 'nack', 'nack pli'].map((x) => `a=rtcp-fb:${n} ${x}`),
    `a=fmtp:${n} level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=${profile}${asks ? ';x-google-start-bitrate=12000;x-google-max-bitrate=40000' : ''}`,
    ...(again ? [`a=rtpmap:${again} rtx/90000`, `a=fmtp:${again} apt=${n}`] : []),
    ...there,
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    ...both,
    'a=mid:1',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    '',
  ].join('\r\n');
}
/** Messages over a channel that takes only short texts: send(value), and what arrives goes to hear(value). A picture or bytes in one are left out. */
export function makeWire(channel, hear) {
  const parts = new Map();
  let n = 0;
  channel.onmessage = ({ data }) => {
    if (typeof data !== 'string') return;
    let m;
    try {
      m = JSON.parse(data);
    } catch {
      return;
    }
    if (!Array.isArray(m.p)) return hear(m);
    const [id, i, all, text] = m.p;
    if (!whole(id, 0, 1e9) || !whole(all, 2, 200) || !whole(i, 0, all - 1) || typeof text !== 'string') return;
    if (i === 0) parts.clear(); // they come in order, so what was begun before is never finished
    const has = parts.get(id) || [];
    if (has.length !== i) return void parts.delete(id);
    has.push(text);
    parts.set(id, has);
    if (has.length < all) return;
    parts.delete(id);
    try {
      hear(JSON.parse(has.join('')));
    } catch {}
  };
  return {
    send(value) {
      if (channel.readyState !== 'open') return false;
      const text = JSON.stringify(value);
      if (text.length > MOST) return false;
      if (text.length <= PART) channel.send(text);
      else {
        const all = Math.ceil(text.length / PART);
        n++;
        for (let i = 0; i < all; i++)
          channel.send(JSON.stringify({ p: [n, i, all, text.slice(i * PART, (i + 1) * PART)] }));
      }
      return true;
    },
  };
}
