// Strip a leading UTF-8 BOM from plugin files. A BOM inside styles.css becomes
// a U+FEFF character in the stylesheet text, which turns the first selector
// into "\uFEFF body ..." and quietly kills that rule. JSON files with a BOM
// fail to parse outright.
const fs = require("node:fs");
const path = require("node:path");

const dirs = [
  path.resolve(__dirname, "..", "obsidian"),
  process.argv[2] || ""
].filter(Boolean);

const skip = new Set(["node_modules", "main.js"]);

let changed = 0;
for (const dir of dirs) {
  if (!fs.existsSync(dir)) continue;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (skip.has(entry.name)) continue;
    const file = path.join(dir, entry.name);
    const text = fs.readFileSync(file, "utf8");
    if (text.charCodeAt(0) === 0xfeff) {
      fs.writeFileSync(file, text.slice(1), "utf8");
      console.log(`stripped BOM: ${file}`);
      changed++;
    }
  }
}

console.log(changed ? `${changed} file(s) fixed` : "no BOM found");
