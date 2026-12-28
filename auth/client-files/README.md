# The client's downloads

Settings offers five files: a `.dmg` for the Mac, an app for Windows, and a program for a terminal each for Windows, Linux and Linux on ARM. They're built from
`../client-go`, `../client-mac` and `../client-front`, and are too big to keep every version of. So `main` holds only their hashes, in `BUILT.json`, and the
files themselves are on the branch `client-files`, which always has one commit. `../../selfhost/client-files.sh` fetches it, and
Hetu offers a file only if its hash is the one in `BUILT.json`.

After changing the client:

1. `./build.sh`, and commit `BUILT.json` and `VERSION`. A test fails until then.
2. Try the files.
3. Put the files on the branch `client-files`, as its only commit, before the change is on `main`.

## Updates

The apps for the Mac and Windows can put a newer one in their place when someone presses Update in the menu. They don't trust Hetu's server with that: they take only
a file that was signed with a key the server doesn't have. The Windows app can do it from 0.15.25 on, once it's installed: up to then, and in a copy that was only run, the person
opens the new file, which takes the old one's place after a yes and closes it first, if it runs. The programs for a terminal have no updates.

An update waits while something runs that it would break off, such as an answer, and says what (`underWay` in `../client-front/busy.go`).
A file that is open in a program doesn't hold it up: the app asks “Update anyway?”, and its saves go on with the new version.
Quit in the menu asks first for the same reasons, and quits when told to. What gets a new way to be busy belongs in that list too.

- On every push to `main`, GitHub looks whether the apps in `BUILT.json` are signed. If not, one job builds them from `main`, and
  a second one, which has the key, signs each if that gave the very same file (`signed.sh`, `sign.js`). The signatures go to `client-files`, as `UPDATE.json` for the Mac
  and `UPDATE-windows.json`. Each text names its system, so neither app takes the other's, and one that fails doesn't hold up the other.
- So the build has to give the same file everywhere. It does with the same Go (`toolchain` in `go.mod`), `rcodesign` 0.29.0 and `pycdlib` 1.23.0. When one of
  them changes here, change it in `.github/workflows/deploy.yml` too.
- If the two files differ, the job fails and says so. Hetu is deployed all the same, and the menu sends people to Settings, as before.

The Mac app unpacks the image itself (`../client-mac/unpack.go`), because macOS's own command for it failed on a Mac. It reads only what `dmg.py` writes, so change the two together:
`../client-mac/testdata/small.dmg` is a small image made by `dmg.py`, for the tests. If a step fails, the app says which, and opens the checked image for the person to drag over.

The Windows app is one file. It steps aside under another name, which Windows allows while it runs, and the new one takes its place (`../client-front/win/update.go`). If the new one doesn't
say within two minutes that it runs, the old one goes back. It has no certificate, so a virus scanner may hold the new one back; the app says so, and works around nothing.
If the PC loses power between the two renames, the app doesn't open any more: installing it by hand puts that right, and the pairing is still there. `../client-front/win/stamp.js` writes the version
into the program, which is compared before signing and before the swap.

**The keys.** `../client-go/update-keys.txt` has two public ones. The private half of the first is the repository secret `HETU_UPDATE_KEY`; the second's is only in
Fran's password manager. Anyone who can push to this repository could use the first one, so replace it at any doubt. To make them, on Fran's Mac:

```bash
(umask 077; d=$(mktemp -d) && for n in 1 2; do openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt -out "$d/$n.pem"; openssl pkey -in "$d/$n.pem" -pubout -outform DER | openssl base64 -A; echo; done && gh secret set HETU_UPDATE_KEY < "$d/1.pem" && rm "$d/1.pem" && mv "$d/2.pem" ~/hetu-second-update-key.pem)
```

It prints the two public halves, which go into `update-keys.txt`. The private ones are never shown. The second is in the home folder, which iCloud doesn't copy: add that file to the
password manager as an attachment, then `rm ~/hetu-second-update-key.pem`.

**If the first key is lost or stolen:** make two new ones with the command above, and put both in `update-keys.txt` in place of the old two. Build and publish that version, which the command has
already given GitHub the new key for, and sign this one update, for each system, on Fran's Mac with the old second key, which never goes to GitHub:
`UPDATE_KEY="$(cat <the file>)" node sign.js <mac-arm64 or windows-x64> <sha256> <file> --by-the-old-spare`, then put `UPDATE.json` and `UPDATE-windows.json` on `client-files`. An app that takes it
stops accepting the lost key once the new version runs, and the next updates are signed by GitHub again.

## What it carries

The Mac app also carries Hetu's own code, for opening boards offline. The test doesn't watch that, or every change to a card would need
a new app: the app has the code of the day it was built. So raise the version in `../client-go/VERSION` and build it again when something offline needs
it, and always after a security fix in `../src`, `../desk` or `../home`: Hetu gets such a fix with a deploy, and the apps don't. The
menu says when a newer version is out.

Anyone may download the app, so that code goes in without Fran's name, addresses and what else is private. `../client-mac/plain.js` changes it by the rules of the
public copy (`deploy/public`: `rules.js`, `edits.js` and `neutral.js`), and the build stops when anything is left, in the four programs too. Only the client itself
keeps Hetu's own address. `auth/test/system/plain.test.js` finds such a word before a build does. `BUILT.json` has a hash of the rules, so a change to them needs a new build.
When the rules are missing, the build and the test fail; only in the public copy, known by having no `.github` either, is the step left out.
To see what the app will say, look into its `Contents/Resources/hetu`, not into this repository.
