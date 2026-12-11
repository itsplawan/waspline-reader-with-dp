# Notices and licensing

WaspLine Reader for Obsidian is licensed under the **GNU General Public
License, version 3 only** (GPL-3.0-only). See [`LICENSE`](LICENSE).

Copyright (C) 2026 Plawan.

You may copy, modify and distribute the plugin under the GPL, provided that:

- derivative works are distributed under the same license;
- copyright and license notices are kept;
- the complete corresponding source is made available.

This repository is generated from the WaspLine monorepo and contains the
plugin's source so those terms can be met. The license applies to the Obsidian
plugin in this repository. Other parts of the monorepo (the browser extension
and the bundled upstream projects) keep their own terms.

## WaspLine core

- Author: corollari
- Upstream: <https://github.com/corollari/waspline-reader>
- License: The Unlicense
- `vendor/waspline.js` is a substantial rewrite of the original WaspLine
  content script. The upstream work is public domain; this plugin's
  modifications to it are licensed under GPL-3.0-only.

## PDF.js (planned)

- Author: Mozilla and contributors
- Upstream: <https://github.com/mozilla/pdf.js>
- License: Apache-2.0
- PDF.js is Apache-2.0, which is compatible with GPL-3.0. When the PDF view
  ships, its license text and notices will be included in this repository and
  in the bundle.

## Generated repository

This repository is generated from
[`itsplawan/waspline-reader-with-dp`](https://github.com/itsplawan/waspline-reader-with-dp)
(the `obsidian/` folder). Do not edit it directly: changes go to the monorepo
and are published by the release script.
