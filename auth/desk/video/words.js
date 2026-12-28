// What a webcam, screen or file card says: its buttons, its notes, and what went wrong.
export const PROBLEMS = {
  NotAllowedError: 'The browser didn’t allow the camera. Allow it for this site, then try again.',
  NotFoundError: 'There’s no camera on this device.',
  NotReadableError: 'Another app is using the camera. Close it there, then try again.',
  OverconstrainedError: 'That camera isn’t here any more. Start again to use another.',
};
// What can start a chain, and what its button and its notes say.
export const SOURCES = {
  camera: {
    icon: 'camera',
    start: 'Start',
    startFar: 'Start the webcam',
    off: 'It runs in your browser. The picture goes only to the cards you plug it into, which can record it or send it on.',
    offFar: 'The webcam is off.',
    wait: 'Waiting for the camera…',
    gone: 'The camera was disconnected.',
    failed: 'The camera couldn’t start.',
  },
  screen: {
    icon: 'screen',
    start: 'Choose what to show',
    startFar: 'Choose a screen',
    off: 'A window, a tab or the whole screen. It stays in this browser.',
    offFar: 'No screen is shared.',
    wait: 'Waiting for you to choose…',
    gone: 'Sharing stopped.',
    failed: 'Nothing was chosen.',
  },
  media: {
    icon: 'folder',
    start: 'Choose a file',
    startFar: 'Choose a file',
    off: 'Drop in an image or a video, or choose one. It isn’t uploaded, so bring it again after a reload.',
    offFar: 'No file is chosen.',
    wait: 'Opening the file…',
    gone: '',
    failed: 'This browser can’t open that file.',
  },
};
