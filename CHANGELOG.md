# Changelog

## 0.49.5 — 2026-12-15

- **Cloak is independent of WaspLine.** `Ctrl+Shift+K` now only cloaks the page;
  WaspLine gradients no longer auto-apply with the cloak. `Ctrl+Shift+L` toggles
  WaspLine on its own (now a native in-page handler, so it works even where the
  browser reserves the combination, like `Ctrl+Shift+L` on Brave).
- Cloaking clears any WaspLine gradient, so a cloaked tab is always
  gradient-free — including in Global mode.
- **Page chrome stays hidden on dynamic pages.** The fake tab title and blank
  favicon are re-applied continuously, so apps like Gmail that rewrite their
  title and favicon after load can no longer reveal them.
- Fixed a race in context-menu setup that logged "Cannot create item with
  duplicate id" errors on the extension's Errors page.
- Removed the "Apply With Cloak" option and updated the shortcuts docs.

## 0.49.4 — 2026-12-09

- Sharpened PDF page rendering. Pages are now rasterised above the display
  resolution (2× minimum, pixel-capped at deep zoom) instead of exactly at
  device pixels, so canvas text no longer looks soft on 125%/150% Windows
  displays.
- Re-render page canvases when the display scale changes, so moving the window
  between monitors or changing Windows scaling does not leave a stale bitmap
  stretched by the compositor.

## 0.49.3 — 2026-12-09

- Made PDF gesture zoom much faster and consistent across devices. Wheel
  deltas are normalised from pixel, line, and page modes, so a mouse notch, a
  line-mode wheel, and a trackpad pinch all zoom at the same pace.
- Preview updates are coalesced to one per animation frame, keeping pinch and
  `Ctrl`+scroll smooth on high-resolution trackpads.

## 0.49.2 — 2026-12-09

- PDFs now open at **100%** instead of auto-fitting, which was blowing pages up
  to 200% on wide windows. The **Fit** button is still available.
- Updated the installed builds so Edge (previously stuck on 0.49.0) gets the
  gesture-zoom fix.

## 0.49.1 — 2026-12-09

- Fixed gesture zoom in the PDF reader. Pinch, trackpad pinch, and `Ctrl`+scroll
  now scale the document itself, keep the content under the fingers or cursor,
  and can zoom out from the initial fit instead of stopping at the browser's
  page-zoom floor.

## 0.49.0 — 2026-12-09

- Added a floating **WaspLine** button to PDFs that stay in the browser's own
  PDF viewer. It reopens the same file in the bundled reader with gradients on.
- The toolbar icon now shows a **PDF** badge on browser-viewer PDFs and opens
  that file in the reader when clicked.
- Restyled the reader to match the native Chrome, Edge, and Brave PDF viewer:
  dark page backdrop, compact light-or-dark toolbar, white paper pages, and a
  dark empty/error panel instead of a white app card.
- Added **WaspLine Button on Browser PDFs** to the PDF settings.

## 0.48.0 — 2026-12-08

- Registered real browser commands for cloak + WaspLine, WaspLine only,
  paranoid mode, opening Options, opening the PDF reader, switching the PDF
  layout, and inverting PDF pages. They appear in
  `chrome://extensions/shortcuts` and can be rebound there.
- Rebuilt the Options page as a modern card layout with a dedicated Shortcuts
  tab that lists the live browser bindings and links to the browser settings.
- Kept the in-page hotkey recorder as an optional fallback and made the content
  script skip a binding when a browser command owns the same combination, so
  actions never fire twice.
- Removed the PayPal, Bitcoin, donor, and social-media blocks from the Options
  and update pages.

## 0.47.1 — 2026-12-08

- Painted PDF WaspLine colours directly into the page canvas, one colour per
  character, instead of styling the PDF.js text layer. Background banners,
  images, and coloured headings now stay intact, and the gradient no longer
  produces a second, offset copy of the text.
- Sample each line's own background so light text on a dark banner stays
  readable.
- Kept the text layer transparent for selection and copy/paste in layout view.
- Dark mode now inverts the colourised canvas together with the page, so
  toggling **Invert** no longer needs a page re-render.
- Removed decorative text shadows while WaspLine is active.

## 0.47.0 — 2026-12-04

- Ported Decreased Productivity to Manifest V3 so it runs in current Chrome,
  Edge, Brave, and Vivaldi.
- Replaced the background page with a service worker and migrated settings to
  `chrome.storage.local` / `chrome.storage.session`.
- Added WaspLine Reader as a reversible content-script engine with full and
  fast rendering modes.
- Added `Ctrl+Shift+K` (cloak + WaspLine) and `Ctrl+Shift+L` (WaspLine only)
  shortcuts, both configurable.
- Added per-tab WaspLine state, a manual-off override, and automatic contrast
  for dark cloaks.
- Added a WaspLine/PDF options tab with gradient controls, preview, PDF
  settings, and hotkey recording.
- Added a bundled PDF.js reader with page-layout and clean-text views,
  automatic PDF opening, domain exceptions, attachment detection,
  dark/invert mode, local file picker, and password handling.
- Added “Open original” bypass so PDF auto-open does not loop.
- Fixed hidden reader panels so layout, text, loading, error, and drag-and-drop
  states no longer overlap.
- Added a GitHub Actions build workflow and release workflow.