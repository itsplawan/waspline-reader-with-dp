#!/usr/bin/env node
// Monorepo entry point. The build lives with the plugin so the generated
// release repository can run exactly the same script.
require(require("node:path").join(__dirname, "..", "obsidian", "scripts", "build.cjs"));
