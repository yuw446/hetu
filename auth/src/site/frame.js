/* Goes ahead of all else into each card's own frame on a board's website (board.js). The frame's sandbox opens no window and sends no form, and the page lets it
   go to no address. So a link in a card does nothing, rather than leaving an empty card, and a form's button still tells the card's own code. */
addEventListener('click', (e) => {
  const at = e.target.closest?.('a[href], button, input');
  if (!at || e.defaultPrevented) return;
  if (at.matches('a')) {
    if (!at.getAttribute('href').startsWith('#')) e.preventDefault();
    return;
  }
  if (
    !at.form ||
    at.disabled ||
    !['submit', 'image'].includes(at.type) ||
    !(at.formNoValidate || at.form.noValidate || at.form.reportValidity())
  )
    return;
  at.form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: at }));
});
