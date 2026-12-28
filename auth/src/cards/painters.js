// Who can make a picture for a Picture card (ai.js), behind one contract, like the AIs that write (minds.js). It takes
// words, and a picture to start from if there is one, and gives one picture back.
//
// Each has: ask({ base, key, model, words, image, refs, frame, fine }) → { url, headers, body }, and read(answer, model) →
// { picture: base64 or '', refused, uses: [{ model, in, out, cost }], as in usage.js }. image: base64 or ''.
// refs: the pictures after that one: more to join with it, and then up to three to take the style from. whichIsWhich() and inStyle() say in the words which is which.
// frame: a name from FRAMES. fine: more detail, for more money.
//
// Prices are of December 2026, from https://developers.openai.com/api/docs/pricing and https://aistudio.google.com/docs/pricing.
// about: dollars for one picture, [usual, fine], to say on the card before it's made. start: about what each picture that goes in adds. Google
// gives it for Pro only. The others are worked out from the price of a token: OpenAI's from 1,500 tokens, the most that people measured with the
// model before this one, and Nano Banana 3's from 1,120. What it did cost is worked out from the tokens.

import { sort, dataUrl } from '../../desk/agents/minds.js';
import { inWords } from '../../desk/cards/style-rules.js';

/** The shapes of a picture. A computer's own model gets the size, and the others what they call it. */
export const FRAMES = {
  square: { size: [1024, 1024], ratio: '1:1' },
  wide: { size: [1536, 1024], ratio: '3:2' },
  tall: { size: [1024, 1536], ratio: '2:3' },
};
/** The words for a picture that joins several, with which is which in front, so that the words can call each by its name. names: in the order they're sent. */
export function whichIsWhich(words, names) {
  if (names.length < 2) return words;
  return `Make one new picture from the ${names.length} pictures here. ${names.map((n, i) => `Picture ${i + 1} is “${n}”.`).join(' ')} Take from each only what it’s named for or what the words below say, and show the result once, not the pictures side by side.\n\n${words}`;
}
/**
 * The words for a picture that follows a style (styles.js), the style in front, or only pictures of one (style: null). start: how many pictures it starts from, which come first. pictures: how
 * many of the style's go along. never: whether it's told what the style never has. A small model draws what's named, so it isn't told.
 */
export function inStyle(words, style, { start = 0, pictures = 0, never = true } = {}) {
  if (!style && !pictures) return words;
  const some =
    pictures === 1
      ? `The ${start ? 'last picture shows' : 'picture shows'} the style only. Take its`
      : `The ${start ? 'last ' : ''}${['', '', 'two', 'three'][pictures] || pictures} pictures show the style only. Take their`;
  return [
    style && never ? 'Follow this style:' : '',
    style ? inWords(style, { never }) : '',
    pictures
      ? `${start > 1 ? `The first ${start} pictures are the ones to work from. ` : start ? 'The first picture is the one to change. ' : ''}${some} line, colour, light and texture, and none of the people, things or places.`
      : '',
    never ? `\nWhat to show:\n${words}` : `\n${words}`,
  ]
    .filter(Boolean)
    .join('\n')
    .trim();
}
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

export const PAINTERS = {
  // https://ai.google.dev/api/interactions-api
  gemini: {
    name: 'Gemini',
    company: 'Google',
    service: 'gemini',
    base: 'https://generativelanguage.googleapis.com/v1beta',
    models: {
      'gemini-nano-banana-3': { name: 'Nano Banana 3', about: [0.034, 0.051], start: 0.0017 },
      'gemini-3-pro-image': { name: 'Nano Banana Pro', about: [0.134, 0.134], start: 0.0011, price: [2, 12, 120] },
    },
    ask: ({ base, key, model, words, image, refs = [], frame, fine }) => ({
      url: `${base}/interactions`,
      headers: { 'x-goog-api-key': key },
      body: {
        model,
        store: false,
        input: [
          ...[image, ...refs].filter(Boolean).map((x) => ({ type: 'image', mime_type: sort(x), data: x })),
          { type: 'text', text: words },
        ],
        response_format: {
          type: 'image',
          mime_type: 'image/jpeg',
          aspect_ratio: FRAMES[frame].ratio,
          image_size: fine ? '2K' : '1K',
        },
      },
    }),
    read: (a, model) => {
      // A step of thinking may hold a sketch: only what it gives as its answer counts.
      const made = (a?.steps || [])
        .filter((s) => s?.type === 'model_output')
        .flatMap((s) => s.content || [])
        .findLast((c) => c?.type === 'image' && typeof c.data === 'string');
      const u = a?.usage,
        [into, text, drawn] = PAINTERS.gemini.models[model].price || [1.5, 7.5, 30];
      const all = count(u?.total_input_tokens),
        out = count(u?.total_output_tokens),
        thought = count(u?.total_thought_tokens);
      const pixels = Math.min(
        out,
        (u?.output_tokens_by_modality || [])
          .filter((m) => m?.modality === 'image')
          .reduce((n, m) => n + count(m.tokens), 0) || (made ? out : 0),
      );
      return {
        picture: made?.data || '',
        refused: !made && ['completed', 'incomplete', 'failed'].includes(a?.status),
        uses:
          all || out
            ? [
                {
                  model,
                  in: all,
                  out: out + thought,
                  cost: (all * into + (out - pixels + thought) * text + pixels * drawn) / 1e6,
                },
              ]
            : [],
      };
    },
  },
  // https://developers.openai.com/api/reference/resources/images
  openai: {
    name: 'OpenAI',
    company: 'OpenAI',
    service: 'openai',
    base: 'https://api.openai.com/v1',
    models: {
      'gpt-image-2.6-flare': { name: 'GPT Image 2.6 Flare', about: [0.043, 0.053], start: 0.012 },
      'gpt-image-2.6-sunburst': { name: 'GPT Image 2.6 Sunburst', about: [0.043, 0.053], start: 0.012 },
    },
    ask: ({ base, key, model, words, image, refs = [], frame, fine }) => ({
      url: `${base}/images/${image || refs.length ? 'edits' : 'generations'}`,
      headers: { authorization: `Bearer ${key}` },
      body: {
        model,
        prompt: words,
        n: 1,
        size: FRAMES[frame].size.join('x'),
        quality: fine ? 'high' : 'medium',
        output_format: 'jpeg',
        output_compression: 90,
        ...(image || refs.length
          ? { images: [image, ...refs].filter(Boolean).map((x) => ({ image_url: dataUrl(x) })) }
          : {}),
      },
    }),
    read: (a, model) => {
      const u = a?.usage,
        all = count(u?.input_tokens),
        out = count(u?.output_tokens),
        seen = Math.min(all, count(u?.input_tokens_details?.image_tokens));
      return {
        picture: typeof a?.data?.[0]?.b64_json === 'string' ? a.data[0].b64_json : '',
        refused: false,
        uses: all || out ? [{ model, in: all, out, cost: ((all - seen) * 5 + seen * 8 + out * 30) / 1e6 }] : [],
      };
    },
  },
};
/** Who a Picture card asks until another is chosen, and with which model: the first of each. */
export const PAINTER = 'gemini';
export const usualModel = (id) => Object.keys(PAINTERS[id].models)[0];
/** Whether an error answer means that the words, or the picture, weren't allowed. */
export const unwanted = (answer) =>
  /moderation|safety|content_policy|blocked|prohibited/i.test(
    JSON.stringify((Array.isArray(answer) ? answer[0] : answer)?.error || ''),
  );
