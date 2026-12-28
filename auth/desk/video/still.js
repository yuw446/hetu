// A still picture from an image or a video, for the cards that work on one (video.js, cards/file-gives.js).

export const MAX_SIDE = 1920; // a bigger picture is made smaller on its way in
/** How big a picture goes on: never larger than it is. */
export const fitted = (w, h) => {
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
};
/** A new canvas with this image or video on it, w × h being its own size. What's see-through in it is white. */
export function stillFrom(source, width, height) {
  const { w, h } = fitted(width, height),
    canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, w, h);
  c.drawImage(source, 0, 0, w, h);
  return canvas;
}
