# Privacy

Decreased Productivity + WaspLine Reader runs entirely in your browser. It does
not collect, transmit, sell, or share personal data.

## What stays on your device

- **Settings** - cloak colours, hotkeys, site lists, WaspLine options, and PDF
  options are stored in `chrome.storage.local`.
- **Per-tab state** - whether a tab is cloaked, whether WaspLine is manually
  off, and the current PDF reader view are kept in `chrome.storage.session`.
- **Page content** - text, links, images, and PDFs are read and modified in the
  page or reader tab. No page content is uploaded anywhere.
- **Local PDFs** - files chosen with the file picker or drag and drop are read
  locally with the File API and never leave the browser.

Uninstalling the extension removes its extension storage through the browser's
normal cleanup.

## Network activity

The extension does not make analytics, telemetry, advertising, update-check, or
account requests. Network traffic is limited to what the browser already does
to load the page or PDF you opened.

PDFs are fetched by the browser from their original URL, then rendered by the
bundled PDF.js build inside the extension. The reader does not proxy or upload
the document.

## Permissions

| Permission | Why it is needed |
| --- | --- |
| Host access (`http://*/*`, `https://*/*`, `file:///*`) | Apply the cloak and WaspLine on any page, and notice top-level PDF responses. |
| `webRequest` | Read PDF response headers (`Content-Type`, `Content-Disposition`) to decide whether to redirect a tab to the reader. This is observational only; requests are not modified or blocked. |
| `tabs` | Redirect a PDF tab to the reader, track per-tab state, and offer the context-menu action. |
| `storage` | Save settings locally and keep session state. |
| `unlimitedStorage` | Avoid quota failures for larger settings and site lists. |
| `scripting` | Inject or message content scripts where the extension needs to act. |
| `contextMenus` | Add the "Open in WaspLine PDF Reader" and DP link/image actions. |
| `activeTab` | Act on the current tab only after a user action. |

## Remote code

All JavaScript is packaged with the extension. PDF.js and its worker, fonts,
CMaps, and WASM assets are bundled under `extension/vendor/pdfjs/`. The
extension does not download or evaluate remote code.

## Third parties

There are no third-party SDKs, trackers, or hosted services in the extension.
The upstream projects and their licenses are listed in [NOTICE.md](NOTICE.md).

## Contact

For privacy questions, open an issue in this repository. Do not include
sensitive page content or personal documents in a public issue.
