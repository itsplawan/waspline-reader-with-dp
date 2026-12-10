# WaspLine Reader (Obsidian)

Colour-gradient reading for Obsidian on desktop, iPad and iPhone.

Phase 1 (this build) covers Markdown notes. The PDF reader is the next phase;
it reuses the same rendering core as the browser extension.

## Build

```bash
npm install --prefix obsidian
node scripts/build-obsidian.cjs
```

That writes `obsidian/main.js`. Obsidian needs three files side by side in
`.obsidian/plugins/waspline-reader/`:

- `manifest.json`
- `main.js`
- `styles.css`

## Install on a phone (BRAT)

1. Obsidian → Settings → Community plugins → Browse → install **BRAT**.
2. BRAT → *Add beta plugin* → `itsplawan/waspline-obsidian`.
3. Enable **WaspLine Reader**, then open a note in Reading view.

## Releasing

Obsidian and BRAT read `manifest.json`, `main.js` and `styles.css` from the
mirror repo [`itsplawan/waspline-obsidian`](https://github.com/itsplawan/waspline-obsidian),
which is generated — never edit it by hand.

```bash
npm run release --prefix obsidian      # build, sync mirror, cut the release
npm run package --prefix obsidian      # build into dist/obsidian only
```

The script builds `main.js` from `obsidian/src` (inlining the shared core),
copies the plugin files to the mirror, and attaches them to a release tagged
with the manifest version. Publishing is idempotent: running it twice with no
source changes leaves the mirror alone.

Pushing a tag such as `obsidian-v0.1.0` runs the same script in CI. That path
needs a token with `repo` scope on the mirror stored as the
`OBSIDIAN_MIRROR_TOKEN` secret, because the workflow's own `GITHUB_TOKEN`
cannot write to another repository; without the secret the tag only builds.

To publish a new version: bump `version` in `manifest.json`, add the version to
`versions.json` (mapping to its `minAppVersion`), add a `CHANGELOG.md` section,
then run the release script and commit.

## Settings

| Setting | Default | Notes |
|---|---|---|
| Enable | on | Ribbon icon and command toggle it |
| Rendering mode | Line | Line paints each visual line; Glyph wraps spans for exact colours |
| Apply colours in | Reading and editing | Reading view, editor, or both |
| Start / End colour | blue / red | Same defaults as the extension |
| Gradient length | 50 | Same scale as the extension: 50 fades across the whole line |
| Fade colour | theme text | Blank follows the theme, so dark mode works |
| Auto contrast | on | Lightens the palette on dark pages, like the extension |
| Include headings | off | Off keeps headings plain and easy to scan |

## How the gradient is drawn

Reading view is painted line by line, matching the extension's text view:

- one colour per visual line, `linear-gradient(dir, colour, text)` across that
  line's own width;
- the side flips every line (`270deg`, `90deg`, …);
- the colour swaps every two lines;
- the fade length is `gradientSize / 50 × 100%` of the line.

Reading view is virtualised by Obsidian, so a counter over the whole note is not
stable. The anchor is therefore each block's position in the note: the line the
section starts on, plus one step per visual row inside it. Reading view reads
that from Obsidian's preview renderer, the editor from CodeMirror's document, so
both views produce the same flow, a line keeps its colour no matter where you
scroll, and the same note always looks the same. A skipped heading still
consumes its line, so the rhythm carries across it instead of jumping.

On a dark page the colours are lifted 45% toward white (the text colour 88%),
which is what the extension does; pure `#0000FF` is close to unreadable on a dark
background and the clipped text loses subpixel smoothing.

The editor is painted the same way. CodeMirror keeps one element per *source*
line, so a long line that wraps would otherwise get a single gradient stretched
down the whole block — colour along one edge, plain at the other, identical on
every row. The plugin measures each editor line's visual rows and paints one
layer each.

The clip is applied only to elements that were actually painted (they carry a
`data-wl-painted` attribute), so anything the plugin leaves alone keeps its
normal text colour rather than turning transparent.

## How the shared core works

`obsidian/src/main.js` imports `../../extension/js/waspline.js` directly. The
build inlines it, so a fix to the Chrome core is picked up by the next plugin
build with no copy step and no drift. `waspline.js` accepts an optional `root`
element; the plugin passes the note's preview container so the effect never
touches Obsidian's own UI.
