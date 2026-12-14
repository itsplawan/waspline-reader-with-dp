import { Notice, Plugin, TFile } from "obsidian";

// Must be evaluated before PDF.js, which uses Promise.withResolvers() at load.
import "./polyfills.js";

// Shared core: the exact same file the Chrome extension ships. See core.js:
// the monorepo resolves it from extension/js, the release repository from its
// vendored copy.
import "./core.js";

import { mergeSettings, WaspLineSettingTab } from "./settings.js";
import { requestRefresh, teardown } from "./markdown.js";
import {
  openPdf,
  PDF_VIEW_TYPE,
  refreshPdfViews,
  WaspLinePdfView
} from "./pdf.js";

export default class WaspLinePlugin extends Plugin {
  async onload() {
    this.settings = mergeSettings(await this.loadData());

    // Line mode paints inline background layers on reading-view blocks, so it
    // keeps a set of what it touched in order to undo it later. The editor
    // keeps its own set, since its rows are recycled as it scrolls.
    this._wlPainted = new Set();
    this._wlPaintSig = null;
    this._wlBlockSig = new WeakMap();
    this._wlEditorPainted = new Set();
    // Which elements already have a listener/observer from *this* instance.
    // Kept here rather than on the elements, so a reload re-registers them.
    this._wlScrollers = new WeakSet();
    this._wlEditorObservers = new WeakSet();
    this._wlPreviewObservers = new WeakSet();

    this.addSettingTab(new WaspLineSettingTab(this.app, this));

    this.registerView(PDF_VIEW_TYPE, (leaf) => new WaspLinePdfView(leaf, this));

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

    this.addCommand({
      id: "open-pdf",
      name: "Open current PDF with WaspLine Reader",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension.toLowerCase() !== "pdf") return false;
        if (!checking) void openPdf(this, file);
        return true;
      }
    });

    // The native PDF view is opaque to plugins, so a PDF is opened here from
    // the file menu (or the command) and coloured by this view instead.
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile) || file.extension.toLowerCase() !== "pdf") return;
        menu.addItem((item) =>
          item
            .setTitle("Open with WaspLine Reader")
            .setIcon("highlighter")
            .onClick(() => void openPdf(this, file))
        );
      })
    );

    const resurface = () => requestRefresh(this);
    // A view that has just been opened or switched is still laying out when the
    // first event arrives, so schedule one more pass after it settles.
    const resurfaceSoon = () => {
      requestRefresh(this);
      window.clearTimeout(this._wlLate);
      this._wlLate = window.setTimeout(resurface, 140);
    };
    this.registerEvent(this.app.workspace.on("layout-change", resurfaceSoon));
    this.registerEvent(this.app.workspace.on("active-leaf-change", resurfaceSoon));
    this.registerEvent(this.app.workspace.on("file-open", resurfaceSoon));
    this.registerEvent(
      this.app.workspace.on("css-change", () => {
        requestRefresh(this);
        refreshPdfViews(this);
      })
    );

    // The editor is virtualised too: CodeMirror recycles its line elements as
    // the viewport moves, so scrolling and resizing have to repaint. The
    // scrollers themselves are hooked once each view is painted.
    this.registerDomEvent(window, "resize", resurface);

    this.app.workspace.onLayoutReady(resurfaceSoon);
  }

  onunload() {
    this._wlOff = true;
    window.clearTimeout(this._wlLate);
    teardown(this);
  }

  async saveSettings() {
    await this.saveData(this.settings);
    requestRefresh(this);
    refreshPdfViews(this);
  }

  toggle() {
    this.settings.enabled = !this.settings.enabled;
    void this.saveSettings();
    new Notice(`WaspLine ${this.settings.enabled ? "on" : "off"}`);
  }
}
