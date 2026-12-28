// The page where a friend uses an invite code (src/people/codes-pages.js). A QR code brings the code after the #, which no server sees or
// writes down. It goes into the field, and out of the address.
const field = document.getElementById('code');
const said = location.hash.slice(1, 41);
if (said) {
  try {
    field.value = decodeURIComponent(said);
  } catch {}
  history.replaceState(null, '', location.pathname);
} else if (!field.value) field.focus();
