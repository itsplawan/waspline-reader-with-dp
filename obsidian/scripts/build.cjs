#!/usr/bin/env node
// Build the Obsidian plugin from ../src into ../main.js.
//
// This file ships in the generated release repository as well as living in the
// monorepo, so it must stand on its own:
//   - the monorepo keeps the shared WaspLine core and PDF.js under
//     extension/js and extension/vendor;
//   - the release repository vendors them under vendor/.
//
// PDF.js runs in a Web Worker. An Obsidian plugin can only install three
// files, so the worker is bundled to an IIFE at build time and embedded in
// main.js as a string; at runtime it becomes a local Blob URL. No extra
// downloads, no network, no eval.
//
// console output is stripped from the shipped bundle: the plugin logs nothing.

const path = require("node:path");
const fs = require("node:fs");

const pluginDir = path.resolve(__dirname, "..");
const manifest = JSON.parse(
  fs.readFileSync(path.join(pluginDir, "manifest.json"), "utf8")
);

const esbuild = require("esbuild");

/** Locate the vendored PDF.js build in either repository layout. */
function findPdfjs() {
  const candidates = [
    path.join(pluginDir, "vendor", "pdfjs"),
    path.join(pluginDir, "..", "extension", "vendor", "pdfjs")
  ];
  return (
    candidates.find((dir) =>
      fs.existsSync(path.join(dir, "build", "pdf.mjs"))
    ) || null
  );
}

/** Compile the PDF.js worker into a single classic script. */
function buildWorker(pdfjsDir) {
  const result = esbuild.buildSync({
    entryPoints: [path.join(pdfjsDir, "build", "pdf.worker.mjs")],
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    target: ["es2020"],
    legalComments: "none",
    drop: ["console"]
  });
  // `drop` removes direct console calls, but the OpenJPEG glue refers to the
  // function as a value (`Module.warn || console.warn`). Keep the no-op branch
  // so the shipped worker still writes nothing to the console.
  return result.outputFiles[0].text.replaceAll(
    "(Module.warn || console.warn)",
    "(Module.warn || (() => {}))"
  );
}

/** Expose the compiled worker as an ordinary ES module export. */
function workerModule(source) {
  return {
    name: "waspline-pdf-worker",
    setup(build) {
      build.onResolve({ filter: /^virtual:pdf-worker$/ }, () => ({
        path: "pdf-worker",
        namespace: "waspline-pdf-worker"
      }));
      build.onLoad(
        { filter: /.*/, namespace: "waspline-pdf-worker" },
        () => ({
          contents: `export default ${JSON.stringify(source)};`,
          loader: "js"
        })
      );
    }
  };
}

async function main() {
  const pdfjs = findPdfjs();
  const plugins = [];
  if (pdfjs) {
    plugins.push(workerModule(buildWorker(pdfjs)));
  }

  const outfile = path.join(pluginDir, "main.js");
  await esbuild.build({
    entryPoints: [path.join(pluginDir, "src", "main.js")],
    outfile,
    bundle: true,
    format: "cjs",
    platform: "browser",
    target: ["es2020"],
    external: ["obsidian"],
    legalComments: "none",
    sourcemap: false,
    drop: ["console"],
    banner: {
      js:
        `/* WaspLine Reader ${manifest.version} — Copyright (C) 2026 Plawan ` +
        `— GPL-3.0-only — built from the WaspLine monorepo. ` +
        `Do not edit directly. */`
    },
    plugins
  });

  const bytes = fs.statSync(outfile).size;
  console.log(
    `Built ${path.relative(process.cwd(), outfile) || "main.js"} (${(
      bytes / 1024
    ).toFixed(1)} KB${pdfjs ? ", PDF.js worker embedded" : ""})`
  );
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
