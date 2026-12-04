# Notices and licensing

This repository is a **personal fork** that combines and adapts several
projects. It does not grant a new license over the upstream work.

## Decreased Productivity

- Author: Andrew Y.
- Upstream: https://github.com/andryou/Decreased-Productivity
- The upstream repository does not include an explicit license file.
- No license is granted here for the Decreased Productivity portions. All
  rights remain with their respective authors. If you redistribute this
  project, verify permission with the upstream author.

## WaspLine Reader

- Author: corollari
- Upstream: https://github.com/corollari/waspline-reader
- License: The Unlicense
- `extension/js/waspline.js` is a substantial rewrite of the original
  WaspLine content script, including reversible DOM handling and a fast
  CSS-gradient mode.

## PDF.js

- Author: Mozilla and contributors
- Upstream: https://github.com/mozilla/pdf.js
- License: Apache-2.0
- The bundled build is in `extension/vendor/pdfjs/`. See
  `extension/vendor/pdfjs/LICENSE`, `extension/vendor/pdfjs/cmaps/LICENSE`,
  and the `LICENSE_*` files under `extension/vendor/pdfjs/standard_fonts/`
  and `extension/vendor/pdfjs/wasm/`.

## Icons

- Wasp icon: Icons8 free icon collection (used by WaspLine Reader).
- Coffee/address-bar icons: Decreased Productivity / dunedhel.

## Changes in this fork

The MV3 port, WaspLine integration, PDF reader, options UI, and build/test
tooling are original changes made for this fork. They are provided as-is for
personal use.