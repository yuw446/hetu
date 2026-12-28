# A Hetu of one's own

The whole of Hetu in one container, with its data in one volume. A small second one holds the sign-ins of apps you connect, and Caddy in front gets the https certificate.

There are two ways to have one:

- **At home**, on your own computer, with one command and nothing to set up first. Only that computer reaches it.
- **[On a server](#on-a-server)**, for all your devices, for Claude in the browser and for other people. It takes a domain name and a Google sign-in of your own.

## At home

You need git and [Docker](https://docs.docker.com/get-started/get-docker/), version 28 or newer (older ones can let others on your network in), started, with 2 GB of memory for it. On Windows, run this inside WSL.

```bash
git clone https://github.com/yuw446/hetu hetu && sh hetu/selfhost/home.sh
```

It asks what Hetu should call you, makes Hetu, which takes a few minutes the first time, and prints a link. The link opens Hetu signed in as you. It works once, for 15 minutes.
After that, `http://localhost:8800` is enough in the same browser. `sh home.sh` starts Hetu again and gives a new link, and it changes nothing that's there.

- **Risky steps**, such as connecting an AI, ask for a new code from `sh home.sh` until you add a passkey in Settings.
- **Claude Code** on the same computer: `claude mcp add --transport http hetu http://localhost:8800/mcp`. Claude in the browser can't reach your computer, so that takes a server.
- **Stop, back up, update:** `sh home.sh stop`, `sh home.sh backup` and `sh home.sh update`. [Update](#update) and [Backups](#backups) say what those do.
- **Another port or name:** change `.env.home`, then run `sh home.sh` again.
- **Other people** can't sign in here, so the invitations on `/account` are of no use, and neither is `HETU_PEOPLE`.
- **Every program of yours on this computer** can ask Docker for a code, as it can read your other files. Other computers can't open Hetu.
- **Another project on `localhost`**, on any port, gets Hetu's sign-in from a browser that is signed in, and could use Hetu as you. So before you open a project you don't trust there, sign out of
  Hetu, or use another browser for one of the two.

### From home to a server

Boards belong to the address in `HETU_OWNER`, which is `me@hetu.home` here. If you may move to a server later, start with your Google address, and your boards go along:

```bash
HETU_OWNER=ada@example.com sh hetu/selfhost/home.sh
```

Then `sh home.sh backup`, install on the server with the same `HETU_OWNER`, and restore the backup there before you open it ("Backups"). Passkeys belong to an address, so add new ones there.

## On a server

What it needs:

- A server with git and [Docker](https://docs.docker.com/engine/install/) and its compose plugin, 2 GB of memory (all of it together used about 230 MB here, with
  one person on it) and ports 80 and 443 open, also in the firewall that some hosts have in their own control panel.
- A domain name.
- A Google account.
- For AI cards, an API key of your own (Settings, API keys) or a model on your own computer. Everything else works without one.

### Install

1. Point a name, like `hetu.example.com`, to the server (an `A` record). Do this first: the certificate needs it. `dig +short hetu.example.com` shows the server's address once it's there.
2. Get a Google sign-in (below).
3. On the server:

```bash
git clone https://github.com/yuw446/hetu hetu && cd hetu/selfhost
sh update.sh check                        # says which release this is, and whether its signature is right
cp .env.example .env && chmod 600 .env    # then fill in the first five lines
sh client-files.sh                        # the downloads for "Add a computer", about 90 MB. Hetu works without them
docker compose up -d --build --wait       # a minute or two the first time
```

4. Open `https://hetu.example.com` and sign in with the owner's Google account. There's no other first account to make: `HETU_OWNER` is the owner.
   Anyone else sees “This Google account isn’t allowed here” until their address is in `HETU_PEOPLE` or you invite them on `/account`.
5. For Claude: Settings → Connectors → Add custom connector → `https://hetu.example.com/mcp`.

After a change in `.env`, run `docker compose up -d` again.

#### If it doesn't open

| What you see | What to look at |
|---|---|
| `docker compose` says a variable is missing | That line in `.env` is empty |
| Hetu keeps restarting | `docker compose logs --tail 20 hetu` names the setting that's wrong |
| The browser says the connection isn't safe, or nothing answers | `docker compose logs --tail 20 caddy`: the name doesn't point here yet, or port 80 or 443 is closed. Caddy tries again by itself |
| `port is already allocated` | Something else answers on port 80 or 443: "Beside other sites", below |
| Google says `redirect_uri_mismatch` | The redirect URI in the Google client isn't exactly `https://<your address>/auth/google/callback` |
| “Google did not confirm the sign-in” | The client ID and the secret aren't from the same Google client, or the secret was cut short |

**The Mac app and the client** start from the address of Hetu's makers when they aren't told otherwise. Pair a computer with the command that your own desk shows,
which has your address in it.

The texts in the code say "Fran" where they mean the owner. At each start they're copied with `HETU_OWNER_NAME` in place of that name.

The keys the services use between themselves are made at the first start and kept in the volume.

#### Google sign-in

In [Google Cloud console](https://console.cloud.google.com/auth/clients), make a project and an OAuth client of the type "Web application", with
the redirect URI `https://hetu.example.com/auth/google/callback`. Google first asks for an app name and an email address for people to write to. Hetu asks only for the email address of who signs in, so there's
[no review and no list of test users](https://support.google.com/cloud/answer/15549945), also while Google calls the app "Testing".
Google shows the secret only once, when it's made.
Copy the client's ID and secret into `.env`.

#### Beside other sites

Where an nginx already answers https on the server, leave Caddy out: start it with `docker compose -f compose.yaml -f behind-nginx.yaml up -d --build`,
which opens it to the server itself only, on port 8799. Then copy `nginx-in-front.conf` to nginx's sites with the address and the port filled in, and get
a certificate (`sudo certbot --nginx -d hetu.example.com`). Cookies that another site on the same domain sets for all its names would come
here too, so `nginx-in-front.conf` passes on only Hetu's own.

## Update

```bash
sh update.sh
```

It takes the newest release, but only one that's signed with a key your Hetu knows already (`release-keys`), so whoever gets into the place the code is
kept can't put their own on your server. Then it makes a backup in `~/hetu-backups`, builds the release and starts it. If a step fails, it says which. People are away from Hetu for a
few seconds, and work under way, such as an AI's answer, is finished first. Old backups stay until you delete them.

- It stops when files of Hetu's were changed here, or when the release doesn't follow the one you have.
- It says the release's date. If that stays old for long while newer ones are announced, someone may be holding them back.
- The first time, you trust what you clone. Compare `release-keys` with the keys written where you heard of Hetu, if you can.
- The signature covers Hetu's own code and the hashes of the client's downloads. Node, nginx and Caddy come from Docker Hub, as they are there.

Do this at least once a month, also when Hetu itself hasn't changed: it brings the security fixes of Node, nginx and Caddy.

### Going back

A database that a newer Hetu has changed may not open in an older one, so the backup goes back with the code. `update.sh` says which version was there before:

```bash
git checkout --detach 1a2b3c4                               # the version before
tar -tzf ~/hetu-backups/2026-12-26-181500.tar.gz | grep -c '\.db$'   # has to say 3 or more: the next line deletes what's there now
docker compose down && docker volume rm hetu_hetu-data
docker compose build -q
docker compose run --rm --no-deps -T hetu tar -xz -C /data < ~/hetu-backups/2026-12-26-181500.tar.gz
docker compose up -d --wait
```

The next `sh update.sh` goes to the newest version again.

## Backups

This command saves all of your Hetu in one file:

```bash
(umask 077; docker compose exec -T hetu node backup.js > ~/hetu-$(date +%F).tar.gz)
```

It works while Hetu runs, and only your own account on the server can read the file. It holds every note and the keys that sign
people in, and it isn't encrypted. Before it leaves the server, make one that is; `gpg` asks for a password, and without that password it can't be opened:

```bash
(umask 077; docker compose exec -T hetu node backup.js | gpg -c > ~/hetu-$(date +%F).tar.gz.gpg)
```

A backup that failed can leave a small file that looks fine. `gpg -d hetu-2026-12-24.tar.gz.gpg | tar tz` lists what's in one, and should name
three files ending in `.db`. Restore one on a spare machine once, before you need it.

Folders called `backups` are left out, since they hold what no backup may. So after a restore:

- API keys saved in Settings have to be added again.
- Apps connected in Settings, such as Notion, have to be connected again.
- If this Hetu signs its history, it makes a new key and says since when. It can't sign as the old one any more.

Restore into an empty volume (`docker compose down -v` deletes everything that's there now):

```bash
docker compose run --rm --no-deps -T hetu tar -xz -C /data < ~/hetu-2026-12-24.tar.gz
docker compose up -d
```

From an encrypted one: `gpg -d hetu-2026-12-24.tar.gz.gpg | docker compose run --rm --no-deps -T hetu tar -xz -C /data`.

## On a container host

A host that runs one container with one volume and answers https itself needs only the `Dockerfile`: the volume at `/data`, port 8080, and the
settings from `.env.example`. Connected apps' sign-ins are then kept in the same container. Not tried on any yet. To check there: that the volume can be written by user 1000, and that the visitor's address
is the last one in `X-Forwarded-For`, which the limits on sign-in go by.

## What's different here

The three services share one container and one user, so they're less apart from each other than in containers of their own. Hetu's own rules between them
(tokens, and `/admin/` closed from outside) are the same, and nginx's settings are made from `../deploy/nginx-hetu.conf` at each start.
Invento, the garden, erb and the to-do app aren't in it, and neither are:

- **Email.** Hetu's emails go out as hetu@home.test, so this one sends none. Give people their invitation yourself.
- **Public websites** made from boards (`SITES_HOST`).
- **The privacy notice and user agreement.** Their texts (`../auth/src/terms/`) say where and how hetu.home.test keeps data, which isn't true of
  another server, so they're not shown. Whoever lets others in has to write their own.

It does come with the boards every new Hetu has, such as Neotype Lab and Light bar. A visitor who isn't signed in sees those too, and can try them in
their browser without anything reaching the server.
