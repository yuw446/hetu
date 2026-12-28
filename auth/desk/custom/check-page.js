// The confirm page (confirmPage in src/people/core.js), for what's pressed outside the desk: inviting someone, connecting an AI. What they
// sent waits on the server, and goes on once they've passed.
import { usePasskey, passkeyHere } from '../settings/check.js';

const form = document.getElementById('go'),
  button = form.querySelector('button'),
  problem = document.getElementById('problem');
button.textContent = passkeyHere();
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  button.disabled = true;
  problem.hidden = true;
  const no = await usePasskey(form.dataset.step, form.dataset.of);
  if (!no) return form.submit();
  button.disabled = false;
  problem.textContent = no;
  problem.hidden = false;
});
