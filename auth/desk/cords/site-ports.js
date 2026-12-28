// The sockets of a Website card (../cards/website.js), for patch.js. What goes out is what a person does on the page, never an answer to what came in, so its
// cords may lead back to its own picture (fromSite there). An outlet that goes off by itself, such as one for the page opening, can't be added here without
// changing that. Stats is one that does, and isn't let in there: it's the visits Hetu counted (src/cards/site-seen.js), as text.
export const SITE = {
  in: [
    { name: 'video', type: 'video', label: 'Picture in: what the page shows', short: 'Picture', single: true },
    {
      name: 'page',
      type: 'text',
      label: 'Page in: a label and links to go under the picture',
      short: 'Page',
      single: true,
    },
  ],
  out: [
    { name: 'click', type: 'trigger', label: 'Click out: each click or tap on the page', short: 'Click' },
    { name: 'mouse', type: 'touch', label: 'Mouse out: where the pointer or a finger is on the page', short: 'Mouse' },
    {
      name: 'stats',
      type: 'text',
      kind: 'website stats',
      label: 'Stats out: how often the page was opened, by day',
      short: 'Stats',
    },
  ],
};
