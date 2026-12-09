// Extracts the changelog section for a version so the release workflow can
// use it as the GitHub release body. Hard-wrapped source lines are reflowed
// into paragraphs/list items, otherwise GitHub renders each newline as a
// line break and the notes look ragged with a big gap on the right.
// Usage: node scripts/release-notes.cjs [version] [output-path]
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

/**
 * Join the changelog's hard-wrapped lines back into single logical blocks:
 * one line per bullet/heading, and blank lines between paragraphs.
 */
function reflow(sectionLines) {
  const out = [];
  let inFence = false;
  for (const raw of sectionLines) {
    const line = raw.replace(/[ \t]+$/, "");
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (!line.trim()) {
      out.push("");
      continue;
    }
    const isBlockStart =
      /^\s*([-*+]|\d+[.)])\s+/.test(line) ||
      /^\s*#{1,6}\s/.test(line) ||
      /^\s*>/.test(line) ||
      /^\s*\|/.test(line);
    if (isBlockStart || out.length === 0) {
      out.push(line);
      continue;
    }
    // Continuation of the previous block: append with a space.
    let i = out.length - 1;
    while (i >= 0 && out[i] === "") i--;
    if (i < 0) {
      out.push(line);
      continue;
    }
    out[i] = out[i].replace(/\s+$/, "") + " " + line.trim();
  }
  return out.join("\n").trim();
}

const body = reflow(lines.slice(start + 1, end));
const outPath = process.argv[3] || path.join(root, "release-notes.md");
fs.writeFileSync(outPath, body + "\n");
console.log(body);