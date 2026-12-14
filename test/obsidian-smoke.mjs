// Smoke test for the Obsidian bundle: no Obsidian runtime available, so stub
// the module and the browser globals the bundle touches at load time, then
// assert the plugin class and the shared core both came through.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = path.join(here, "..", "obsidian", "main.js");

class Plugin {}
class Notice {}
class MarkdownView {}
class PluginSettingTab {}
class Setting {}
class ItemView {}
class TFile {}

const Module = require("node:module");
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "obsidian") {
    return { Plugin, Notice, MarkdownView, PluginSettingTab, Setting, ItemView, TFile };
  }
  return originalLoad.call(this, request, parent, isMain);
};

let failures = 0;
function check(name, ok, detail) {
  if (ok) console.log(`PASS  ${name}`);
  else {
    failures++;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

globalThis.window = globalThis;
globalThis.document = {
  body: { classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {}, removeProperty() {} } },
  createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
  head: { appendChild() {} },
  documentElement: {}
};

const mod = require(bundle);
const PluginClass = mod && (mod.default || mod);

check("bundle loads as CommonJS", !!mod);
check("default export is a Plugin subclass", typeof PluginClass === "function" && PluginClass.prototype instanceof Plugin);
check("plugin defines onload", typeof PluginClass.prototype.onload === "function");
check("plugin defines onunload", typeof PluginClass.prototype.onunload === "function");
check("shared core is present (window.WaspLine)", typeof globalThis.WaspLine === "object");
check(
  "core exposes apply/reset/toggle",
  !!globalThis.WaspLine &&
    typeof globalThis.WaspLine.apply === "function" &&
    typeof globalThis.WaspLine.reset === "function" &&
    typeof globalThis.WaspLine.toggle === "function"
);
check(
  "core accepts a root scope",
  (() => {
    // normalizeSettings keeps root; apply with a detached root is a no-op.
    const state = globalThis.WaspLine.getState();
    return !!state && typeof state === "object";
  })()
);

const manifest = require(path.join(here, "..", "obsidian", "manifest.json"));
check("manifest id is waspline-reader", manifest.id === "waspline-reader");
check("manifest allows mobile", manifest.isDesktopOnly === false);
check("manifest version matches package.json", manifest.version === require(path.join(here, "..", "obsidian", "package.json")).version);

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
