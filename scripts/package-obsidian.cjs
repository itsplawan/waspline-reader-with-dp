#!/usr/bin/env node
// Assemble the files Obsidian and BRAT expect into dist/obsidian/.
// Does not zip: the mirror repo commits these files and attaches them to a
// release, so a plain folder is the useful artifact.

const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const pluginDir = path.join(root, "obsidian");
const outDir = path.join(root, "dist", "obsidian");

execFileSync(process.execPath, [path.join(__dirname, "build-obsidian.cjs")], {
  stdio: "inherit"
});

const files = ["manifest.json", "main.js", "styles.css", "versions.json", "README.md", "LICENSE", "NOTICE.md", "CONTRIBUTING.md"];
for (const name of files) {
  const from = path.join(pluginDir, name);
  if (!fs.existsSync(from)) {
    console.error(`Missing ${from}`);
    process.exit(1);
  }
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
for (const name of files) {
  fs.copyFileSync(path.join(pluginDir, name), path.join(outDir, name));
}

const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, "manifest.json"), "utf8"));
console.log(`Packaged ${manifest.id}@${manifest.version} -> ${path.relative(root, outDir)}`);
for (const name of files) {
  const bytes = fs.statSync(path.join(outDir, name)).size;
  console.log(`  ${name} (${(bytes / 1024).toFixed(1)} KB)`);
}
