# Changelog

## 0.5.2

- Fixed Markdown colours on a light surface: with the app on its dark theme and
  the surface set to light, the palette was still resolved against the app, so
  the page got the dark-page colours — a gradient fading to near-white, which
  made Reading view and the editor illegible. The surface now decides the
  palette, so white paper gets the dark text and the un-lifted colours.
- Moved the Reading view top bar out of the scrolling page and into the view
  header area. It used to sit inside the padded scroller, which left a strip
  above it that the note showed through.

## 0.5.1

- Fixed the PDF view on mobile: a zoomed page is wider than the screen, but the
  reader only allowed vertical scrolling, so the text to the right could not be
  reached. The page now scrolls horizontally as well.

## 0.5.0

- A small floating button in the corner: on a PDF it opens the document in
  WaspLine Reader, on a note it toggles WaspLine. Turn it off in the settings.
- Opening a PDF no longer leaves a duplicate tab: the tab the file is already
  open in (Obsidian's own PDF view) is converted in place, and any other copy
  of the same file is closed.
- The button sits above the mobile toolbar, with a safe-area inset.

## 0.4.0

- The Markdown Reading view now has a slim top bar with the **WaspLine** and
  **Invert** toggles, like the PDF view.
- New **Markdown surface style** setting and the top bar's Invert button force
  Reading view and the editor onto a light or dark surface while Obsidian
  stays on its own theme — so a note can be read on white paper in a dark
  app, or on dark paper in a light app.
- The screenshot set is now dark/light pairs for Reading view, the editor and
  the PDF view.

## 0.3.0

- The PDF view now has the extension's top bar: previous / next and a jump-to
  page input with the page count, plus the zoom group and **Fit width**.
- The top bar adds the two reading toggles from the extension: **WaspLine**
  (the gradient on/off) and **Invert** (dark pages independent of the Obsidian
  theme).
- Pinch to zoom, ported from the extension: two-finger pinch on touch screens,
  trackpad pinch and Ctrl+wheel. A zoom keeps the same words under your fingers
  or cursor.
- New **PDF page style** setting: Auto (inverts in a dark theme), Always
  inverted, or Always as authored — so the page rendering no longer depends on
  Obsidian's display settings.
- Added `CONTRIBUTING.md` and a README section explaining the automated scan
  disclosures (PDF.js's unused network, base64 and WASM code paths).

## 0.2.1

- Patch release for the Community directory review.
- Release assets are built by the generated repository's GitHub Actions
  workflow from the committed lockfile, and carry build provenance
  attestations.
- The PDF text layer uses only widely supported CSS, so the directory linter no
  longer flags it.
- No changes to the reading experience: Markdown colouring and the PDF reader
  behave exactly as in 0.2.0.

## 0.2.0

- A PDF reader for the vault: right-click a PDF and choose **Open with WaspLine
  Reader**, or run the command of the same name.
- PDFs keep their original page layout, fonts, images and colours. PDF.js paints
  each page into a canvas; the gradient is baked into the glyphs, and a
  transparent text layer keeps selection working. This also fixes Devanagari,
  whose shaping is lost when text is extracted and reflowed.
- Each page restarts the line rhythm at its first line.
- A fit-width toolbar with zoom controls; pages are rendered lazily as they
  reach the viewport.
- Scanned pages are shown as images with a badge instead of an empty page.
- Dark themes invert the page like the extension does, keeping colours readable.
- PDF.js is bundled into `main.js` and runs its worker from a local Blob. No
  extra files, no network requests, nothing leaves the vault.
- The plugin now logs nothing: console output is stripped from the build.
- Release assets are built and uploaded by the generated repository's GitHub
  Actions workflow from the committed lockfile, and carry build provenance
  attestations.
- The PDF text layer no longer relies on a CSS feature that Obsidian's directory
  linter flags as only partially supported.

## 0.1.2

- First submission to the Obsidian Community directory.
- The release repository now includes the plugin source and a standalone build,
  so the code can be reviewed and rebuilt.
- The description now says Markdown only; PDF support lands in 0.2.0.
- `minAppVersion` raised to 1.15.1, the version the section anchor and editor
  measurement are verified against.
- Licensed under GPL-3.0-only, with upstream notices in `NOTICE.md`.

## 0.1.1

- Colour no longer disappears while scrolling. CodeMirror rewrites its line
  elements as the viewport moves, which dropped the inline layers; a mutation
  observer on the editor now repaints as soon as that happens, and Reading view
  repaints when Obsidian mounts new sections.
- Repaint listeners are re-attached on every plugin load. The old bookkeeping
  lived on the DOM elements, so after a reload the listener was never
  registered again and repaints stopped.
- Identical rhythm in both views, anchored to each block's own line in the note.

## 0.1.0

- First release.
- Colour-gradient reading for Markdown notes, using the same WaspLine core as
  the browser extension.
- Reading view is painted line by line, exactly like the extension's PDF text
  view: one colour per visual line fading into the text colour across that
  line's own width, the side flipping every line and the colour swapping every
  two lines.
- The editor is painted the same way. A wrapped line is measured into its visual
  rows and gets one layer each, so it ramps across every row instead of being
  one block of colour.
- Both views anchor the rhythm to the block's own line in the note, so the two
  views flow identically, the same note always looks the same, and colours do
  not move while scrolling. Skipped headings still consume their line, so the
  rhythm carries across them.
- The text clip is scoped to the elements that were actually painted, so an
  uncoloured block keeps its normal text colour.
- Dark pages lift the palette 45% toward white (text colour 88%), matching the
  extension, so the coloured edge of a line stays readable.
- "Apply colours in" setting: reading view only, editing view only, or both.
  The two views are styled by separate scopes, so one can stay plain.
- Two rendering modes: line mode and glyph mode (per-character spans, exact
  colours, reading view only).
- Settings for gradient colours, fade length, fade colour, and auto contrast.
- Headings stay plain by default; "Include headings" opts them in.
- Adapts to light and dark themes by reading the vault's own colours.
