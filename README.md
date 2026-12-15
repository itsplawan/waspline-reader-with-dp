# Decreased Productivity + WaspLine Reader

Cloak a page, read it with a WaspLine colour gradient, and open PDFs in a
bundled reader that offers both the original page layout and a clean
continuous text view.

This is a personal, Manifest V3 fork that combines:

- **[Decreased Productivity](https://github.com/andryou/Decreased-Productivity)** -
  a consistent cloak for backgrounds, text, links, tables, and images.
- **[WaspLine Reader](https://github.com/corollari/waspline-reader)** -
  colour-gradient reading support, rebuilt here as a reversible content script.
- **[PDF.js](https://mozilla.github.io/pdf.js/)** - a bundled PDF reader with
  layout and text views, both with WaspLine gradients.

MV3 means it loads in current Chrome, Edge, Brave, and Vivaldi. No build step is
required to use it.

## Screenshots

| Light cloak + WaspLine | Dark cloak + auto contrast |
| --- | --- |
| ![Article with blue-to-red WaspLine gradients on a light cloak](screenshots/article-light.png) | ![The same article on a dark cloak with adjusted gradients](screenshots/article-dark.png) |

<img src="screenshots/options-waspline.png" alt="The WaspLine options tab with preview and PDF settings" width="560">

<img src="screenshots/options-shortcuts.png" alt="The Shortcuts tab listing the live browser commands" width="560">

| PDF page layout | PDF clean text |
| --- | --- |
| ![PDF page layout with gradient glyphs baked into the canvas](screenshots/pdf-layout.png) | ![Continuous text view of the same PDF with gradients](screenshots/pdf-text.png) |

## Features

- **Cloak any page** with a consistent background, text colour, link colour, and
  optional image treatment. Cloaking is independent of WaspLine.
- **WaspLine gradients** over readable text, with full per-character rendering
  or a lighter fast mode.
- **WaspLine on demand**: `Ctrl+Shift+L` toggles gradients on the current tab
  without changing the cloak.

> Shortcuts at a glance: `Ctrl+Shift+K` cloak, `Ctrl+Shift+L` WaspLine,
> `Alt+P` Paranoid. Nothing applies WaspLine until you ask for it.
- **PDF auto-open**: PDF links open in the bundled reader instead of the
  browser viewer, with domain exceptions and attachment detection.
- **Or keep the browser's viewer**: turn auto-open off and a floating WaspLine
  button appears on browser PDFs. Clicking the toolbar icon on a PDF does the
  same thing.
- **Two PDF views**: the original page layout with a selectable text layer, and
  a clean continuous text view for long-form reading.
- **Native-style reader**: a dark page backdrop, compact toolbar, and white paper
  that match the Chrome, Edge, and Brave PDF viewer instead of a white app shell.
- **Dark reading**: inverted PDF pages and a matching dark toolbar.
- **Local settings**: no account, no sync service, and no analytics.

## Install (unpacked)

1. Open the extensions page for your browser:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
   - Vivaldi: `vivaldi://extensions`
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension` folder from this
   repository.
4. Pin the extension if you want the toolbar icon.

After changing files, click **Reload** on the extension card and refresh open
tabs. Release zips contain the contents of the `extension` folder at the
archive root, so they can be unpacked and loaded the same way.

## Shortcuts

The extension registers real browser commands, so the full list appears in
`chrome://extensions/shortcuts` (or `edge://extensions/shortcuts`). Rebind them
there at any time.

| Default | Action |
| --- | --- |
| `Ctrl+Shift+K` | Toggle the DP cloak on the current tab |
| `Ctrl+Shift+L` | Toggle WaspLine gradients (independent of the cloak) |
| `Alt+P` | Toggle Paranoid mode |
| Not set | Open Options |
| Not set | Open the current PDF in the WaspLine reader |
| Not set | Switch the PDF reader between Layout and Text |
| Not set | Invert PDF pages |

Open **Options -> Shortcuts** to see the live bindings and jump straight to the
browser settings. The **Record** fields on that tab are optional in-page
fallbacks: if a browser command owns the same combination, the command wins and
the in-page binding is skipped so the action never fires twice.

Edge may reserve `Ctrl+Shift+K` for **Duplicate Tab**. If it does, assign a
different key in `edge://extensions/shortcuts`, or remap Edge's Duplicate Tab
shortcut (for example to `Alt+X`).

## WaspLine settings

Open **Options -> WaspLine**:

- **Enable WaspLine** - master switch.
- **WaspLine Hotkey** - defaults to `Ctrl+Shift+L` and can be re-recorded as an
  in-page fallback.
- **Rendering Mode**:
  - **Full (line-aware)** - per-character gradients grouped by visual line,
    closest to WaspLine. Best for articles.
  - **Fast** - one CSS gradient per block. Much lighter for heavy, dynamic,
    or very long pages.
- **Gradient Length** - how far the gradient reaches across each line.
- **Gradient Colors** - start and end colours.
- **Text Color** - the fade-out colour at the end of a line.
- **Use DP Text Color** - derive that fade colour from the cloak text colour.
- **Auto Contrast** - lighten gradient colours on dark cloaks so they remain
  readable.
- **Include Headings** - apply gradients to `h1`-`h6` as well as body text.
- **Preview** - a live sample inside the options page.

Code blocks, form controls, and other non-prose content are skipped. WaspLine
is reversible: turning it off restores the original DOM and text.

When you turn WaspLine off with `Ctrl+Shift+L` in a cloaked tab, that tab keeps
WaspLine off across navigation until you toggle it back on or uncloak the tab.

## PDF reader

With **Open PDFs Automatically** enabled, top-level PDF navigations open in the
bundled reader. This covers `.pdf` URLs and responses served as
`application/pdf`, including URLs without a `.pdf` extension.

- **PDF Exceptions** - one domain per line. Matching domains keep the browser's
  normal PDF viewer.
- **Skip Attachments** - do not intercept PDFs sent with
  `Content-Disposition: attachment`.
- **Default PDF View** - start in **Page layout** or **Clean text**.
- **WaspLine Button on Browser PDFs** - show a floating button when a PDF stays
  in the browser's own viewer. The toolbar icon also shows a **PDF** badge on
  those tabs; click it to reopen the same file in the WaspLine reader.

The reader chrome is deliberately close to the browser's built-in viewer: a dark
backdrop, a compact light or dark toolbar, and white paper pages. It is still a
separate extension page, because browsers block extensions from styling or
scripting the protected built-in PDF viewer. The floating button is the bridge
between the two.

The reader toolbar provides:

- Page navigation, zoom, and **Fit** width. Pinch, trackpad pinch, and
  `Ctrl`+scroll zoom the document itself instead of the browser's page zoom.
- **Layout** and **Text** views.
- **WaspLine** and **Invert** toggles.
- **Open local PDF** for a file picker, plus drag and drop anywhere on the page.
- **Open original**, which bypasses PDF auto-open for one tab so the browser's
  normal viewer handles the file.
- A password prompt for encrypted PDFs and an error panel for network or
  malformed files.

Inside the reader, `Ctrl+Shift+K` toggles the WaspLine gradient and
`Ctrl+Shift+L` switches between **Layout** and **Text**. The browser commands of
the same name are routed to the reader when it is the active tab.

In **Layout** view the gradient is painted directly into the page canvas, one
colour per character, so images, background banners, and coloured headings stay
exactly where the PDF put them. The invisible PDF.js text layer remains on top
for selection and copy/paste. **Text** view extracts the prose and applies one
CSS gradient per visual line.

Scanned PDFs have no text layer, so the layout view shows the page image and the
text view cannot extract prose. PDF forms, signatures, and annotations are
read-only here; use **Open original** for those.

## Privacy

The extension does not collect, transmit, or sell data. Settings stay in
`chrome.storage.local`; per-tab state stays in `chrome.storage.session`; page
text, PDFs, and local files are processed inside the browser. Network requests
are only those the browser already makes for the page or PDF you opened. There
is no analytics, telemetry, account, or remote code.

See [PRIVACY.md](PRIVACY.md) for the full permission rationale.

## Migrating from Decreased Productivity

This unpacked build has a different extension ID from the Chrome Web Store
version, so old `localStorage` settings do not transfer automatically. If you
used the original DP:

1. Open the original DP **Options -> Import/Export Settings** and copy the
   export text.
2. Open this fork's **Options -> Import/Export Settings**, paste the export into
   Import, and click **Import**.
3. Check cloak colours, hotkeys, and site lists.

Settings already stored by this fork are read from `chrome.storage.local` and
are also available through the same Import/Export tab.

## Development

Requirements: Node 22+ for the test scripts, and Edge or Chrome for the browser
tests. The extension itself has no build step.

```
extension/         loadable MV3 extension
test/              fixture server, fixtures, CDP smoke test, screenshot script
screenshots/       README images
build.ps1          packages extension/ into dist/
_src/              upstream archives and vendor sources (git-ignored)
dist/              build output (git-ignored)
```

Build the uploadable zip:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1
```

The zip is written to `dist/decreased-productivity-waspline-<version>.zip`.
The manifest version is the single source of truth for the filename.

Run the manual browser tests:

```powershell
node test/make-pdf.mjs
node test/serve.mjs
# in another terminal, launch Edge or Chrome with --load-extension and
# --remote-debugging-port, then:
$env:PORT = "9450"
node test/e2e.mjs
```

`test/e2e.mjs` detects the unpacked extension ID from the running service
worker, so it is not tied to one machine. It checks WaspLine apply/reset,
cloak integration, options persistence, PDF routing, gradients, dark mode, the
floating button on browser-viewer PDFs, and console errors.
`test/screenshots.mjs` regenerates the images above. See
[test/README.md](test/README.md) for the full launch commands.

Pushing a `v*` tag runs `.github/workflows/release.yml`, which packages the
extension and attaches the zip to a GitHub release. Pushes and pull requests run
`.github/workflows/build.yml` to validate the manifest and upload a build
artifact.

## Limitations

- Only top-level PDF navigations are intercepted. PDFs embedded in a page stay
  with the page.
- Browsers block extensions from theming or scripting the built-in PDF viewer
  itself. The floating button sits on the outer tab so the same file can be
  reopened in the reader.
- The WaspLine content script works on normal DOM text. Shadow DOM and
  cross-origin iframes are not covered, and canvas-rendered text on ordinary
  pages is left alone. The bundled PDF reader handles PDF canvases itself.
- Very dynamic pages may need **Fast** mode or a reload after the page settles.
- The reader depends on the PDF's text layer. Scanned documents need OCR before
  the text view is useful.
- Decreased Productivity upstream has no explicit license file. See
  [NOTICE.md](NOTICE.md) before redistributing.

## Credits and licenses

- **Decreased Productivity** by Andrew Y. - upstream has no explicit license
  file; this remains a personal/local build unless you have permission from the
  author.
- **WaspLine Reader** by corollari - [Unlicense](https://github.com/corollari/waspline-reader/blob/master/LICENSE).
- **BeeLine Reader** - the colour-gradient reading concept that inspired this
  project. This build uses WaspLine's open-source approach, not BeeLine code.
- **PDF.js** by Mozilla and contributors - [Apache-2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE).
- Wasp icon from Icons8's free icon collection.

See [NOTICE.md](NOTICE.md) for the full attribution and license notes, and
[CHANGELOG.md](CHANGELOG.md) for release history.
