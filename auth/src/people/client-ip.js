/** The visitor's address: the last X-Forwarded-For entry (the one nginx added), else the connection's. */
export const clientIp = (req) => {
  const xff = String(req?.headers?.['x-forwarded-for'] || '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return xff.length ? xff[xff.length - 1] : String(req?.socket?.remoteAddress || '?');
};
