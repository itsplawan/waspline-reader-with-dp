# WaspLine Reader

Color-gradient reading for Obsidian on desktop, iPad and iPhone. Each line of a
note starts in blue or red, fades into the text color across that line's own
width, and the side alternates line by line — the same effect as the WaspLine
browser extension.

This release covers **Markdown notes** in Reading view and the editor, plus a
**PDF reader** that paints the same gradient into the page while keeping the
original layout and fonts.

- Reading view and the PDF view carry a small top bar with **WaspLine** and
  **Invert** toggles; Invert switches the surface between light and dark
  without changing Obsidian's theme.
- A **floating button** in the corner toggles WaspLine on a note or opens a PDF
  in the reader, and opening a PDF reuses the tab it is already open in, so no
  duplicate is left behind.
- The PDF reader keeps the original page layout, supports pinch / trackpad /
  Ctrl+wheel zoom, and scrolls in both directions on touch screens.

| Reading view (dark) | Reading view (light) |
| --- | --- |
| ![Reading view with a blue-to-red gradient per line](screenshots/reading-dark.png) | ![Reading view forced onto a light surface](screenshots/reading-light.png) |

| Editor (dark) | Editor (light) |
| --- | --- |
| ![Editor with the same per-line gradient](screenshots/editor-dark.png) | ![Editor forced onto a light surface](screenshots/editor-light.png) |

| PDF page (dark paper) | PDF page (white paper) |
| --- | --- |
| ![PDF page with the original layout and a per-line gradient](screenshots/pdf-dark.png) | ![The same PDF page shown as authored on white paper](screenshots/pdf-light.png) |

## Install

### Community plugins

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

A small **floating button** in the corner does the right thing for the file
you are looking at: on a note it toggles WaspLine, on a PDF it opens the
document in WaspLine Reader. Opening a PDF replaces Obsidian's own PDF tab in
place, so the document does not end up open twice. Turn the button off in the
settings if you prefer the commands.

To read a PDF, right-click it in the file list and choose **Open with WaspLine
Reader**, open it and run the command with the same name, or use the floating
button. The PDF opens in its own tab with the original page layout, and the
gradient is painted into the glyphs of each page.

The PDF view has the same top bar as the extension: previous / next and a
jump-to-page input with the total, the zoom group with **Fit width**, and the
**WaspLine** and **Invert** toggles. Pinch to zoom works like the extension
too: two fingers on a touch screen, trackpad pinch, or Ctrl+wheel — the zoom
keeps the same words under your fingers or cursor.

Reading view carries a slim top bar with the same **WaspLine** and **Invert**
toggles. Invert forces the note onto a light or dark surface while Obsidian
stays on its own theme — so a note can be read on white paper inside a dark
app, or on dark paper inside a light app. The *Markdown surface style* setting
does the same for Reading view and the editor.

| Setting | Default | Notes |
|---|---|---|
| Enable | on | Ribbon icon and command toggle it |
| Rendering mode | Line | Line paints each visual line; Glyph wraps spans for exact colours |
| Apply colours in | Reading and editing | Reading view, editor, or both |
| Start / End colour | blue / red | Same defaults as the extension |
| Gradient length | 50 | Same scale as the extension: 50 fades across the whole line |
| Fade colour | theme text | Blank follows the theme, so dark mode works |
| Auto contrast | on | Lightens the palette on dark pages, like the extension |
| Include headings | off | In Markdown, off keeps headings plain and easy to scan; PDF pages are always coloured |
| Markdown surface style | Auto | Auto follows the theme; Always dark / Always light override it without touching Obsidian's theme |
| PDF page style | Auto | Auto inverts in a dark theme; Always inverted / Always as authored override it without touching Obsidian's theme |
| Floating button | on | Corner button: toggles WaspLine on a note, opens a PDF in WaspLine Reader |

PDFs use **Enable**, the colours, **Gradient length** and **Auto contrast**. The
rendering mode, scope and headings settings apply to Markdown only.

## PDFs

Obsidian's own PDF viewer is opaque to plugins, so WaspLine Reader opens PDFs in
its own view instead:

- PDF.js runs inside the plugin. The worker is bundled into `main.js` and starts
  from a local Blob, so there are no extra files to download and no network
  access.
- Each page is drawn by PDF.js exactly as it was authored: the original layout,
  fonts, images and colours. A transparent text layer on top keeps selection
  working. This matters for scripts such as Devanagari, where extracting text
  and reflowing it loses the shaping.
- WaspLine colours are baked into the page canvas by colouring each glyph as
  PDF.js draws it, so the text keeps its exact shapes. A line on a dark banner
  gets a light palette; on a white sheet the fade ends in black, which is what
  the extension does.
- The rhythm restarts on every page, as in the extension. The top bar has
  previous / next, a jump-to-page input, **Fit width** and zoom controls, and
  pages are rendered lazily as they approach the viewport.
- Scanned pages have no text layer, so they are shown as images with a badge
  instead of a blank page.
- In a dark theme the page is inverted with the same filter the extension uses,
  so a white sheet becomes dark and the colours stay readable. The **Invert**
  toggle and the *PDF page style* setting control this independent of
  Obsidian's own display settings.

Limitations in this release: no annotations, form filling, links or PDF outline;
CJK text may need PDF.js character maps that are not bundled; and very large
page bitmaps are downscaled to stay within a memory cap.

## How the gradient is drawn

Reading view and the PDF view are painted line by line, matching the extension:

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

## Scan disclosures

The Obsidian directory's automated scan flags several things that are present
in the code but unused. This is what they are:

- **Network request calls** — PDF.js ships a transport layer for remote
  documents. The plugin never uses it: it passes the vault file as a byte array
  to `getDocument({ data })` with `useWorkerFetch: false`, and starts the PDF.js
  worker from a local Blob URL. No URL is ever handed to PDF.js.
- **Base64 encode/decode calls** — PDF.js decodes embedded font data and data
  URIs with `atob`/`btoa`. The plugin's own worker bootstrap uses a plain string
  in a Blob, not base64.
- **Unrecognized WASM files** — PDF.js contains optional JPEG 2000 and ICC
  profile paths that would fetch `.wasm` files. None are bundled or fetched, so
  those image types degrade instead.
- **GPL-3.0 copyleft** — intentional; derivative work must stay GPL-3.0-only.

The malware, obfuscation and network-request scans are not available for this
bundle (it is a 3.5 MB, unminified PDF.js build); that is a scanner limitation,
not a finding about the code.

## Privacy

The plugin runs entirely inside Obsidian. It does not collect telemetry, make
network requests, or read files outside your vault. PDFs are read with
Obsidian's own vault API, only the file you explicitly open, and are processed
locally by the bundled PDF.js. The plugin writes no logs.

## Build from source

The source lives in the
[`waspline-reader-with-dp`](https://github.com/itsplawan/waspline-reader-with-dp)
monorepo under `obsidian/`. This repository is generated from it and includes
the plugin source, a pinned lockfile and a standalone build so the code can be
reviewed and rebuilt:

```bash
npm ci
npm run build
```

That writes `main.js`, the same file attached to the release: the release
workflow builds the three assets from this source and lockfile, attests their
provenance with GitHub artifact attestations, and uploads them. Obsidian needs `manifest.json`, `main.js` and
`styles.css` side by side in the plugin folder. PDF.js is compiled into the
bundle, so `main.js` is around 3.5 MB; the worker itself is only started when a
PDF is opened.

## License

Copyright (C) 2026 Plawan.

This plugin is free software: you can redistribute it and/or modify it under
the terms of the **GNU General Public License, version 3 only**, as published by
the Free Software Foundation. See [`LICENSE`](LICENSE).

Derivative works must be distributed under GPL-3.0-only, must keep the copyright
and license notices, and must make their complete corresponding source
available.

The WaspLine core is derived from [corollari/waspline-reader](https://github.com/corollari/waspline-reader)
(The Unlicense). PDF.js is bundled for the PDF view (Apache-2.0), with its
license included under `vendor/pdfjs/`. See [`NOTICE.md`](NOTICE.md).

## Source repository

This repository is generated from
[`itsplawan/waspline-reader-with-dp`](https://github.com/itsplawan/waspline-reader-with-dp)
and is overwritten on every release. Do not edit it here.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md): the plugin is GPL-3.0-only, built with
`npm ci && npm run build`, and all changes are made through the monorepo, not
this generated repository.
