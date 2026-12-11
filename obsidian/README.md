# WaspLine Reader

Color-gradient reading for Obsidian on desktop, iPad and iPhone. Each line of a
note starts in blue or red, fades into the text color across that line's own
width, and the side alternates line by line — the same effect as the WaspLine
browser extension.

This release covers **Markdown notes** in Reading view and the editor. A PDF
reader is the next phase and will reuse the same rendering core.

| Reading view | Editor |
| --- | --- |
| ![Reading view with a blue-to-red gradient per line](screenshots/reading-dark.png) | ![Editor with the same per-line gradient](screenshots/editor-dark.png) |

## Install

### Community plugins

Once the plugin is listed:

1. Obsidian → **Settings** → **Community plugins** → **Browse**.
2. Search for **WaspLine Reader** and select **Install**.
3. Select **Enable**.

### BRAT (beta)

1. Obsidian → Settings → Community plugins → Browse → install **BRAT**.
2. BRAT → *Add beta plugin* → `itsplawan/waspline-obsidian`.
3. Enable **WaspLine Reader**, then open a note in Reading view.

### Manual

Copy `manifest.json`, `main.js` and `styles.css` into
`<Vault>/.obsidian/plugins/waspline-reader/` and enable the plugin.

## Use

Use the ribbon icon or the **Toggle WaspLine** command to turn the effect on and
off. The **Re-apply WaspLine** command repaints the current view.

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

Reading view is painted line by line, matching the extension's PDF text view:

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

## Privacy

The plugin runs entirely inside Obsidian. It does not collect telemetry, make
network requests, or read files outside your vault.

## Build from source

The source lives in the
[`waspline-reader-with-dp`](https://github.com/itsplawan/waspline-reader-with-dp)
monorepo under `obsidian/`. This repository is generated from it and includes
the plugin source and a standalone build so the code can be reviewed and
rebuilt:

```bash
npm install
npm run build
```

That writes `main.js`. Obsidian needs `manifest.json`, `main.js` and
`styles.css` side by side in the plugin folder.

## License

Copyright (C) 2026 Plawan.

This plugin is free software: you can redistribute it and/or modify it under
the terms of the **GNU General Public License, version 3 only**, as published by
the Free Software Foundation. See [`LICENSE`](LICENSE).

Derivative works must be distributed under GPL-3.0-only, must keep the copyright
and license notices, and must make their complete corresponding source
available.

The WaspLine core is derived from [corollari/waspline-reader](https://github.com/corollari/waspline-reader)
(The Unlicense); PDF.js (Apache-2.0) will be credited when the PDF view ships.
See [`NOTICE.md`](NOTICE.md).

## Source repository

This repository is generated from
[`itsplawan/waspline-reader-with-dp`](https://github.com/itsplawan/waspline-reader-with-dp)
and is overwritten on every release. Do not edit it here.
