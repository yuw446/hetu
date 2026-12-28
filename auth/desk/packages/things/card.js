const $ = (id) => document.getElementById(id);
const say = (id, text) => { $(id).textContent = text || ''; $(id).title = text || ''; };
const num = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
const with_ = (n, unit) => (n === undefined ? '' : `${num(n)} ${unit}`);
const list = (...all) => all.filter(Boolean).join(' · ');
const oneLine = (text) => String(text || '').replace(/\s+/g, ' ').trim();
/** Calls show(item, facts) each time the item changes, and none() while there is none. The photo goes where `photo` is, when wanted(facts). */
function thing(show, none, wanted = () => true) {
  hetu.item((it) => {
    const here = it && !it.gone;
    document.body.classList.toggle('without', !here);
    if ($('photo')) hetu.photo(here && it.photo && wanted(it.facts) ? $('photo') : null);
    if ($('where')) say('where', here ? it.box || 'Not in a box' : '');
    hetu.name(it?.name || '');
    if (!here) { for (const p of document.querySelectorAll('.about .fact')) p.hidden = true; $('none').hidden = false; $('none').textContent = it?.gone ? 'This item isn’t in Invento any more. Choose another, with the box above or in the card’s menu.' : 'Choose the item this card stands for, with the box above or in the card’s menu.'; return none(); }
    for (const p of document.querySelectorAll('.about .fact')) p.hidden = false;
    $('none').hidden = true;
    return show(it, it.facts);
  });
}
