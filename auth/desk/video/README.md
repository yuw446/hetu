# Video

Live pictures and what changes them. File names count from `auth/`.

Live video (`desk/video/video.js`, drawn by `desk/video/gpu.js`): a Webcam card gives out video, and a Filter card takes video in, shows
it filtered and gives it out, so filters chain. It runs on the graphics card in the browser, and nothing is
sent anywhere. A Capture card turns the stream into a still: Freeze, or a trigger, holds a picture, which goes out of
its picture outlet (with nothing frozen, the picture as it is then does). `video.stillOf(id)` answers it as a canvas. A
frozen picture is kept in the page only, so a reload lets it go. Download saves the picture to the device (PNG), and
Record a recording (MP4, or WebM where the browser can't); a recording ends, saved, when its camera or card goes.
A picture is drawn only where someone sees it: a card that's collapsed, in a closed stack, scrolled away or a shape from far draws
nothing, a webcam's own picture rests, and so do the filters nothing asks for. The camera itself goes on. What a card further down needs still
runs, unseen: a recording, a custom card, Look for, Lights while it holds real lamps, and Trails before a Capture that feeds a card. A custom card out of sight is
given no frames to draw by itself (`rest`; Chrome does that anyway, Safari doesn't); while its video is needed, the desk asks it for each picture (`nudge`), about 30 a second.
A website's message box is `desk/cards/letters.js` on its Website card, `src/cards/site-letters.js` on the server and `src/site/letter.html` in a frame on the page. What visitors
write is a stranger's words: only that card shows them, and nothing else may read them.
A File card gives out what it shows (`desk/cards/file-gives.js`): an image or a video as video and as a still, a video's or an audio file's sound. The element on
the card is the source, so a video goes on only while it plays there, and `stillOf` answers a promise for one, since its picture may still be coming.
A camera starts only when Start is pressed, and stops when its card is closed or the board is left. The board saves a filter's kind and amount; which camera a card uses stays on that device. The Filter card’s own code is open (`desk/basics/filter.html`,
`desk/basics/README.md`), and `desk/video/filter-card.js` ties it to the rest. A new filter is one entry there, in `EFFECTS`, and its name in `FILTERS` (`desk/video/filters.js`).
