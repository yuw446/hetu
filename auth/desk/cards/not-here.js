// Cards that the + panel leaves out, by where the boards are.

/** Cards that ask the server for more than Work answers so far (IN_WORK in src/people/profiles.js). */
export const NOT_IN_WORK = new Set(['records', 'browser', 'pd', 'lights', 'homelight', 'site']);
/** Cards of a chain that need a Hetu with an account, for boards that are only on this computer (home.mine). */
export const NOT_AT_HOME = new Set(['paint', 'arrival', 'hook', 'send', 'api', 'job']);
