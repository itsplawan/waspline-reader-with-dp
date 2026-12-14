# Contributing to WaspLine Reader

Thanks for considering a contribution. The plugin is open source under
**GPL-3.0-only**, so anything you contribute is licensed the same way. Keep that
in mind before submitting work you do not own the rights to.

## Where the code lives

The plugin is generated from the
[`waspline-reader-with-dp`](https://github.com/itsplawan/waspline-reader-with-dp)
monorepo, under `obsidian/`. This repository is a buildable mirror of the same
source and is overwritten on every release, so **do not edit files here** — send
pull requests to the monorepo instead.

The plugin depends on two files that are copied in from the monorepo and are
not part of this repository's source tree:

- `src/core.js` → `extension/js/waspline.js` (the shared WaspLine core, also
  shipped in the browser extension);
- `src/pdf-lib.js` → `extension/vendor/pdfjs/build/pdf.mjs` (PDF.js).

If your change touches either, update it in the monorepo.

## Building

The build needs Node.js and `npm`:

```bash
npm ci
npm run build
```

That writes `main.js` from `src/` using the pinned `esbuild` version in the
lockfile. `main.js` is a build artifact and is not committed to this
repository; the release workflow rebuilds it from the committed sources and
lockfile and attaches provenance attestations to it.

The same build runs in the monorepo via `node scripts/build.cjs`.

## Making a change

1. Open an issue in the monorepo describing the bug or feature, if there is not
   one already.
2. Branch from `main` in the monorepo and make your change.
3. Add or update tests under `test/` when behaviour is affected. The smoke test
   (`node test/obsidian-smoke.mjs`) checks that the bundle still loads as a
   plugin and carries the shared core.
4. Update the `obsidian/CHANGELOG.md` for user-visible changes.
5. Verify with a clean build (`npm ci && node scripts/build.cjs`) and the smoke
   test.
6. Open a pull request against the monorepo's `main`.

## Coding notes

- The plugin must keep working in Reading view, the editor and the PDF view on
  desktop and mobile. Keep the bundle size in mind: PDF.js already makes
  `main.js` about 3.5 MB, so avoid pulling in new dependencies.
- The plugin runs entirely inside Obsidian: no network requests, no telemetry,
  no logs. Code paths that would fetch or send anything (including inside
  PDF.js) are deliberately unused, and the automated directory scan reports
  that.
- The PDF view keeps PDF.js's page/text-layer contract and the extension's
  gradient semantics; changes that alter line rhythm or per-glyph colours need
  to match the extension (`extension/js/pdf-reader.js`).

## Releasing

Releases are cut from the monorepo by `scripts/release-obsidian.cjs`, which
stages this repository, pushes it and a version tag, and waits for the tag
triggered workflow. The workflow builds the three release assets, attests
their provenance, and uploads them — nothing is uploaded from a contributor's
machine.
