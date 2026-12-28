// What `npm run lint` looks for: slips that break the code when it runs, such as a name that isn't defined. How code is laid out isn't its business.
// A file that's given a name from outside, such as a card's code or a page the server fills in, says so at its top: /* global hetu */
import js from '@eslint/js';
import globals from 'globals';

export default [
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  // Other people's code, as it came.
  { ignores: ['**/libs/**', '**/node_modules/**', '**/data/**', 'auth/desk/pd/**'] },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      ...js.configs.recommended.rules,
      'no-control-regex': 'off', // cleaning text needs them
      'no-empty': 'off', // `catch {}`: what fails there is meant to be let go
      'no-unexpected-multiline': 'off', // Prettier lays out the lines
      'no-misleading-character-class': 'off',
      'no-regex-spaces': 'off',
      'no-useless-escape': 'off', // they work as they are
      'no-unused-vars': [
        'error',
        {
          args: 'none',
          caughtErrors: 'none',
          ignoreRestSiblings: true,
          destructuredArrayIgnorePattern: '.',
          varsIgnorePattern: '^_',
        },
      ],
    },
  },
  // Left as they are: a change here is a new page for every website, a new package, or a new build of a program.
  {
    files: ['auth/src/site/page.js', 'auth/desk/packages/**', 'auth/client-room/**'],
    rules: { 'no-unused-vars': 'off' },
  },
  { files: ['**/*worklet*.js'], languageOptions: { globals: globals.audioWorklet } },
  { files: ['auth/desk/packages/**/card.js'], languageOptions: { globals: { hetu: 'readonly' } } },
];
