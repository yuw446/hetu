// The steps of a run in a Work chat (src/agents/run-steps.js), in words: for the chat (talk-steps.js) and for the bar that says what the agents are doing (doing-bar.js).

/** Each kind of step: its icon, what it's called while it goes on, and once it's over. of: another card's name goes after it. */
export const KINDS = {
  think: ['bulb', 'Thinking', 'Thought'],
  read: ['code', 'Reading the card', 'Read the card'],
  older: ['history', 'Reading what the card had before', 'Read what the card had before'],
  near: ['eye', 'Reading', 'Read'],
  slow: ['gauge', 'Looking at when the board ran slow', 'Looked at when the board ran slow'],
  all: ['board', 'Reading the board', 'Read the board'],
  web: ['globe', 'Looking at the website', 'Looked at the website'],
  far: ['board', 'Reading the board', 'Read the board'],
  board: ['cord', 'Suggesting changes to the board', 'Suggested changes to the board'],
  docs: ['book', 'Reading how cards are made', 'Read how cards are made'],
  code: ['code', 'Reading Hetu’s code', 'Read Hetu’s code'],
  values: ['cord', 'Looking at what the cords carry', 'Looked at what the cords carry'],
  files: ['clip', 'Looking at your files', 'Looked at your files'],
  test: ['play', 'Testing a change', 'Tested a change'],
  suggest: ['pencil', 'Suggesting a change', 'Suggested a change'],
  plan: ['board', 'Writing a plan', 'Left a plan'],
  note: ['next', 'Leaving a note', 'Left a note for the next agent'],
  offer: ['check', 'Thinking of the next step', 'Offered the next step'],
  lacks: ['flag', 'Passing on what Hetu lacks', 'Passed on what Hetu lacks'],
  words: ['pencil', 'Suggesting a change to a note', 'Suggested a change to a note'],
  move: ['enter', 'Moving the work to', 'Moved the work to'],
};
