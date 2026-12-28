// Builds the program: node pack.mjs [darwin|linux] [arm64|x64]. Its folder comes out in dist/. The fuses close the ways around args.js: running it as
// plain Node, NODE_OPTIONS, the inspector, and code from outside its archive. Setting them breaks a Mac program's signature. Built on a Mac it's signed
// again here. Built elsewhere, it's signed on the Mac before it's opened: codesign --force --deep --sign - "Hetu Room.app"
import { packager } from '@electron/packager';
import { flipFuses, FuseV1Options as F, FuseVersion } from '@electron/fuses';
import path from 'node:path';
const here = import.meta.dirname,
  [platform = process.platform, arch = process.arch] = process.argv.slice(2);
const [dir] = await packager({
  dir: here,
  out: path.join(here, 'dist'),
  overwrite: true,
  platform,
  arch,
  name: 'Hetu Room',
  executableName: platform === 'linux' ? 'hetu-room' : undefined,
  appBundleId: 'test.home.hetu.room',
  asar: true,
  prune: true,
  ignore: [/^\/(try|dist|README\.md|pack\.mjs)($|\/)/, /^\/node_modules\/three\/(examples|src)($|\/)/],
});
const file =
  platform === 'darwin'
    ? path.join(dir, 'Hetu Room.app')
    : path.join(dir, platform === 'win32' ? 'Hetu Room.exe' : 'hetu-room');
await flipFuses(file, {
  version: FuseVersion.V1,
  resetAdHocDarwinSignature: platform === 'darwin' && process.platform === 'darwin',
  [F.RunAsNode]: false,
  [F.EnableCookieEncryption]: true,
  [F.EnableNodeOptionsEnvironmentVariable]: false,
  [F.EnableNodeCliInspectArguments]: false,
  [F.EnableEmbeddedAsarIntegrityValidation]: true,
  [F.OnlyLoadAppFromAsar]: true,
});
console.log(dir);
