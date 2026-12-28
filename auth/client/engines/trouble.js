/** A failure in words for the card. offline: nothing was asked, so it doesn't count as a run. Any other error stays on this computer. */
export class Trouble extends Error {
  constructor(message, offline = false) {
    super(message);
    this.offline = offline;
  }
}
