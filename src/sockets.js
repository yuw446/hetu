// What an agent may say of a card's sockets, for the tools that make and place cards (boards.js).

export const PORTS = (what) => ({
  type: 'array',
  maxItems: 5,
  description: what,
  items: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description:
          'Lowercase, like "text" or "speed": what the code calls it. A video port is always "video", a sound port "sound".',
      },
      type: {
        type: 'string',
        enum: ['text', 'number', 'trigger', 'video', 'midi', 'image', 'touch', 'light', 'power', 'sound', 'file'],
        description:
          'sound is a microphone or what a synth card plays, always called "sound", which Hetu carries and the code never gets (desk_docs, Sound); power is a cable with volts and watts, known at both ends: its inlet is always "power", its outlet "feeds" (desk_docs, Power); touch is fingers on something long, like a light bar, and light is what a light shows (desk_docs, Touch and light); file is the whole file of each File card plugged in, and only Fran plugs those in (desk_docs, Files); midi, image and file are for inlets only: midi takes every event of a MIDI card, image the last pictures of the Picture cards plugged in',
      },
      label: {
        type: 'string',
        description:
          'The word Fran reads in the socket: one plain word, two at most, up to 14 characters, like "Light" or "Fade time"',
      },
      about: {
        type: 'string',
        description:
          'What it is for, in one short sentence for someone who has never seen the card, up to 100 characters: "How long a touch takes to fade". It shows when Fran points at the socket',
      },
      kind: {
        type: 'string',
        description:
          'Only for a text port whose text isn’t plain words: what it is, in a lowercase word or two, like "screen" or "pixel font", the same at both ends of a cord. Up to four with commas between them. Fran is told when a cord brings something else (desk_docs, Kinds of text)',
      },
      forms: {
        type: 'array',
        items: { type: 'string' },
        description:
          'For a port that gives or takes a moving picture: the shared forms it knows, best first. On a text port drawing, letters or loop, on the video port video. The two ports are then one socket, and a cord goes by the best form both ends know (desk_docs, Kinds of text). Leave kind and schema out',
      },
      takes: {
        type: 'string',
        enum: ['one', 'many'],
        description:
          'Only for an inlet of text, trigger, touch, image or file: "many" when your code uses every cord plugged in, so that each adds something, like lamps or layers; "one" when it uses only the latest, and then a new cord takes the old one’s place. A socket that takes many looks like a small pile, and offers to add another card. State it for each text inlet (desk_docs, Ports and cords)',
      },
      opens: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Only for a file inlet: the endings of the files your code reads, like [".ttf", ".otf"]. Fran can then open such a file in the card itself, and may make it the card that type opens in (desk_docs, Files)',
      },
      from: {
        type: 'number',
        description:
          'Only for a number port, together with to: the lowest number your code takes or gives, like -12. Without them it runs from 0 to 1. Hetu keeps what comes in between the two (desk_docs, Ports and cords)',
      },
      to: { type: 'number', description: 'With from: the highest number, like 12' },
      schema: {
        type: 'object',
        description:
          'Only for a text port whose text is JSON: its form, as a small part of JSON Schema (type, properties, required, items, additionalProperties, enum, description). For an inlet state only what the code needs (desk_docs, Kinds of text)',
      },
    },
    required: ['name', 'type'],
  },
});
