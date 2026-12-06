# Whisper Acoustic Lab — deploy and test

This folder is the complete static web app. No build, dependencies or backend.

## Existing GitHub Pages site

From the root of your website repository, copy the contents of this folder into
`whisper/` (a new directory, not the repository root). Commit and push, using
your existing Pages publication workflow. If using Jekyll, ensure these static
files are copied as-is into the published site; check the `.mjs` files and
`sw.js` are not excluded. Open `https://<username>.github.io/whisper/` (adjust
for a project site or custom domain). No actual URL is provisioned by this zip.

## New GitHub Pages site

Create a repository, copy the contents of this folder to its root, add an empty
`.nojekyll` file if not already present, and push. In Settings > Pages, select
Deploy from a branch, then your branch and `/ (root)`. Open the HTTPS address
provided by GitHub. Choose a software license before public distribution.

## Test

- On two devices, open the published HTTPS URL. Wait for Offline cache ready.
- On phone: Receive > Start listening; allow microphone permission.
- On laptop: Send > Short sample > Robust > Play packet.
- Keep devices 20–50 cm apart, comfortable volume, both tabs foreground.
- Try the reverse direction. Then Fast, then a 256-byte sample.
- To test offline, turn off Wi-Fi and mobile data AFTER both apps have loaded
  and cached. Keep the tabs open or try an offline reload.
- If automatic reception fails, Stop & decode; save the WAV recording to debug.
- Digital self-test does not test the actual speaker/microphone path.

All data is plaintext in v0.2.0. Anyone recording the sound can decode it. Use
only dummy data. No real SSH keys, tokens or passwords. Real phone/laptop and
browser integration tests have not been performed by the developer environment.

Local desktop only: `python3 -m http.server 8000 --bind 127.0.0.1`, then visit
http://localhost:8000. Do not use plain HTTP over a LAN for phone microphone
access; use a trusted HTTPS origin instead.
