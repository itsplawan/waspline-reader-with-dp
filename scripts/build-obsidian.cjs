#!/usr/bin/env node
// Build the Obsidian plugin from obsidian/src into obsidian/main.js.
//
// The shared WaspLine core is resolved straight out of extension/js at build
// time (no copy step), so improvements to the Chrome core land in the plugin
// build automatically.

const path = require("node:path");
const fs = require("node:fs");
const { createRequire } = require("node:module");

const root = path.resolve(__dirname, "..");
const pluginDir = path.join(root, "obsidian");
const manifestPath = path.join(pluginDir, "manifest.json");

if (!fs.existsSync(manifestPath)) {
  console.error(`Missing ${manifestPath}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

const requireFromPlugin = createRequire(path.join(pluginDir, "package.json"));
let esbuild;
try {
  esbuild = requireFromPlugin("esbuild");
} catch {
  console.error("esbuild is not installed. Run:  npm install --prefix obsidian");
  process.exit(1);
}

const outfile = path.join(pluginDir, "main.js");

const result = esbuild.buildSync({
  entryPoints: [path.join(pluginDir, "src", "main.js")],
  outfile,
  bundle: true,
  format: "cjs",
  platform: "browser",
  target: ["es2020"],
  external: ["obsidian"],
  legalComments: "none",
  sourcemap: false,
  metafile: true,
  banner: {
    js: `/* WaspLine Reader ${manifest.version} — Copyright (C) 2026 Plawan — GPL-3.0-only — built from the WaspLine monorepo. Do not edit directly. */`
  }
});

void result;
const bytes = fs.statSync(outfile).size;
console.log(`Built ${path.relative(root, outfile)} (${(bytes / 1024).toFixed(1)} KB)`);
