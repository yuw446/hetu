/** All that a custom card's maker says of one of its ports, and nothing that Hetu works out: for a file, a package or an agent. */
export const portSays = ({ name, type, label, about, kind, forms, takes, opens, from, to, schema }) => ({
  name,
  type,
  label,
  ...(about ? { about } : {}),
  ...(kind ? { kind } : {}),
  ...(forms ? { forms } : {}),
  ...(takes ? { takes } : {}),
  ...(opens ? { opens } : {}),
  ...(to === undefined ? {} : { from, to }),
  ...(schema ? { schema } : {}),
});
