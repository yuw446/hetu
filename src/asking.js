// What an agent says of the things a custom card asks Fran for: its sites, and why it needs each (auth/src/custom/reasons.js checks it).
export const HOSTS = {
  type: 'array',
  maxItems: 3,
  items: { type: 'string' },
  description:
    'The web services its code asks with hetu.fetch, like "api.openai.com", and only if it needs one. Fran has to allow the card for each, usually again for new code or hosts, and gives a key where the service takes one. For a service Hetu may not know, say in a comment in the code that it takes no key, "hetu-key: api.example.com none", or how it takes its key, so that Fran only has to paste it: "hetu-key: api.example.com query appid", "hetu-key: api.example.com header x-api-key" or "hetu-key: api.example.com bearer".',
};

export const REASONS = {
  type: 'object',
  additionalProperties: { type: 'string' },
  description:
    'What the card needs each thing it asks for, by what it is: a site of hosts, "storage" (its code calls hetu.room) or "microphone" (it has a sound outlet and no sound inlet), like { "api.open-meteo.com": "Gets today\'s weather for your town" }. Each in one plain line, up to 120 characters: Fran reads it beside the question, as your words. Needed for whatever is asked, or nothing is saved. Reasons given before stay until you change them.',
};
