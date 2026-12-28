# Security

**To report a problem:** open this repository's **Security** tab on GitHub and choose **Report a vulnerability**. Only the maintainers can read it there.
Please don't write it in a public issue. Say what someone could do with it, and how you found it. Don't try it on a Hetu that isn't yours.

One person looks after Hetu, so an answer can take some days.

**To hear of fixes:** choose **Watch**, **Custom**, **Releases** and **Security alerts** on this repository. Each release says whether it closes a hole.
Only the newest release gets fixes: `sh update.sh` in `selfhost/` puts it on your server, once its signature is checked.

**What Hetu protects, and what it can't:** whoever runs the server can read what's on it. Cards are code. Each custom card runs sealed off from the desk and
asks before it reaches anything, but look at what you allow. The three services in the container share one user (`selfhost/README.md`, "What's different here").
