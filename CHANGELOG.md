# Changelog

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