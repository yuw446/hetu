// What board_set_card takes for a custom card: other values on screens of one shape (auth/src/custom/shape-tools.js does it). And for a Website card: when its
// page asks before a link opens (site-tools.js there).
export const SCREEN_VALUES = {
  screen: {
    type: 'string',
    description:
      "For a custom card: the shape of screen that values is for, one of the Website card's shapes in board_get: upright, or a ratio like 3:4. Not wide",
  },
  values: {
    type: 'object',
    description:
      'For a custom card, with screen: { setting: value }, by the names the card saves them under, like { "focus": 0.42 }. null: the same as Wide again. Only settings that are a number, true or false, or a short text',
  },
  leaving: {
    type: 'string',
    enum: ['never', 'away', 'all'],
    description:
      'For a website card: when its page asks a visitor before a link opens. away: before other sites (the start), all: before every link, never. Links open in a new tab anyway. It gets online when Fran presses Update',
  },
};
