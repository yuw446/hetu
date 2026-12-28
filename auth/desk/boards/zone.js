/** Whether this is a time zone that the browser or the server knows, by its name (Europe/Berlin). */
export const zone = (tz) => {
  try {
    return typeof tz === 'string' && tz.length < 60 && !!new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    return false;
  }
};
