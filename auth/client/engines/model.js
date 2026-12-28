// AI models on this computer, through the program that runs them: Ollama, LM Studio, or anything else that speaks the
// OpenAI chat format at an address you gave here. Hetu never sends an address: it names a model you shared, and nothing else.
import { chunks } from './chunks.js';
import { Trouble } from './trouble.js';

export const PLACES = [
  { name: 'Ollama', url: 'http://127.0.0.1:11434' },
  { name: 'LM Studio', url: 'http://127.0.0.1:1234' },
];
const MAX_PICTURE = 8 * 1024 * 1024,
  MAX_WORDS = 2_000_000,
  ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,59}$/;

export const places = (settings) => [
  ...PLACES,
  ...settings.places.map((url) => ({ name: url.replace(/^https?:\/\//, ''), url })),
];
const get = async (url, body) => {
  const r = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return r.json();
};

/** The models at one place: [{ place, model, sees, away }], or null when nothing answers there. away: it runs elsewhere, not on this computer. */
export async function modelsAt(place) {
  let names;
  try {
    names = (await get(`${place.url}/v1/models`)).data.map((m) => String(m.id));
  } catch {
    return null;
  }
  // What each can do isn't in that list. Ollama and LM Studio each say so in a way of their own; anywhere else it stays unknown.
  const [tags, studio] = await Promise.all([
    get(`${place.url}/api/tags`).catch(() => null),
    get(`${place.url}/api/v0/models`).catch(() => null),
  ]);
  const found = await Promise.all(
    names.map(async (model) => {
      const can = tags ? (await get(`${place.url}/api/show`, { model }).catch(() => null))?.capabilities : null;
      const kind = studio?.data?.find?.((m) => m.id === model)?.type;
      if ((Array.isArray(can) && !can.includes('completion')) || kind === 'embeddings') return null; // it doesn't chat
      const tag = tags?.models?.find?.((m) => m.name === model);
      return {
        place: place.url,
        model,
        sees: !!can?.includes?.('vision') || kind === 'vlm',
        away: !!(tag?.remote_host || tag?.remote_model) || (!!tags && /[:-]cloud$/.test(model)),
      };
    }),
  );
  return found.filter(Boolean);
}

/** The name Hetu knows a shared model by. It stays the same for as long as the model is shared. */
export function idFor(model, taken) {
  const base =
    model
      .replace(/[^A-Za-z0-9._:/-]+/g, '-')
      .replace(/^[^A-Za-z0-9]+/, '')
      .slice(0, 56) || 'model';
  for (let i = 1; ; i++) {
    const id = i === 1 ? base : `${base}-${i}`;
    if (ID.test(id) && !taken.includes(id)) return id;
  }
}

export async function offers(settings) {
  const at = new Map(
    await Promise.all(
      [...new Set(settings.shared.map((s) => s.place))].map(async (url) => [url, await modelsAt({ url })]),
    ),
  );
  return settings.shared.map((s) => {
    const m = at.get(s.place)?.find((x) => x.model === s.model);
    return { id: s.id, name: s.model, sees: m ? m.sees : !!s.sees, on: !!m };
  });
}

/** Only what a chat needs, rebuilt piece by piece. A picture has to be in the message itself: an address would make the model's program fetch it. */
export function cleaned(request) {
  const out = [],
    bad = () => {
      throw new Trouble('Hetu sent something this client doesn’t take. It may need updating.', true);
    };
  if (typeof request?.system === 'string' && request.system) out.push({ role: 'system', content: request.system });
  if (!Array.isArray(request?.messages) || !request.messages.length || request.messages.length > 200) bad();
  for (const m of request.messages) {
    if (!['system', 'user', 'assistant'].includes(m?.role)) bad();
    if (typeof m.content === 'string') {
      out.push({ role: m.role, content: m.content });
      continue;
    }
    if (!Array.isArray(m.content)) bad();
    out.push({
      role: m.role,
      content: m.content.map((p) => {
        if (p?.type === 'text' && typeof p.text === 'string') return { type: 'text', text: p.text };
        const url = p?.type === 'image_url' ? p.image_url?.url : null;
        if (
          typeof url !== 'string' ||
          url.length > MAX_PICTURE ||
          !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(url)
        )
          bad();
        return { type: 'image_url', image_url: { url } };
      }),
    });
  }
  if (JSON.stringify(out).length > MAX_WORDS + MAX_PICTURE) bad();
  return out;
}

export async function run({ id, request, settings, signal, say }) {
  const s = settings.shared.find((x) => x.id === id);
  if (!s) throw new Trouble('That model isn’t shared any more.', true);
  const max =
    Number.isInteger(request?.maxTokens) && request.maxTokens > 0 ? Math.min(request.maxTokens, 100_000) : undefined;
  const messages = cleaned(request),
    name = places(settings).find((p) => p.url === s.place)?.name || s.place;
  let r;
  try {
    r = await fetch(`${s.place}/v1/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify({
        model: s.model,
        messages,
        stream: true,
        stream_options: { include_usage: true },
        ...(max ? { max_tokens: max } : {}),
      }),
    });
  } catch (e) {
    if (signal.aborted) throw e;
    // Refused: nothing listens there. Anything else, a long silence say, may have come after the model began.
    throw e.cause?.code === 'ECONNREFUSED'
      ? new Trouble(`${name} isn’t running on that computer. Open it there.`, true)
      : new Trouble(`${name} stopped answering.`);
  }
  if (!r.ok) {
    const why = (await r.text().catch(() => '')).slice(0, 2000);
    let words = '';
    try {
      const e = JSON.parse(why).error;
      words = typeof e === 'string' ? e : e?.message || '';
    } catch {}
    throw new Trouble(
      `${name} couldn’t answer: ${String(words || `error ${r.status}`).slice(0, 200)}`,
      r.status === 404,
    );
  }
  let tokens = { in: 0, out: 0 },
    cut = false,
    some = false;
  const take = (d) => {
    if (d.error) throw new Trouble(`${name} stopped partway: ${String(d.error.message || d.error).slice(0, 200)}`);
    const c = d.choices?.[0],
      text = c?.delta?.content ?? c?.message?.content;
    if (typeof text === 'string' && text) {
      some = true;
      say(text);
    }
    if (c?.finish_reason === 'length') cut = true;
    if (d.usage) tokens = { in: d.usage.prompt_tokens || 0, out: d.usage.completion_tokens || 0 };
  };
  if (!/event-stream/.test(r.headers.get('content-type') || ''))
    take(await r.json()); // it doesn't stream
  else {
    const decoder = new TextDecoder();
    let rest = '',
      over = false;
    const read = (l) => {
      const d = /^data: ?(.*)$/.exec(l.trimEnd())?.[1];
      if (d === '[DONE]') over = true;
      else if (d) {
        const x = JSON.parse(d);
        if (x.choices?.[0]?.finish_reason) over = true;
        take(x);
      }
    };
    try {
      for await (const chunk of chunks(r, signal)) {
        const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
        rest = lines.pop();
        lines.forEach(read);
      }
      read(rest);
    } catch (e) {
      if (signal.aborted || e instanceof Trouble) throw e;
      throw new Trouble(`${name} stopped partway.`);
    }
    if (!over) throw new Trouble(`${name} stopped partway.`);
  }
  if (!some)
    throw new Trouble(
      cut
        ? 'The model used up its room thinking, before it answered. Ask for something shorter.'
        : 'The model answered with nothing.',
    );
  return { tokens, cut };
}
