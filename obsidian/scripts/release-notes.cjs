#!/usr/bin/env node
// Print the CHANGELOG section for a version. The release command uses this for
// the GitHub release body, and the mirror repository's workflow runs it too, so
// a CI-cut release and a local one carry identical notes.
//
//   node scripts/release-notes.cjs           # version from manifest.json
//   node scripts/release-notes.cjs 0.2.0

const fs = require("node:fs");
const path = require("node:path");

/** The changelog body under `## <version>`, without the heading. */
function notesFor(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) =>
    new RegExp(`^##\\s+${version.replace(/\./g, "\\.")}\\s*$`).test(line)
  );
  if (start < 0) return `WaspLine Reader ${version}`;
  const body = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    body.push(lines[i]);
  }
  return body.join("\n").trim() || `WaspLine Reader ${version}`;
}

module.exports = { notesFor };

if (require.main === module) {
  const dir = path.resolve(__dirname, "..");
  const version =
    process.argv[2] ||
    JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).version;
  const changelog = fs.readFileSync(path.join(dir, "CHANGELOG.md"), "utf8");
  process.stdout.write(notesFor(changelog, version) + "\n");
}
