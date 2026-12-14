import { Notice, Plugin, TFile, setIcon } from "obsidian";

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

    this.setupFloatingButton();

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
    if (this._wlFab) {
      this._wlFab.remove();
      this._wlFab = null;
    }
    teardown(this);
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.updateFab();
    requestRefresh(this);
    refreshPdfViews(this);
  }

  toggle() {
    this.settings.enabled = !this.settings.enabled;
    void this.saveSettings();
    new Notice(`WaspLine ${this.settings.enabled ? "on" : "off"}`);
  }

  /**
   * A small floating button: for a PDF it opens the file in the WaspLine PDF
   * view (replacing Obsidian's native tab, so no duplicate is left behind);
   * for a note it toggles the WaspLine effect.
   */
  setupFloatingButton() {
    const btn = document.body.createEl("button", {
      cls: "wl-fab",
      attr: { type: "button", "aria-label": "WaspLine Reader" }
    });
    this._wlFabIcon = btn.createSpan({ cls: "wl-fab-icon" });
    this._wlFab = btn;

    this.registerDomEvent(btn, "click", () => this.activateReader());

    // The icon follows the active file; show the button only when it can act.
    const sync = () => this.updateFab();
    this.registerEvent(this.app.workspace.on("active-leaf-change", sync));
    this.registerEvent(this.app.workspace.on("file-open", sync));
    this.registerEvent(this.app.workspace.on("layout-change", sync));
    this.updateFab();
  }

  /** The active file, when it is something the floating button can handle. */
  activeTarget() {
    const workspace = this.app.workspace;
    let file = workspace.getActiveFile();
    if (!(file instanceof TFile)) {
      // Views that are not file-backed (our own PDF view, for one) still expose
      // the file through their state.
      const view = workspace.activeLeaf && workspace.activeLeaf.view;
      if (view) {
        if (view.file instanceof TFile) file = view.file;
        else {
          const state = typeof view.getState === "function" ? view.getState() : null;
          if (state && state.file) file = this.app.vault.getAbstractFileByPath(state.file);
        }
      }
    }
    if (!(file instanceof TFile)) return null;
    const ext = file.extension.toLowerCase();
    if (ext === "pdf") return { file, kind: "pdf" };
    if (ext === "md" || ext === "markdown") return { file, kind: "markdown" };
    return null;
  }

  updateFab() {
    const btn = this._wlFab;
    if (!btn) return;
    const show = this.settings.showFab !== false && !!this.activeTarget();
    btn.classList.toggle("is-hidden", !show);
    const target = this.activeTarget();
    const icon = !target ? "highlighter" : target.kind === "pdf" ? "file-text" : "highlighter";
    if (this._wlFabIcon && this._wlFabIcon.dataset.icon !== icon) {
      this._wlFabIcon.empty();
      setIcon(this._wlFabIcon, icon);
      this._wlFabIcon.dataset.icon = icon;
    }
    const label =
      target && target.kind === "pdf"
        ? "Open this PDF with WaspLine Reader"
        : "Toggle WaspLine";
    btn.setAttribute("title", label);
    btn.setAttribute("aria-label", label);
  }

  activateReader() {
    const target = this.activeTarget();
    if (!target) return;
    if (target.kind === "pdf") void openPdf(this, target.file);
    else this.toggle();
  }
}
