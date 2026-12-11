# Changelog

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
