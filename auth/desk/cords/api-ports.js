// The sockets of an API call card (../cards/api-rules.js): an inlet for each placeholder in what it asks, and an outlet for each part of the answer that was taken out.
const word = (name) => (name.length > 8 ? `${name.slice(0, 7)}…` : name);

/** An inlet for each placeholder. where: said after its name. */
export const blankInlets = (blanks = [], where = '') =>
  blanks.map(({ port, name }) => ({
    name: port,
    type: 'text',
    label: `Placeholder in: fills “${name}”${where}`,
    short: word(name),
  }));

export const apiPorts = ({ blanks, picks = [] }) => ({
  in: [
    { name: 'run', type: 'trigger', label: 'Go in: asks the service, from a Timer, say', short: 'Go' },
    ...blankInlets(blanks),
  ],
  out: [
    ...picks.map(({ port, name }) => ({
      name: port,
      type: 'text',
      label: `“${name}” from the answer`,
      short: name,
      side: true, // on the card's right, beside its row (out-sides.js)
    })),
    { name: 'text', type: 'text', label: 'Answer out: all of it', short: 'Answer' },
    { name: 'failed', type: 'text', label: 'If it fails: what went wrong', short: 'Failed' },
  ],
});
