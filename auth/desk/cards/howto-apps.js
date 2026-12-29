// How to use the cards that reach guests, an app the owner connected or a web service (howto.js has the others).

export const APPS = {
  flyer: `A small page for the guests of a party, each with a link of their own that greets them by name.
- Fill in the words. Type the guests one to a line, or plug a **Records** card’s rows into **Guests**: only their names are read.
- Plug in a **Picture** card for the poster.
- **Put online** gives every guest a link. Anyone with a link can open that page, so send each guest their own.
- Changes show once you press **Update**. Guests off the list lose their link then.
- With an email for answers, guests can reply. They see that address.
- **Take offline** ends every link for good. So does deleting the card, a week later.
- **Links** gives the names with their links as rows, for another card.`,
  apppage: `A page from an app you connected, as it is there now. For now that’s Notion.
- Find a page by its name, or paste its link. It stays in Notion: change it there.
- It’s read again when you open the board, and every few minutes while you look. The round arrow reads it now.
- **Text** gives the page’s name and words to another card or a note. They’re in that card too then, so mind where it goes.
- Only you see it. Friends, live shows and board files get an empty card, and connected AIs can’t read it here.`,
  routine: `Starts a routine when you press **Start**, and shows its steps. A few of these on a pinned board make a launch pad.
- Choose a routine, or make one. The pencil opens its steps, and when it runs by itself, if it does.
- The first Start asks for your passkey. After that a press is enough.
- Claude Code does it on your computer, on your plan. With that computer off it waits, and **Don’t wait** calls it off.
- What it suggests waits for your yes. Until you answer, it doesn’t start again.
- Six runs a day is the most, for all routines together. The security check is free and doesn’t count.
- Nothing else can press it: no cord, no timer, no AI. Friends see an empty card.`,
  gmail: `Puts an email for each guest into your own Gmail, as drafts. You send them from there.
- **Connect Gmail**. Google’s permission also covers sending, but Hetu only makes and changes drafts. After 14 days without one it disconnects.
- Plug a **Records** card’s rows into **Guests**: it needs a Name and an Email column. Or type them.
- Plug in an Invite page’s **Links**, one for each guest.
- {name} and {link} become each guest’s own. Press a guest to read theirs.
- **Make drafts** makes the missing ones. After a change it updates them, over anything you changed in Gmail.
- One you sent or deleted isn’t made again, unless you press the arrow beside it.`,
  api: `Asks a web service and hands on the answer. Type its address, choose what it does, and press **Ask**.
- \`{{city}}\` in the address, or in what it sends, makes an inlet. What comes in can’t change the site.
- Press a part of the answer to give it an outlet of its own, at the side, beside its row. Scrolled out of sight, an arrow on the outlet says where the row is.
- **Read** asks you once. **Send** and **Change** ask again after 30 days, **Delete** every time. A new address, key or cord asks again too.
- A key from Settings, API keys goes only to its own site, and never shows here.
- 100 a day at most, unless you change that behind **More settings**.`,
};
