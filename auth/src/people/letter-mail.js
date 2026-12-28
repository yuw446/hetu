// The email that says visitors of a website wrote (cards/site-letters.js): how many and where, never what. Only for Fran, as warnings are, but counted apart
// from those, so that a busy website can't use them up. When to send one is up to site-letters.js.
export const makeLetterMail = ({ owner, base, put }) => {
  /** Whether this person could get one. */
  const reaches = (email) => !!owner && email === owner;
  /** Whether it's on its way. */
  function letters(email, site, n) {
    if (!reaches(email)) return false;
    put('letter', {
      email,
      subject: `${n === 1 ? '1 new message' : `${n} new messages`} on ${site}`,
      body: `${n === 1 ? 'A visitor' : 'Visitors'} wrote to you on your website ${site}. Read it behind the envelope on its Website card: ${base}\n\nYou can turn these emails off there too.\n`,
    });
    return true;
  }
  return { letters, reaches };
};
