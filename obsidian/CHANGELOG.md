# Changelog

## 0.1.0

- First release.
- Colour-gradient reading for Markdown notes, using the same WaspLine core as
  the browser extension.
- Per-line gradient: one colour that fades into the text colour, alternating
  colour and side line by line, so text stays readable instead of being washed
  out.
- "Apply colours in" setting: reading view only, editing view only, or both.
  The two views are styled by separate scopes, so one can stay plain.
- Two rendering modes: line mode (CSS only, fast on phones) and glyph mode
  (per-character spans, exact colours, reading view only).
- Settings for gradient colours, fade length, fade colour, and auto contrast.
- Headings stay plain by default; "Include headings" opts them in.
- Adapts to light and dark themes by reading the vault's own colours.
