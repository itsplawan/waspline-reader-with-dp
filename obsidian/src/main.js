import { Notice, Plugin } from "obsidian";

// Shared core: the exact same file the Chrome extension ships. esbuild inlines
// it at build time, so core improvements here reach the plugin automatically.
import "../../extension/js/waspline.js";

import { mergeSettings, WaspLineSettingTab } from "./settings.js";
import { requestRefresh, teardown } from "./markdown.js";

export default class WaspLinePlugin extends Plugin {
  async onload() {
    this.settings = mergeSettings(await this.loadData());

    // Line mode paints inline background layers on reading-view blocks, so it
    // keeps a set of what it touched in order to undo it later.
    this._wlPainted = new Set();
    this._wlPaintSig = null;

    this.addSettingTab(new WaspLineSettingTab(this.app, this));

    this.addRibbonIcon("highlighter", "Toggle WaspLine", () => this.toggle());

    this.addCommand({
      id: "toggle",
      name: "Toggle WaspLine",
      callback: () => this.toggle()
    });

    this.addCommand({
      id: "refresh",
      name: "Re-apply WaspLine",
      callback: () => requestRefresh(this)
    });

    const resurface = () => requestRefresh(this);
    this.registerEvent(this.app.workspace.on("layout-change", resurface));
    this.registerEvent(this.app.workspace.on("active-leaf-change", resurface));
    this.registerEvent(this.app.workspace.on("file-open", resurface));

    this.app.workspace.onLayoutReady(resurface);
  }

  onunload() {
    teardown(this);
  }

  async saveSettings() {
    await this.saveData(this.settings);
    requestRefresh(this);
  }

  toggle() {
    this.settings.enabled = !this.settings.enabled;
    void this.saveSettings();
    new Notice(`WaspLine ${this.settings.enabled ? "on" : "off"}`);
  }
}
