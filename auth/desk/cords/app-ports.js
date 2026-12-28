// The sockets of cards that reach an app the owner connected, for patch.js.
export const APPS = {
  // A page of a connected app (app-page.js), as it was last read.
  apppage: { in: [], out: [{ name: 'text', type: 'text', label: 'Text out: the page’s name and words' }] },
  // Drafts in the owner's Gmail (gmail.js). Nothing on a board can make one: that takes a press.
  gmail: {
    in: [
      { name: 'text', type: 'text', label: 'Message in: in place of the typed one', short: 'Message' },
      {
        name: 'guests',
        type: 'text',
        label: 'Guests in: rows with a Name and an Email',
        short: 'Guests',
        single: true,
      },
      {
        name: 'links',
        type: 'text',
        label: 'Links in: from an Invite page card, one for each guest',
        short: 'Links',
        single: true,
      },
    ],
    out: [],
  },
};
