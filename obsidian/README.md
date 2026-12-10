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

## Settings

| Setting | Default | Notes |
|---|---|---|
| Enable | on | Ribbon icon and command toggle it |
| Rendering mode | Line | Line is CSS-only and cheap; Glyph wraps spans for exact colours |
| Apply colours in | Reading and editing | Reading view, editor, or both |
| Start / End colour | blue / red | Same defaults as the extension |
| Gradient length | 50 | How quickly the colour fades into the text colour |
| Fade colour | theme text | Blank follows the theme, so dark mode works |
| Auto contrast | on | Lifts faint colours against the page |
| Include headings | off | Off keeps headings plain and easy to scan |

## How the shared core works

`obsidian/src/main.js` imports `../../extension/js/waspline.js` directly. The
build inlines it, so a fix to the Chrome core is picked up by the next plugin
build with no copy step and no drift. `waspline.js` accepts an optional `root`
element; the plugin passes the note's preview container so the effect never
touches Obsidian's own UI.
