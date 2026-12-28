<!-- {"title":"Packages of cards","about":"One file that adds new types of card, some of which stand for a thing from Invento"} -->
A package adds types of card to a Hetu. It's one file, and only the person whose Hetu it is can add one: "Packages of cards" in the Hetu menu
shows what's in it first, code and all. An agent can write the file, but not add it.

A type is a custom card, made with the same parts and sealed in the same way, that says a few things more about itself. It's found under + by
its package's name. A package can't name a site or ask for a key, so its cards can't use `hetu.fetch`.

Real things comes with Hetu: a light bar, a power supply, a controller board, a material, a tool, and one for anything else.

## The file

It's JSON, with nothing in it that isn't here. A text of several lines is a list of its lines.

```json
{
  "format": "hetu-package", "version": 1,
  "name": "Kitchen things", "release": 1, "about": "Cards for what's in a kitchen", "by": "Mia",
  "types": [{
    "id": "jar", "name": "Jar", "about": "How full a jar is",
    "icon": "cup", "colour": "teal", "size": [312, 312],
    "inlets": [], "outlets": [{ "name": "level", "type": "number", "label": "Level" }],
    "item": true,
    "facts": [{ "name": "full", "label": "When full", "kind": "number", "unit": "g" }],
    "fits": ["spices"],
    "howto": ["Shows how full the jar is."],
    "code": ["<main class=\"card-root\">", "…", "</main>"]
  }]
}
```

- `version` is the format's, and `release` the package's own, a whole number. `by`, both `about`s of the file and `howto` may be left out.
- `id` is lowercase letters, digits and `-`, and different for each type. Icons and colours are those of `artifact_guide`. A side of
  `size` is 192 to 1,200.
- `item: true` means that a card stands for one item. Only then may it have `facts`, what it wants to know that Invento doesn't say, and
  `fits`, tags whose items are listed first. Neither gives it anything: a person chooses the item.
- A fact's `kind` is `number` (with a `unit` if it has one), `text` or `yes`. There are 12 at most, and 12 types.

A package never updates by itself. Another release is another package beside the first, also when it has the same name, since a file can say it's anything.

## What a card gets of its item

```js
hetu.item((item) => {
  if (!item) return empty();       // none chosen yet
  if (item.gone) return gone();    // no longer in Invento
  show(item.name, item.qty, item.box, item.tags, item.notes, item.facts.full);
  hetu.photo(item.photo ? document.getElementById('photo') : null);
});
```

- `facts` has only what was filled in, so look before you use one. Everything in an item is someone's text: put it in with `textContent`.
- It can't be changed from the card, and there's no price, address or other item in it.
- A card that was given an item once is private from then on: no agent can read it or look at it. What it
  gives out can still go along a cord, where the person plugs it in.
- An agent can't change the code of a type that takes an item, or plug such a card into another, also before it has one.
- A card is used without an item too. Say what to do: "Choose the item this card stands for, with the box above or in the card’s menu."
