// How to use a card, in a few lines of Markdown. Hetu's own kinds have theirs here; a custom card's comes from whoever made it and
// is kept with its artifact (src/custom/made.js). The book on a card's bar opens it, and an agent reads the same words with card_howto.
// The server reads this file too: only makeHowto needs a page.
import { portsOf, shortOf } from '../cords/patch.js';
import { APPS } from './howto-apps.js';
import { VIDEO } from './howto-video.js';
import { webHowto } from './howto-web.js';
import { render } from '../notes/markdown.js';
import { makeLeaf } from '../shared/leaf.js';
import { startIn } from '../shared/typing.js';

export const MAX_HOWTO = 4000; // characters

/** By kind of card (a pane's app). Say what to do first, then what isn't plain to see. The sockets are listed under it by themselves. */
export const HOWTOS = {
  note: `Press the text to write. Type **/** for a heading, a list or a table, and **[[** for another note. In play mode, press the pencil on its bar.
- Paste or drop any file. Press a picture to see it large.
- Text from a cord shows under the note’s own. Save on it puts it in.
- **Newest first** turns the note round; what you save goes on top.
- In a journal, a heading that starts with a date is a block. The button over the first puts the newest on top.
- A dropped text file opens here. **Open with** a File card saves your changes in it.
- **Keep draft** marks a text in **Content version history**, beside **Compare versions**.
- The card gives out both, so one note can gather several.`,
  notes: `All your notes, to search, write and read.
- Open a note and press the pin to put it on the board as a card of its own.
- Plug this card into an **Event trigger** to start something when a note is new.`,
  ...VIDEO,
  lights: `Plug moving art in to see a room lit to match it: a **Filter** such as Kaleidoscope, a video, or a custom card that draws.
- The lamps take the picture’s main colors, slowly. The light bars follow the picture itself, from top to bottom.
- **Brightness** sets how strong the light is. A **Slider** or a **Wave** can move it.
- A trigger into **Night**, or the moon, puts them out slowly: the bars first, then one lamp after another. The sun lights the room again.
- The lights hold back fast flashing, even when the video flashes.
- This is a pretend room. No real light is connected.`,
  homelight: `Plays a light on a real one at home, such as an LED strip.
- Plug a light into the top, such as a light bar’s.
- Press play. A strip added in the Hetu app plays through that computer, which asks once. Keep the board open, in front.
- Otherwise the light’s own page opens in a small window, which has to stay open. A WLED strip needs Hetu’s page, touch.htm, uploaded first.
- The sliders icon has where it plays.
- The blocks show what is sent. A real strip’s colors look different.
- It holds back fast flashing of the whole strip, but not small lights that run along it.
- Stop gives it back its own light.
- Drop it on a card that shows light, like Touch, to go around it as a frame.`,
  happen: `Goes off when you do something on the desk. Plug it into a **Desk action**, which says what happens then.
- It works only while Developer mode is on, in Settings under Developer.
- Choose what it waits for: a double middle click, zooming past a mark, opening this board, or making, closing or plugging in cards.
- A double middle click then no longer zooms to 100%, unless you untick that.
- Only what you do here yourself counts, and only on the board that’s open. What an agent, undo or an action does doesn’t.
- Over a custom card a double middle click doesn’t count.
- It plugs into Desk actions only, so no AI and no other card learns when you do something.`,
  act: `Does one thing with the view when a **Desk event** goes off: shows the whole board, zooms to 100%, goes to a card or a board, switches light and dark, or turns Hetu’s sounds off or on.
- Press play to try it. It works only while Developer mode is on, in Settings under Developer.
- It’s skipped while you type, drag or hold something, while a window is open, and while something here asks you a question.
- For a moment after the view moved, presses on the board do nothing, so none lands on the wrong card.
- Light, dark and sounds change only in this tab, until you load the page again.
- It never says yes to anything, and changes nothing on your boards.`,
  mic: `Press **Start** and allow the microphone.
- Its level, from 0 to 1, can move a filter’s slider. Sensitivity sets how strongly it reacts.
- Its sound goes to a **Listen** card, or to **Capture** for a recording.
- On an iPad or a phone it stops when you leave Hetu for another app, so that app has the sound.`,
  mouse: `Gives out where the pointer is: across and up, each from 0 to 1. Plug either into a filter’s slider or a custom card.`,
  slider: `Drag it. It stops at the marks: hold Alt to pass them, or Shift for fine steps. Press the number to type one, and double-click to go back to the middle. It gives out a number for a filter’s slider, a custom card or a Pd patch.
- **Min** and **Max** are how far it goes: 0 to 1 until you type others, and they can lie below zero, like −12 to 12. Most cards take 0 to 1, and Hetu says so when yours goes further than the card it’s plugged into. A **Range** card in between fits it.
- The button beside them opens its settings: a label, a unit, the step it goes by, how it looks, and if it stands upright.`,
  wave: `Gives out a number that goes up and down by itself, from 0 to 1. Choose its shape and how fast it goes, then plug it into a filter’s slider or a custom card.
- A number into **Speed**, from another **Wave** or a **Slider**, sets how fast it goes: 0 is one cycle in 30 seconds, 1 is four a second.
- **Invert** turns it upside down: 0 becomes 1, and 1 becomes 0.
- To see it move over time, plug it into a **Scope**.`,
  range: `Changes a number on its way: put it between a **Wave**, a **Slider** or any other card that gives a number, and what that moves.
- **Invert** turns it upside down: 0 becomes 1, 1 becomes 0, and the middle stays.
- **Min** and **Max** are the least and the most it gives out. A wave between 0.4 and 0.6 moves things only a little. Type any number, below zero too.
- The line shows what goes out for each number that comes in, and the dot where it is now.`,
  midi: `Plug a keyboard, pads or knobs into the computer, then press **Start**.
- **MIDI** carries every event, for a custom card. The other sockets give numbers from 0 to 1, and **Hit** goes off at each key.
- To follow one knob, press the aim and turn it.
- It needs Chrome, Edge or Firefox on a computer.`,
  piano: `Click or touch the keys, or press **A** to **K** on your keyboard. Lower on a key is louder.
- Plug it into an **Oscillator**. The first key you press starts the sound, unless you stopped the **Volume** card yourself.
- For a real keyboard, plug a **MIDI** card into the same oscillator.`,
  osc: `Makes a wave. Give it notes from a **Piano** or a **MIDI** card, and send its sound on to a **Volume** card. With no notes it hums on one.
- Sine is soft; saw and square are bright, so a **Sound filter** has something to carve.
- Set it to **Slow** to move other things: into another one’s **Bend** for vibrato, into a filter’s **Sweep** for a wah.
- A fast one into **Bend** makes bells and metal.`,
  env: `Shapes how each note starts and fades. Put it between a sound and the **Volume** card.
- **Attack** is how slowly a note comes in, **Decay** how soon it falls to the **Sustain** level, **Release** how long it rings after you let go.
- Pick a preset, then drag. A square moves the end of a stage; the second one also sets the level that’s held.
- A round dot bends its slope: quick at first, or slow at first.
- The short marks on the bottom line are 10 ms, 100 ms and 1 s, for each stage.
- With no sound plugged in it gives out its own shape: plug that into a filter’s **Sweep**, and notes into this card.
- A trigger into **Hit** sets it off without a note.`,
  tone: `Carves a sound. **Low** keeps what is under the cutoff, **High** what is over it, **Middle** what is around it.
- **Peak** makes the cutoff ring.
- A slow wave or an **Envelope** into **Sweep** moves the cutoff, and the Sweep slider sets how far.
- A **Slider** or a knob from a **MIDI** card can move the cutoff too.`,
  scope: `Plug a number or a sound in to see its wave. It passes both on just as they came.
- A number, from a **Wave**, say, goes by from right to left: now is at the right. Choose how many seconds you see, up to a minute.
- With both plugged in, the sound is on top.
- For a sound, a synth has to be playing. A **Mic** or a **Pd patch** only has to be on.
- For which pitches are in it, use a **Spectrum**.`,
  spectrum: `Plug a sound in to see which pitches are in it: low ones at the left, high ones at the right, stronger ones taller. It names the strongest.
- A single note shows a row of peaks. The first is usually the note, the rest are its overtones, and a **Sound filter** takes some away.
- A synth has to be playing. A **Mic** or a **Pd patch** only has to be on, and isn’t played out loud.`,
  pads: `Touch the pads, or press the rows from **Z**, **A**, **Q** and **1** on your keyboard.
- Plug it into **Sample** cards. Each one says which pad plays it, and the pad shows its name.
- A Sample card set to **Every key** plays higher from pad to pad.
- For real pads, plug a **MIDI** card into the same Sample cards.`,
  sample: `Holds one sound and plays it. Send it on to a **Volume** card to hear it.
- **Record** takes in what’s plugged in on top: a **Mic**, or anything on the board that sounds. Silence is cut off.
- Or drop in a sound of up to a minute, or start from a drum.
- Choose which pad plays it, or **Every key**: then a **Piano** plays it higher and lower, and middle C as it is.
- **Start** and **End** pick a part of it. **Once** plays it to its end, **Held** only while the pad is down, and **Loop** repeats it while the pad is down.
- A trigger into **Hit** plays it too.
- A short sound dropped on a board opens here.
- A recording is kept as a file in your notes. Signed out, it’s gone after a reload.`,
  volume: `Plug a sound in and press **Play**. A synth is heard only through this card.
- Several sounds plugged in play together.
- Its own sound goes on to **Capture**, for a recording.
- With a **Mic**, use headphones, or it may squeal.`,
  pd: `Open a \`.pd\` file, or drop it in, together with the files it uses, and press **Play**.
- A patch dropped on the board opens here, with those of its files that are on the board as File cards.
- The patch’s own inlets, outlets, sliders and buttons become sockets on the card.
- Objects from other libraries aren’t there. The card names the ones it left out.`,
  browser: `Type an address and press Enter.
- Some sites, such as banks and most big shops, don’t let their pages be shown inside another one. The card says so, and opens the page in a new tab.
- With the Hetu app on your Mac and its browser switched on, those pages can open here too, without your sign-ins. Copying and the right button work there.
- **Take**, the camera, gives such a page’s words and picture to the cards plugged in below, as they are when you press.
- **The eye** lets your AI read that site here, for an hour at most.
- Sites often don’t know you here, even where you’re signed in.
- A link to another site stops at the card, which offers to open that site’s first page.`,
  ai: `Write a prompt behind the tab on the left, plug in what it should read, and press **Run**. Each run costs money.
- Text that arrives from a chain sets it off. When it’s done, the next Semantic card on its cord runs by itself.
- \`{{topic}}\` in the prompt makes an inlet. **Fields and layout…**, under Look in the menu, puts a control for it on the card.
- The pin keeps an answer for the cards after it. **Evolve** keeps one, and you chat to change it.
- The tab on its right has a socket for each part of the answer. Its plus adds an output, like a score, that the card always gives.
- **Content version history**, with **Compare versions**, and which AI answers, are on the card too.`,
  paint: `Say what to show, or plug in the words, and press the button. Its figure is about what one picture costs.
- A picture plugged in gets changed. Up to 6 get joined: name each, like Face or Outfit, and say what to take from which.
- Tap a picture to put its name in the prompt. Its palette takes only its style.
- **Style** plugs in one look for all your pictures.
- \`{{season}}\` in the prompt makes an inlet. **Fields and layout…**, under Look in the menu, puts a control for it on the card.
- Its picture can go into a **Semantic** card or another Picture card.
- Behind the settings button: shape, detail and who makes it, also a computer lent to you. The clock has its last 20 pictures.`,
  shot: `Add pictures of who and what is in the clip, say what happens, and press **Make**. Its figure is about what the clip costs.
- Tap a picture to put its tag in the prompt, so Google knows which one you mean.
- Behind the settings button: length, shape, your limit a day, and **Pictures are**, to have the clip start and end with yours instead.
- Words and pictures from a cord are offered: tap to use them. A cord never makes a clip.
- An AI you’ve connected can fill in a card it added. It presses **Make** only while you let it, up to an amount.
- **Look again** fetches a clip that got lost, for free.
- Google makes it, with your own key, and keeps a copy for a while.`,
  places: `Draw boxes to say what goes where in a picture, then plug its **pictures and boxes** into a **Picture** card.
- Drag to draw a box, and write what goes there. Drag a box to move it, or a corner to size it.
- On a picture plugged in, a box can **stay**, move, or be **taken out**. What stays may still shift a little, more so with other boxes on it.
- With up to 6 pictures, a box can take its thing from one. **Behind**, in the settings, is the one you draw on.
- A maker that can’t take boxes gets them in words, and may place things less exactly.
- Its **words** go to any card that reads text.
- Very small boxes are often left out.`,
  style: `Say how your pictures should look, add up to 12 pictures to go by, and plug its **style** into each Picture or Semantic card that should follow it.
- **Look** goes in front of what a picture shows. Leave people, things and places out of it.
- OpenAI and Google also get the first 3 pictures, and a Semantic card all of them.
- A model on your computer may get only the words. Each card says what’s left out.
- **Pictures** gives them all by one cord, to work from: to a Picture card up to 6, to a Semantic or Video card each one.
- Words plugged into it are offered, and change nothing until you take them.
- AIs you’ve connected can read its words. A change makes nothing again by itself.`,
  ask: `Put it in a chain where you want to look first. What arrives waits here, for days if need be.
- **Yes** sends it on, and the pencil lets you change it before that. **No** ends the chain.`,
  route: `Sends what comes in out by one way only.
- Each line holds words to look for, and the first line that fits wins. What fits none goes out by the last way.
- Set to **AI decides** or **Decision model**, an AI picks the line that answers your question, which is one AI run. A question alone is a yes or no.
- **Choice** gives the line it picked. Lines after the fifth have only that.
- A decision model says how **Sure** it is, as a number. To check unclear ones again, plug another Switch or an **Ask me first** card into **Not sure**. With nothing there, they go out the last way.`,
  chain: `Runs the cards of another board, from its **In** card to its **Out** card, as if they were one card.
- To make one, choose “Fold this chain into one card” in the menu of a card in a chain.
- Open the chain’s board to change what’s inside.`,
  loop: `Repeats some cards, round after round, and says beforehand how many AI runs that can take at most.
- Plug **Round** into the first card of a round, and the last card’s answer back into **Result**. That answer is all the next round knows, so have it carry along what matters.
- **Start** allows that many runs and no more. When text arrives instead, it waits here for your yes. **Stop** keeps its place, so it can go on.
- Text into **Enough** ends it early. While text comes into **Wait**, the next round doesn’t start. A card plugged into **Prompt** can write a better prompt for the next round.
- **Done** gives out the last result.`,
  enter: `Where a chain starts on its own board: what goes into the Chain card comes out here. Type some text and press play to try the chain.`,
  leave: `Where a chain ends on its own board: what reaches this card comes out of the Chain card.`,
  button: `Press it to set off what it’s plugged into, like a **Semantic** card’s Run or **Capture**’s Freeze.`,
  timer: `Goes off every so many minutes, or once a day at the hour you set. Turn it on with the power button.
- It keeps going with the page closed.
- “If it’s still running” says what happens when the last run isn’t over.`,
  arrival: `Plug an app into it (Invento, the garden, to-do or Notes), choose what to wait for, and turn it on.
- It gives out what arrived as text, and sets off the cards after it. Things that arrive together make one run.`,
  spot: `Plug video in, choose what to look for, and turn it on.
- It goes off when that thing appears, and again only after it was gone for five seconds.
- The pictures stay in this browser. It looks only while the page is open and in view.`,
  listen: `Plug in a **Mic** and turn it on. What’s said comes out as text, and a chain starts about two seconds after you stop.
- Speech becomes text on this device. That needs a recent Chrome on a computer.`,
  hook: `Turn it on, copy its address, and send text there with POST to start a chain from outside Hetu.
- Whoever has the address can use it. **New address** replaces it, and turning the card off closes it.`,
  job: `Claude Code on your computer works on a card until a goal is reached, a run each time something sets this off.
- Write the **goal**, choose the card and how many **runs** it may use, and press **Start** once.
- Plug a Timer, If, Loop or Button into **Run**. Text that comes along isn’t passed on.
- A change waits for **Use it**, here and on that card. The next run begins after your answer.
- It ends when the goal is reached, the runs are used, three tries fail, or two runs suggest nothing.
- If the job or its cords change, press **Start** again.
- With your computer off it waits. It never moves to another AI.`,
  send: `Sends the text plugged into it to an address outside Hetu, such as a Slack or Discord webhook. Paste the address, and press **Send** or plug in a trigger.
- It asks you before it first sends, and again when the address or what leads to it changes.
- **Sent** gives out the text once the other side took it. **Failed** says what went wrong.
- It works with the page closed, at most 10 times a minute.`,
  source: `Watches a GitHub repo. Type its name as owner/name, then plug a **Timer** into **Check** and turn that on. It looks with the page closed too.
- When nothing changed, nothing after it runs.
- **Data** is everything as it is now, for a custom card. **News** is only what changed, in words, for a note, a **Semantic** card or **Send webhook**.
- A private repo needs a GitHub token in Settings, API keys, that may read “Contents”, “Pull requests” and “Actions”.
- To hear at once, plug a **Webhook** card’s trigger into **Check** too, and give its address to the repo on GitHub.`,
  usage: `Watches what your AI cards use against a limit you set, on this board or on all of them.
- When the limit is reached it sets off what it’s plugged into. It warns, and doesn’t stop anything itself.
- **Level** is how near it is: 1 is the limit.
- **Cost** is an estimate of what your API keys are charged for. Tokens your subscription includes, and those of models on your own computer, aren’t in it. **Tokens** counts them all.`,
  key: `Stands for an API key you saved, in the Hetu menu under API keys. Plug it into the cards that may use that key; the key itself never leaves Hetu’s server.
- **Pause** stops every card plugged in here.
- **Only where plugged in** keeps the key from every other card, on all boards.
- A custom card whose code isn’t yours waits for **Allow** here, and again when its code changes.`,
  feedback: `What people sent about Hetu, for its owner. Plug it into an **Event trigger** to start something when a ticket is new.`,
  ais: `Shows what the AIs you connected do in Hetu, as it happens. Gold means one waits for your yes.
- The settings button lists each AI, to pause it, name it or limit its calls an hour. A pause covers reading too, but doesn’t stop a chain that’s already running. An AI that’s removed and connected again comes back without these.
- Plug **Call**, **Each call**, **Waits** or **Busy** into other cards. It sets them off at most once a minute.
- What would run an AI, send something out or change rows asks you here first, each time, since an AI could start it just by calling a tool.
- It keeps the newest calls only, and none of what was said.`,
  guide: `A few short pages on how a board works. The arrows turn them. If it’s gone, **Show the guide** in the Hetu menu brings it back, with a board to try things on.`,
  step: `One step of how agents carry out your work orders. It belongs on the board **How agents work**, which you open from the list of connected AIs.
- What you write here is the agent’s instructions for this step. Edits apply to new jobs.
- Connect **Next** to the next step, and **On failure** to the step to return to. Agents don’t get a card that isn’t connected.
- Only you can change these cards. No step can give a permission.`,
  told: `What the agent of a board is told, for the board’s own **Chat**. It belongs on the board **How agents work**. Plug an instruction’s **Told** into **A board’s agent**, which shows the very text. The next message goes by it. Plugged into **Every AI I connect**, it goes to the AIs you connected, as they connect. Only you can change these cards, and none of them can give a permission. Don’t write a secret in them.`,
  terms: `What Hetu does with your data, in short. The two rows open the whole privacy notice and the user agreement. They’re also in Settings, under **Privacy**.`,
  file: `Shows one file, such as a 3D model, a PDF, a table or a picture. Drop it on the board, or on a card to plug it in.
- Short sounds, Pd patches and text open in their own cards. **Open with** in the menu changes that, or **Files** in Settings.
- Drag a 3D model to turn it.
- Its sockets give out the **Text**, **Picture**, **Video** or **Sound** in it, and the **File** itself.
- Drop a newer file on **Content version history**, or bring an older one back. **Share** hands it to another app.
- **Open in a program** uses Blender, Preview or a slicer on your Mac, through the Hetu app. Tap it when grey to see why. It also **renders** a .blend.
- The file stays in a note when the card goes.`,
  repo: `Type a GitHub repo’s name, look at what’s in it, and make a board of its parts.`,
  part: `One part of a map, such as a repo’s. Its cords show what uses what, and nothing runs through them.
- **Look inside** goes into its files, then a file’s functions, then a function’s steps. The trail at the top or Escape leads back out.
- The code button opens the real code. A file that can stand alone also runs there.`,
  records: `Rows and columns kept in Hetu. Type in a cell to change it; columns are behind the settings button.
- **Rows** gives a custom card all rows as data. **Table** gives a note or a Semantic card a table to read.
- A custom card can change the rows through **Edits**.
- **Newest first** shows the last rows on top. What goes out by the cords keeps its order.
- Before a new version of a card made by an AI may change the rows, a copy is kept. **Name and columns** puts it back.
- Deleted rows can be brought back with undo.`,
  item: `One item from Invento, as it is there now. Make it wider to see the notes too.
- Change it in Invento: the arrow opens it there, and the card follows within a minute or so.
- Plug it into a note or a **Semantic** card to give that the item’s name, amount, box, tags and notes.`,
  items: `Items from Invento in one list. The button with the sliders chooses the box, the tags and which items.
- With “Add new items by themselves” on, whatever you put in that box later joins the list.
- Plug it into a **Semantic** card to ask something about all of them.`,
  system: `Hetu itself, as a card: the mods in use here, how your server is doing, the computers paired with Hetu, the agents you trust, or what your cards turn into what. It stays up to date.
- The gear in the bar opens the same page of Settings, where there is one.
- Only you see what it says, and agents can’t read it. Only **Mappings** has a socket.
- **Mappings** goes by the sockets of your custom cards. **List** gives a table with the names of those on all boards. Only you can plug it in.
- Agents can’t read what your own cards save on the **System** board either, until you move them off it.
- **Trusted agents** works only on that board.
- Right-click any card to pin it to Hetu’s bar.`,
  entry: `One thing Hetu knows: a herb, a formula, a thought or a box, with what mentions it.
- It comes from pressing a marked word in a note.
- Press a mention to go to it. The arrow opens the thing in its own app.`,
  invites: `Who invited whom, back to you. Only you can see it.
- Press someone to see the way from you to them, which apps they’re in, and since when. The arrow keys go from one to the next.
- A filled dot may invite others.
- The handshake shows who vouches for whom, as arrows. People ask and agree in Settings, under **Vouching**, and it opens nothing for anyone.
- The arrow in the bar opens the account page, where you invite people or cut someone off.`,
  ...APPS,
  inventory: `Your own boxes and items, kept by Hetu. Only you can see them, and they have nothing to do with the Invento app.
- Four cards show it: **Boxes**, **My items**, **One item** and **Add an item**. Closing one loses nothing.
- Pick a box and its items show. Pick an item and it opens. The cords say which card follows which.
- To add one, take a photo or drop some in, give it tags, and press **Add**. A name can stay empty: it’s then called by its tags.
- Everything on **One item** saves as you type. Pieces down to 0 ask whether to remove it.
- Removing a box keeps what’s in it. A removed box or item can be put back from the card you removed it on.`,
  tasks: `The to-do app’s tasks. What you change here changes there, and the other way round.
- Type a task with its details in one line: **Wash the car sat 3pm #Home @errand p2**. A new # name makes a list.
- The box ticks a task off. It stays a few seconds, crossed out, so press the box again if it was a slip. One that repeats then moves to its next date. Press a task’s words to open it.
- Undo in the bar takes back what you did on this card.
- With no connection your changes wait here, and are saved when it’s back.
- Reminders come from the to-do app, on the devices where you turned them on.`,
  thoughts: `Your thought garden, as a tree. What you change here changes there, and the other way round.
- Type to find a thought. Enter opens the first one found, or plants a new one when there’s none.
- Press a thought to change it, move it or say which items it’s about. Those items’ cards then list it.
- Whose words: a heart is your view, a book is a source, a spark is Claude.
- The box says you checked it. Your own views have none. When Claude changes the words, it’s empty again.
- The pin puts a thought on the board as its own card.
- With no connection your changes wait here.`,
  thought: `One thought from your garden. It’s the same thought there, in the Garden card and here.
- The pencil opens it in a Garden card, to change it.
- The box says you checked it.`,
  folder: `Several cards stacked into one. The stack button on its bar opens it, and stacks them again.
- Its sockets are those of the cards inside.
- With a webcam, a mic, a timer or the like inside, a button on its bar starts and stops them. A red dot: a camera, a screen or a mic is on.
- Open, drag a card in or out. “Choose what shows…” in its menu puts any of its cards, sliders, buttons and text fields on it for when it’s closed.`,
};
/** A kind of card by the names an agent may know it by. */
const ALSO = {
  desk_event: 'happen',
  desk_action: 'act',
  real_light: 'homelight',
  website: 'site',
  invite_page: 'flyer',
  webcam: 'camera',
  semantic: 'ai',
  claude: 'ai',
  stack: 'folder',
  switch: 'route',
  if: 'route',
  webhook: 'hook',
  send_webhook: 'send',
  api_call: 'api',
  ...{ github: 'source', web_page: 'source', web_search: 'source' },
  event: 'arrival',
  event_trigger: 'arrival',
  look_for: 'spot',
  oscillator: 'osc',
  slow_wave: 'osc',
  envelope: 'env',
  sound_filter: 'tone',
  sampler: 'sample',
  in: 'enter',
  out: 'leave',
  picture: 'paint',
  picture_boxes: 'places',
  video: 'shot',
};
export const kindNamed = (name) => {
  const k = String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return Object.hasOwn(ALSO, k) ? ALSO[k] : k;
};
/** A folder that's a whole board (nest.js). */
const BOARD = `A whole board, as one card. Double-click its bar to go to the cards in it; the path at the top left leads out.
- It’s the same board wherever it’s used, so a change shows everywhere. Its menu can make this one a copy.
- Its sockets are those of the cards inside. “Choose what shows…” in its menu picks those, and which cards, sliders, buttons and text fields show on it.
- With a webcam, a mic, a timer or the like inside, a button on its bar starts and stops them.`;
/** How a pane's kind of card is used. */
export const howtoFor = (p) =>
  webHowto(p) || (p.app === 'folder' && p.board ? BOARD : HOWTOS[p.app === 'away' ? p.was : p.app]);
/** What was written for a custom card and not saved, while this page is open: an artifact's id → { text, was: the stamp of the words it started from }. */
const drafts = new Map();
export const hasHowto = (app) => Object.hasOwn(HOWTOS, app);

/**
 * A card's how-to, as a leaf of the card (leaf.js). h: { el, fill, icon, iconButton, kindMark }. p: its pane. title, theme: as on the desk. load(): a custom card's own, { text, stamp, given },
 * or { error }. save(text, was): keep a new one; answers { error } or what load() does. write: start by writing. closed(refocus): it was put away.
 * Answers { root, begin(): give it the keys, once it's on the page, close(refocus), leave(), unsaved() }, or { error }.
 */
export async function makeHowto(
  { el, fill, icon, iconButton, kindMark },
  { p, title, theme = '', load, save = null, write = false, closed },
) {
  // Everything is here before it opens, so it opens at its full height and stays where it is.
  const loaded = p.app === 'made' ? await load() : { text: howtoFor(p) };
  if (loaded.error) return loaded;
  let now = loaded,
    writing = null; // writing: saves what's in the field, while there is one
  const body = el('div', { class: 'howto-page', tabindex: '0' }),
    said = el('p', { class: 'card-said bad', role: 'status' });
  const sockets = (name, list) =>
    list.length
      ? [
          el('h3', {}, name),
          el(
            'ul',
            {},
            list.map((x) => {
              const more = x.about || (p.app === 'made' ? '' : x.label.split(': ')[1]);
              return el('li', {}, kindMark(x.type), el('span', {}, el('b', {}, shortOf(x, p)), more ? ` ${more}` : ''));
            }),
          ),
        ]
      : [];
  const pencil = save ? iconButton('pencil', 'Change it', () => edit()) : null;
  const { root, close, leave, unsaved } = makeLeaf(
    { el, iconButton },
    {
      kind: 'howto',
      title: [el('span', { class: 'badge' }, icon('book')), el('h2', {}, 'How to use it')],
      label: `How to use ${title}`,
      head: pencil,
      closed,
      unsaved: () =>
        writing && drafts.has(p.made)
          ? {
              title: 'Save how to use it?',
              text: 'What you wrote isn’t saved yet. If you close now, it’s gone.',
              go: () => writing(),
              drop: () => drafts.delete(p.made),
            }
          : null,
    },
    body,
    said,
  );
  root.style.setProperty('--theme', theme);
  function show() {
    writing = null;
    const { in: ins, out: outs } = portsOf(p),
      text = el('div', { class: 'notes-view' });
    text.append(render(now.text));
    body.style.height = '';
    fill(
      body,
      now.given ? el('p', { class: 'howto-from' }, 'These words came with a board from someone else.') : null,
      now.text ? text : el('p', { class: 'howto-from' }, 'It has none yet.'),
      ins.length || outs.length
        ? el('div', { class: 'howto-sockets' }, ...sockets('Goes in', ins), ...sockets('Comes out', outs))
        : null,
    );
    if (pencil) pencil.disabled = false;
  }
  function edit() {
    const area = el('textarea', {
      maxlength: MAX_HOWTO,
      'aria-label': 'How to use this card',
      placeholder: 'What to do first, then what isn’t plain to see. Markdown works.',
    });
    const had = drafts.get(p.made),
      was = had ? had.was : now.stamp;
    area.value = had ? had.text : now.text;
    pencil.disabled = true;
    said.textContent = '';
    area.addEventListener('input', () => {
      if (area.value === now.text) drafts.delete(p.made);
      else drafts.set(p.made, { text: area.value, was });
    });
    writing = async () => {
      keep.disabled = true;
      keep.setAttribute('aria-busy', 'true');
      said.textContent = '';
      const text = area.value,
        r = await save(text, was);
      keep.disabled = false;
      keep.removeAttribute('aria-busy');
      if (r.error) {
        said.textContent = r.error;
        return false;
      }
      now = r;
      if (area.value !== text) {
        drafts.set(p.made, { text: area.value, was: r.stamp });
        edit();
        return false;
      } // they wrote on meanwhile
      drafts.delete(p.made);
      show();
      pencil.focus({ preventScroll: true });
      return true;
    };
    const keep = el('button', { type: 'button', class: 'tour-main', onclick: () => writing() }, 'Save');
    body.style.height = `${Math.max(240, body.offsetHeight)}px`; // as high as it was, with room to write
    fill(
      body,
      el(
        'div',
        { class: 'card-root howto-write' },
        area,
        el(
          'div',
          { class: 'howto-keep' },
          el(
            'button',
            {
              type: 'button',
              class: 'tour-word',
              onclick: () => {
                drafts.delete(p.made);
                said.textContent = '';
                if (now.text) {
                  show();
                  pencil.focus({ preventScroll: true });
                } else close();
              },
            },
            'Cancel',
          ),
          keep,
        ),
      ),
    );
    area.focus({ preventScroll: true });
  }
  if (save && (drafts.has(p.made) || (write && !now.text))) edit();
  else show();
  return {
    root,
    close,
    leave,
    unsaved,
    begin: () => startIn(body.querySelector('textarea') || body, body),
  };
}
