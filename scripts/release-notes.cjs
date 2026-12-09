// Extracts the changelog section for a version so the release workflow can
// use it as the GitHub release body. Usage:
//   node scripts/release-notes.cjs [version] [output-path]
// Defaults to the manifest version and ./release-notes.md.

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "extension/manifest.json"), "utf8")
);
const version = process.argv[2] || manifest.version;
const lines = fs
  .readFileSync(path.join(root, "CHANGELOG.md"), "utf8")
  .split(/\r?\n/);

const start = lines.findIndex((line) => line.startsWith(`## ${version}`));
if (start < 0) {
  console.error(`No changelog entry for ${version}`);
  process.exit(1);
}

let end = start + 1;
while (end < lines.length && !/^## /.test(lines[end])) end++;

const body = lines.slice(start + 1, end).join("\n").trim();
const outPath = process.argv[3] || path.join(root, "release-notes.md");
fs.writeFileSync(outPath, body + "\n");
console.log(body);