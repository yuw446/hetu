// The second container of compose.yaml: it holds the sign-ins of connected apps, such as Notion (auth/src/agents/app-apart-server.js), away from
// everything else. It has its own data, no port, and none of the settings but the address and the owner's name.
import path from 'node:path';
import { appsEnv, problemWithName } from './settings.js';
import { copyWithTexts } from './texts.js';

const APP = '/tmp/hetu',
  { HETU_DOMAIN = '', HETU_OWNER_NAME = '' } = process.env;
const problem = problemWithName({ HETU_DOMAIN, HETU_OWNER_NAME });
if (problem) {
  console.error(`${problem}. Fix it in .env, then start again.`);
  process.exit(1);
}
copyWithTexts(import.meta.dirname, APP, ['auth'], HETU_OWNER_NAME.trim(), HETU_DOMAIN.trim().toLowerCase());
const env = appsEnv(process.env, process.env.DATA_DIR || '/data');
process.execve(
  process.execPath,
  [
    process.execPath,
    '--max-old-space-size=80',
    '--disable-warning=ExperimentalWarning',
    path.join(APP, 'auth/src/agents/app-apart-server.js'),
  ],
  env,
);
