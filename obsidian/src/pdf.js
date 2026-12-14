import { ItemView, TFile } from "obsidian";
import {
  getDocument,
  PasswordResponses,
  PDFWorker,
  TextLayer
} from "./pdf-lib.js";
import workerSource from "virtual:pdf-worker";
import {
  fadePercent,
  mixRgb,
  pagePalette,
  rgbCss
} from "./markdown.js";

export const PDF_VIEW_TYPE = "waspline-pdf";

// Pages are rendered when they come this close to the viewport. The canvas is
// the expensive part, so a page is only painted once it is about to be seen.
const PAGE_MARGIN = "1000px 0px";

// A page bitmap is capped so deep zoom on a large page cannot exhaust memory.
const MAX_CANVAS_PIXELS = 16 * 1024 * 1024;
const MIN_SCALE = 0.25;
const MAX_SCALE = 5;

// The worker is compiled by the build into a string; one Blob URL is shared by
// every PDF this session opens. It is local: nothing is fetched.
let workerBlobUrl = null;
function workerUrl() {
  if (!workerBlobUrl) {
    workerBlobUrl = URL.createObjectURL(
      new Blob([workerSource], { type: "text/javascript" })
    );
  }
  return workerBlobUrl;
}

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

/** Human-readable reason, without leaking library internals into the UI. */
function describeError(err) {
  const name = err && err.name;
  if (name === "PasswordException") return "This PDF is password-protected.";
  if (name === "InvalidPDFException") return "This file is not a valid PDF.";
  if (name === "MissingPDFException") return "The PDF file could not be found.";
  return "The PDF could not be opened.";
}

/**
 * The PDF view, modelled on the extension's layout reader.
 *
 * Every page is painted by PDF.js exactly as it was authored (canvas), with a
 * transparent text layer on top for selection. WaspLine is then baked into the
 * canvas by colouring each glyph as PDF.js draws it, so the original page
 * layout, fonts and images stay intact — important for scripts such as
 * Devanagari, which do not survive text extraction and reflow.
 *
 * The rhythm restarts on every page, matching the extension: the first line of
 * a page starts the two-line colour cycle.
 */
export class WaspLinePdfView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.file = null;
    this.pdf = null;
    this.loadingTask = null;
    this.worker = null;
    this.entries = [];
    this.observer = null;
    this.resizeObserver = null;
    this.token = 0;
    this.layoutToken = 0;
    this.scroller = null;
    this.toolbar = null;
    this.prevButton = null;
    this.nextButton = null;
    this.pageInput = null;
    this.pageCount = null;
    this.zoomLabel = null;
    this.fitButton = null;
    this.waspButton = null;
    this.invertButton = null;
    this.scale = 1;
    this.fitMode = true;
    this._previewFrame = 0;
    this._pendingPreview = null;
    this.defaultDims = { w: 612, h: 792 };
    this.dims = {};
    this._colorSig = null;
    this._labelTimer = 0;
    this._resizeTimer = 0;
  }

  getViewType() {
    return PDF_VIEW_TYPE;
  }

  getDisplayText() {
    return this.file ? this.file.basename : "PDF";
  }

  getIcon() {
    return "file-text";
  }

  async onOpen() {
    this.contentEl.addClass("wl-pdf");

    this.toolbar = this.contentEl.createDiv({ cls: "wl-pdf-toolbar" });

    const brand = this.toolbar.createDiv({ cls: "wl-pdf-brand" });
    brand.createSpan({ cls: "wl-pdf-brand-mark", text: "\u224B" });
    brand.createSpan({ cls: "wl-pdf-brand-text", text: "WaspLine PDF" });

    // Page navigation: prev, jump-to-page, / total, next — like the extension.
    const navGroup = this.toolbar.createDiv({ cls: "wl-pdf-group" });
    this.prevButton = navGroup.createEl("button", {
      cls: "wl-pdf-btn wl-pdf-icon",
      text: "\u2039",
      attr: {
        type: "button",
        "aria-label": "Previous page",
        title: "Previous page"
      }
    });
    this.pageInput = navGroup.createEl("input", {
      cls: "wl-pdf-page-input",
      attr: {
        type: "number",
        min: "1",
        value: "1",
        "aria-label": "Current page number",
        title: "Jump to page"
      }
    });
    this.pageCount = navGroup.createSpan({ cls: "wl-pdf-pages", text: "/ 0" });
    this.nextButton = navGroup.createEl("button", {
      cls: "wl-pdf-btn wl-pdf-icon",
      text: "\u203A",
      attr: {
        type: "button",
        "aria-label": "Next page",
        title: "Next page"
      }
    });

    const zoomGroup = this.toolbar.createDiv({ cls: "wl-pdf-group" });
    const zoomOut = zoomGroup.createEl("button", {
      cls: "wl-pdf-btn wl-pdf-icon",
      text: "\u2212",
      attr: { type: "button", "aria-label": "Zoom out" }
    });
    this.zoomLabel = zoomGroup.createSpan({ cls: "wl-pdf-zoom" });
    const zoomIn = zoomGroup.createEl("button", {
      cls: "wl-pdf-btn wl-pdf-icon",
      text: "+",
      attr: { type: "button", "aria-label": "Zoom in" }
    });
    this.fitButton = zoomGroup.createEl("button", {
      cls: "wl-pdf-btn wl-pdf-fit",
      text: "Fit width",
      attr: { type: "button" }
    });

    // Reading effects: the same toggles the extension's top bar carries.
    const effectsGroup = this.toolbar.createDiv({
      cls: "wl-pdf-group wl-pdf-grow"
    });
    this.waspButton = effectsGroup.createEl("button", {
      cls: "wl-pdf-btn wl-pdf-toggle",
      text: "WaspLine",
      attr: {
        type: "button",
        "aria-pressed": "true",
        title: "Toggle the reading gradient"
      }
    });
    this.invertButton = effectsGroup.createEl("button", {
      cls: "wl-pdf-btn wl-pdf-toggle",
      text: "Invert",
      attr: {
        type: "button",
        "aria-pressed": "false",
        title: "Invert the page colours without changing the Obsidian theme"
      }
    });

    this.registerDomEvent(zoomOut, "click", () => {
      this.setScale(this.scale / 1.2);
    });
    this.registerDomEvent(zoomIn, "click", () => {
      this.setScale(this.scale * 1.2);
    });
    this.registerDomEvent(this.fitButton, "click", () => {
      this.fitWidth();
    });
    this.registerDomEvent(this.prevButton, "click", () => this.stepPage(-1));
    this.registerDomEvent(this.nextButton, "click", () => this.stepPage(1));
    this.registerDomEvent(this.pageInput, "change", () => {
      this.scrollToPage(this.pageInput.value);
    });
    this.registerDomEvent(this.pageInput, "keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        this.scrollToPage(this.pageInput.value);
        this.pageInput.blur();
      }
    });
    this.registerDomEvent(this.waspButton, "click", () => this.toggleWasp());
    this.registerDomEvent(this.invertButton, "click", () => this.toggleInvert());

    this.scroller = this.contentEl.createDiv({ cls: "wl-pdf-scroll" });
    this.registerDomEvent(
      this.scroller,
      "scroll",
      () => this.scheduleLabel(),
      { passive: true }
    );
    this.wireGestures();
    this.applyInvert();

    // A sidebar toggle or a window resize changes how much width a page has.
    // In fit-width mode the document follows it; in manual zoom it does not.
    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver(() => {
        if (!this.fitMode || !this.scroller) return;
        if (this.scroller.clientWidth < 80) return;
        window.clearTimeout(this._resizeTimer);
        this._resizeTimer = window.setTimeout(() => {
          if (!this.fitMode || !this.pdf || !this.scroller) return;
          const next = this.fitScale();
          if (Math.abs(next - this.scale) > 0.005) this.rebuild(next);
        }, 180);
      });
      this.resizeObserver.observe(this.scroller);
    }

    if (this.file) await this.load();
  }

  getState() {
    return { file: this.file ? this.file.path : "" };
  }

  async setState(state, result) {
    const path = state && state.file;
    const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
    this.file = file instanceof TFile ? file : null;
    if (this.file) {
      await this.load();
    } else {
      this.token++;
      this.layoutToken++;
      this.teardownDocument();
      this.showState("No PDF selected.");
    }
  }

  // -------------------------------------------------------------------------
  // Loading
  // -------------------------------------------------------------------------

  async load() {
    if (!this.scroller) return;
    const token = ++this.token;
    this.layoutToken++;
    this.teardownDocument();
    this.entries = [];
    this.dims = {};
    this.scroller.empty();
    this.updatePageLabel();
    this.showState("Opening PDF\u2026");

    let data;
    try {
      data = await this.app.vault.readBinary(this.file);
    } catch {
      if (token === this.token) this.showState("The PDF file could not be read.");
      return;
    }
    if (token !== this.token) return;

    this.worker = new Worker(workerUrl());
    const worker = new PDFWorker({ port: this.worker, verbosity: 0 });

    let task;
    try {
      task = getDocument({
        data: new Uint8Array(data),
        worker,
        useSystemFonts: true,
        useWorkerFetch: false,
        verbosity: 0
      });
    } catch (err) {
      this.showState(describeError(err));
      return;
    }

    this.loadingTask = task;

    task.onProgress = ({ loaded, total }) => {
      if (token !== this.token || !total) return;
      this.showState(`Opening PDF\u2026 ${Math.round((loaded / total) * 100)}%`);
    };

    task.onPassword = (updatePassword, reason) => {
      if (token !== this.token) return;
      const wrong = reason === PasswordResponses.INCORRECT_PASSWORD;
      const prompt = wrong
        ? "Incorrect password. Enter the password for this PDF:"
        : "This PDF is password-protected. Enter the password:";
      const password = window.prompt(prompt);
      if (password === null) {
        this.token++;
        task.destroy();
        this.showState("This PDF is password-protected.");
        return;
      }
      updatePassword(password);
    };

    try {
      this.pdf = await task.promise;
    } catch (err) {
      if (token !== this.token) return;
      this.showState(describeError(err));
      return;
    }
    if (token !== this.token) return;

    await this.measureDocument(token);
  }

  /** Read page 1's size so placeholders and fit-width are right immediately. */
  async measureDocument(token) {
    try {
      const page = await this.pdf.getPage(1);
      const viewport = page.getViewport({ scale: 1 });
      this.defaultDims = { w: viewport.width, h: viewport.height };
      this.dims[1] = { w: viewport.width, h: viewport.height };
      page.cleanup();
    } catch {
      // Keep the letter-size fallback; pages still render at their own size.
    }
    if (token !== this.token) return;

    this.scale = this.fitScale();
    this.applyToolbar();
    this.buildPages();
    this._colorSig = this.colorSignature();
    this.updatePageLabel();

    // Page 1 fixed the initial layout; the rest arrive in the background so a
    // 400-page document does not shift as pages are scrolled into view.
    void this.loadAllDims(token);
  }

  /** Resolve and cache every page size, resizing still-empty placeholders. */
  async loadAllDims(token) {
    const pdf = this.pdf;
    if (!pdf) return;
    for (let i = 1; i <= pdf.numPages; i++) {
      if (token !== this.token || this.pdf !== pdf) return;
      if (!this.dims[i]) {
        try {
          const page = await pdf.getPage(i);
          if (token !== this.token || this.pdf !== pdf) return;
          const viewport = page.getViewport({ scale: 1 });
          this.dims[i] = { w: viewport.width, h: viewport.height };
        } catch {
          if (token !== this.token || this.pdf !== pdf) return;
          this.dims[i] = { ...this.defaultDims };
        }
      }
      const entry = this.entries[i - 1];
      if (entry && entry.state === "idle") this.sizeEntry(entry);
      // Give scrolling and visible-page renders priority over this sweep.
      if (i % 8 === 0) {
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }
  }

  // -------------------------------------------------------------------------
  // Page layout
  // -------------------------------------------------------------------------

  fitScale() {
    if (!this.scroller) return 1;
    const style = getComputedStyle(this.scroller);
    const pad =
      (parseFloat(style.paddingLeft) || 0) +
      (parseFloat(style.paddingRight) || 0);
    const width = this.scroller.clientWidth || 800;
    const avail = Math.max(200, width - pad);
    return clamp(avail / Math.max(1, this.defaultDims.w), MIN_SCALE, MAX_SCALE);
  }

  buildPages() {
    if (!this.pdf || !this.scroller) return;
    const ltoken = ++this.layoutToken;

    this.disconnectObserver();
    this.cancelPageTasks();
    this.scroller.empty();
    this.entries = [];

    const frag = document.createDocumentFragment();
    for (let i = 1; i <= this.pdf.numPages; i++) {
      const pageEl = document.createElement("div");
      pageEl.className = "wl-pdf-page";
      pageEl.dataset.page = String(i);
      pageEl.setAttribute("role", "region");
      pageEl.setAttribute("aria-label", `Page ${i}`);

      const entry = {
        num: i,
        el: pageEl,
        canvas: null,
        textLayer: null,
        page: null,
        viewport: null,
        cssWidth: 0,
        cssHeight: 0,
        outputScale: 0,
        canvasToken: 0,
        canvasMode: "none",
        canvasTask: null,
        renderTask: null,
        colorized: false,
        lines: null,
        hasText: true,
        state: "idle"
      };
      this.sizeEntry(entry);

      const placeholder = document.createElement("div");
      placeholder.className = "wl-pdf-placeholder";
      placeholder.appendChild(
        Object.assign(document.createElement("div"), {
          className: "wl-pdf-spinner"
        })
      );
      pageEl.appendChild(placeholder);

      frag.appendChild(pageEl);
      this.entries.push(entry);
    }
    this.scroller.appendChild(frag);

    const observer = new IntersectionObserver(
      (observed) => {
        for (const record of observed) {
          if (!record.isIntersecting) continue;
          const entry = this.entries[Number(record.target.dataset.page) - 1];
          if (entry && entry.state === "idle") void this.renderPage(entry);
        }
      },
      { root: this.scroller, rootMargin: PAGE_MARGIN, threshold: 0.01 }
    );
    for (const entry of this.entries) observer.observe(entry.el);
    this.observer = observer;

    // IntersectionObserver is throttled when the window is hidden, so also
    // paint what is close right now. The first page is always worth it.
    requestAnimationFrame(() => {
      if (ltoken === this.layoutToken) this.renderNearby();
    });
    if (this.entries[0]) void this.renderPage(this.entries[0]);
  }

  sizeEntry(entry) {
    const d = this.dims[entry.num] || this.defaultDims;
    entry.el.style.width = `${Math.max(1, Math.round(d.w * this.scale))}px`;
    entry.el.style.height = `${Math.max(1, Math.round(d.h * this.scale))}px`;
    entry.el.style.setProperty("--scale-factor", String(this.scale));
    entry.el.style.setProperty("--user-unit", "1");
  }

  renderNearby() {
    if (!this.scroller || !this.pdf) return;
    const root = this.scroller.getBoundingClientRect();
    const margin = 1000;
    for (const entry of this.entries) {
      if (entry.state !== "idle") continue;
      const r = entry.el.getBoundingClientRect();
      if (r.bottom > root.top - margin && r.top < root.bottom + margin) {
        void this.renderPage(entry);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Rendering
  // -------------------------------------------------------------------------

  canvasOutputScale(viewport) {
    const dpr = window.devicePixelRatio || 1;
    let scale = Math.min(3, Math.max(dpr, 2));
    const pixels =
      Math.max(1, viewport.width) *
      Math.max(1, viewport.height) *
      scale *
      scale;
    if (pixels > MAX_CANVAS_PIXELS) {
      scale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
    }
    return scale;
  }

  async renderPage(entry) {
    if (!this.pdf || entry.state !== "idle") return;
    entry.state = "rendering";
    const token = this.token;
    const ltoken = this.layoutToken;

    try {
      const page = await this.pdf.getPage(entry.num);
      if (token !== this.token || ltoken !== this.layoutToken) return;
      entry.page = page;

      const viewport = page.getViewport({ scale: this.scale });
      entry.viewport = viewport;
      entry.cssWidth = viewport.width;
      entry.cssHeight = viewport.height;
      entry.el.style.width = `${Math.round(viewport.width)}px`;
      entry.el.style.height = `${Math.round(viewport.height)}px`;
      entry.el.style.setProperty("--scale-factor", String(this.scale));

      const canvas = document.createElement("canvas");
      const outputScale = this.canvasOutputScale(viewport);
      entry.outputScale = outputScale;
      canvas.width = Math.floor(viewport.width * outputScale);
      canvas.height = Math.floor(viewport.height * outputScale);
      entry.canvas = canvas;

      // First paint the page as authored. The WaspLine pass follows the text
      // layer, because the line map is measured from those spans.
      await this.renderCanvas(entry, "normal");
      if (token !== this.token || ltoken !== this.layoutToken) return;

      let hasText = false;
      try {
        const textContent = await page.getTextContent();
        if (token !== this.token || ltoken !== this.layoutToken) return;
        hasText = Array.isArray(textContent.items)
          ? textContent.items.some(
              (item) =>
                item && typeof item.str === "string" && item.str.trim() !== ""
            )
          : false;

        const textLayerDiv = document.createElement("div");
        textLayerDiv.className = "textLayer";
        textLayerDiv.dir = textContent.dir || "ltr";
        entry.el.appendChild(textLayerDiv);
        entry.textLayer = textLayerDiv;

        if (hasText) {
          const textLayer = new TextLayer({
            textContentSource: textContent,
            container: textLayerDiv,
            viewport
          });
          await textLayer.render();
          if (token !== this.token || ltoken !== this.layoutToken) return;
        }
      } catch {
        // The text layer is best effort: the canvas still shows the page.
      }
      entry.hasText = hasText;

      if (this.wantsColor() && hasText) {
        entry.lines = this.buildLines(entry);
        if (entry.lines.length) {
          await this.colorizeEntry(entry, true);
          if (token !== this.token || ltoken !== this.layoutToken) return;
        }
      }

      entry.el.insertBefore(canvas, entry.el.firstChild);
      const placeholder = entry.el.querySelector(".wl-pdf-placeholder");
      if (placeholder) placeholder.remove();

      if (!hasText) {
        const badge = document.createElement("div");
        badge.className = "wl-pdf-badge";
        badge.textContent = "Scanned page \u2014 shown as an image";
        entry.el.appendChild(badge);
      }

      entry.state = "done";
      entry.renderTask = null;
      this.scheduleLabel();
    } catch (err) {
      if (err && err.name === "RenderingCancelledException") {
        entry.state = "idle";
        return;
      }
      entry.state = "error";
      const placeholder = entry.el.querySelector(".wl-pdf-placeholder");
      if (placeholder) {
        placeholder.textContent = "This page could not be rendered.";
        placeholder.classList.add("wl-pdf-page-error");
      }
    }
  }

  /**
   * Render (or repaint) one page canvas.
   *
   * `normal` paints PDF.js's own colours. `color` temporarily wraps the
   * context's fillText so each glyph is drawn with its line's gradient colour;
   * the gradient therefore lives inside the canvas and the glyphs stay exact.
   */
  async renderCanvas(entry, mode) {
    if (!this.pdf || !entry.canvas) return false;
    const token = this.token;
    const ltoken = this.layoutToken;
    const taskToken = ++entry.canvasToken;

    if (entry.canvasTask) {
      try {
        entry.canvasTask.cancel();
      } catch {
        // already finished
      }
      entry.canvasTask = null;
    }

    let restoreFillText = null;
    try {
      const page = entry.page || (entry.page = await this.pdf.getPage(entry.num));
      if (
        token !== this.token ||
        ltoken !== this.layoutToken ||
        taskToken !== entry.canvasToken
      ) {
        return false;
      }

      const viewport = entry.viewport || page.getViewport({ scale: this.scale });
      const outputScale = entry.outputScale || this.canvasOutputScale(viewport);
      const transform = [outputScale, 0, 0, outputScale, 0, 0];
      const ctx = entry.canvas.getContext("2d", { alpha: false });
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height);

      if (mode === "color" && entry.lines && entry.lines.length) {
        const deviceScale =
          entry.canvas.width / Math.max(1, entry.cssWidth || viewport.width);
        restoreFillText = this.installTextColorizer(
          ctx,
          entry.lines,
          deviceScale
        );
      }

      const task = page.render({
        canvasContext: ctx,
        viewport,
        transform,
        background: "rgb(255,255,255)"
      });
      entry.canvasTask = task;
      await task.promise;

      if (
        token !== this.token ||
        ltoken !== this.layoutToken ||
        taskToken !== entry.canvasToken
      ) {
        return false;
      }

      entry.canvasMode = mode;
      entry.colorized = mode === "color";
      entry.el.dataset.wasp = entry.colorized ? "1" : "0";
      return true;
    } catch (err) {
      if (err && err.name !== "RenderingCancelledException") {
        entry.canvasMode = "none";
      }
      return false;
    } finally {
      if (restoreFillText) restoreFillText();
      if (taskToken === entry.canvasToken) entry.canvasTask = null;
    }
  }

  /** Paint WaspLine colours into an already-rendered page. */
  async colorizeEntry(entry, force = false) {
    if (!entry.canvas || !entry.textLayer || !entry.hasText) return false;
    if (entry.colorized && !force) return true;

    if (!entry.lines || entry.lines.length === 0) {
      entry.lines = this.buildLines(entry);
      if (entry.lines.length === 0) return false;
    } else {
      this.refreshLinePalettes(entry.lines);
    }

    if (!this.wantsColor()) return false;
    return this.renderCanvas(entry, "color");
  }

  /** Restore PDF.js's own text colours. */
  async decolorizeEntry(entry) {
    if (!entry.colorized && entry.canvasMode === "normal") return true;
    return this.renderCanvas(entry, "normal");
  }

  wantsColor() {
    return (
      this.plugin.settings.enabled &&
      fadePercent(this.plugin.settings.gradientSize) > 0
    );
  }

  // -------------------------------------------------------------------------
  // Line geometry and per-glyph colour
  // -------------------------------------------------------------------------

  /**
   * Return true when the dominant colour behind a text line is dark.
   *
   * Thin bands just outside the line box are sampled, so white glyphs on a dark
   * banner do not bias the result; if a page is too tightly cropped for that,
   * the line box itself is sampled instead.
   */
  lineBackgroundIsDark(canvas, cssWidth, cssHeight, left, top, right, bottom) {
    if (!canvas || !cssWidth || !cssHeight) return null;
    const sx = canvas.width / cssWidth;
    const sy = canvas.height / cssHeight;
    const pad = clamp((bottom - top) * 0.35, 2, 6);

    const bands = [
      [left - pad, top - pad, right + pad, top - 1],
      [left - pad, bottom + 1, right + pad, bottom + pad],
      [left - pad, top, left - 1, bottom],
      [right + 1, top, right + pad, bottom]
    ];

    const bins = [0, 0, 0, 0, 0, 0, 0, 0];
    let samples = 0;
    const addBand = (x0, y0, x1, y1) => {
      const x = clamp(Math.floor(x0 * sx), 0, canvas.width - 1);
      const y = clamp(Math.floor(y0 * sy), 0, canvas.height - 1);
      const w = clamp(Math.ceil((x1 - x0) * sx), 0, canvas.width - x);
      const h = clamp(Math.ceil((y1 - y0) * sy), 0, canvas.height - y);
      if (w <= 0 || h <= 0) return;
      try {
        const data = canvas.getContext("2d").getImageData(x, y, w, h).data;
        const stride = Math.max(4, Math.floor((w * h) / 1200) * 4);
        for (let i = 0; i < data.length; i += stride) {
          const lum = (data[i] + data[i + 1] + data[i + 2]) / 765;
          bins[Math.min(7, Math.floor(lum * 8))]++;
          samples++;
        }
      } catch {
        // Ignore a band that cannot be read.
      }
    };

    try {
      for (const [x0, y0, x1, y1] of bands) addBand(x0, y0, x1, y1);
      if (samples < 40) addBand(left, top, right, bottom);
      if (samples < 10) return null;
      let best = 0;
      for (let i = 1; i < bins.length; i++) {
        if (bins[i] > bins[best]) best = i;
      }
      return (best + 0.5) / bins.length < 0.45;
    } catch {
      return null;
    }
  }

  /**
   * Build the visual line map from the PDF.js text layer. The text layer already
   * groups glyph runs into lines, so its spans give the geometry; the page
   * canvas is then sampled around each line to choose a light or dark palette.
   */
  buildLines(entry) {
    const textLayerDiv = entry.textLayer;
    if (!textLayerDiv || !entry.canvas) return [];

    const pageRect = entry.el.getBoundingClientRect();
    const spans = Array.from(textLayerDiv.querySelectorAll("span")).filter(
      (span) =>
        !span.classList.contains("markedContent") &&
        span.textContent &&
        span.textContent.trim() !== ""
    );
    if (spans.length === 0) return [];

    const items = spans.map((span) => {
      const r = span.getBoundingClientRect();
      let left = r.left - pageRect.left;
      let top = r.top - pageRect.top;
      let width = r.width;
      let height = r.height;
      if (!width || !height) {
        left = span.offsetLeft;
        top = span.offsetTop;
        width = span.offsetWidth;
        height = span.offsetHeight;
      }
      return { left, right: left + width, top, bottom: top + height, height };
    });

    const heights = items
      .map((item) => item.height)
      .filter((height) => height > 0)
      .sort((a, b) => a - b);
    const medianHeight = heights.length
      ? heights[Math.floor(heights.length / 2)]
      : 10;
    const tolerance = Math.max(2, medianHeight * 0.55);

    items.sort((a, b) => a.top - b.top || a.left - b.left);

    const groups = [];
    for (const item of items) {
      const last = groups[groups.length - 1];
      const midY = (item.top + item.bottom) / 2;
      if (last && Math.abs(last.midY - midY) <= tolerance) {
        last.left = Math.min(last.left, item.left);
        last.right = Math.max(last.right, item.right);
        last.top = Math.min(last.top, item.top);
        last.bottom = Math.max(last.bottom, item.bottom);
        last.midY = (last.top + last.bottom) / 2;
      } else {
        groups.push({
          left: item.left,
          right: item.right,
          top: item.top,
          bottom: item.bottom,
          midY
        });
      }
    }

    const cssWidth = entry.cssWidth || entry.el.offsetWidth;
    const cssHeight = entry.cssHeight || entry.el.offsetHeight;
    const lines = groups.map((line, index) => {
      let isDark = this.lineBackgroundIsDark(
        entry.canvas,
        cssWidth,
        cssHeight,
        line.left,
        line.top,
        line.right,
        line.bottom
      );
      if (isDark == null) isDark = false;
      return {
        ...line,
        index,
        height: Math.max(1, line.bottom - line.top),
        isDark
      };
    });

    this.refreshLinePalettes(lines);
    return lines;
  }

  /** Recompute per-line colours after a settings change. */
  refreshLinePalettes(lines) {
    if (!lines) return;
    const settings = this.plugin.settings;
    const fade = fadePercent(settings.gradientSize);
    for (const line of lines) {
      const pal = pagePalette(settings, line.isDark === true);
      line.base = pal.base;
      line.active =
        Math.floor(line.index / 2) % 2 === 0 ? pal.c1 : pal.c2;
      line.dir = line.index % 2 === 0 ? 270 : 90;
      line.fade = fade;
    }
  }

  /** Colour of a line at CSS x, matching the WaspLine CSS gradient. */
  lineColorAt(line, x) {
    const width = Math.max(1, line.right - line.left);
    const t =
      line.dir === 90
        ? (x - line.left) / width
        : (line.right - x) / width;
    if (line.fade <= 0) return line.base;
    const k = clamp(t, 0, 1) / (line.fade / 100);
    return mixRgb(line.active, line.base, clamp(k, 0, 1));
  }

  /**
   * Teach a 2D context to colour each glyph as PDF.js draws it. PDF.js emits
   * per-character fillText calls, so the gradient is baked into the page canvas
   * instead of being overlaid as HTML — selections and images are untouched.
   */
  installTextColorizer(ctx, lines, deviceScale) {
    const original = ctx.fillText;
    const view = this;
    const findLine = (x, y) => {
      let best = null;
      let bestDy = Infinity;
      for (const line of lines) {
        const pad = Math.max(2, line.height * 0.25);
        if (y < line.top - pad || y > line.bottom + pad) continue;
        if (x >= line.left - 6 && x <= line.right + 6) return line;
        const dy = Math.abs(y - line.midY);
        if (dy < bestDy) {
          best = line;
          bestDy = dy;
        }
      }
      return best;
    };

    ctx.fillText = function (text, x, y, maxWidth) {
      try {
        const m = this.getTransform();
        const px = (m.a * x + m.c * y + m.e) / deviceScale;
        const py = (m.b * x + m.d * y + m.f) / deviceScale;
        const line = findLine(px, py);
        if (line) this.fillStyle = rgbCss(view.lineColorAt(line, px));
      } catch {
        // Fall back to PDF.js's own colour if the transform is unavailable.
      }
      return maxWidth === undefined
        ? original.call(this, text, x, y)
        : original.call(this, text, x, y, maxWidth);
    };

    return () => {
      ctx.fillText = original;
    };
  }

  // -------------------------------------------------------------------------
  // Toolbar, scroll position, repaint
  // -------------------------------------------------------------------------

  scheduleLabel() {
    if (this._labelTimer) return;
    this._labelTimer = window.setTimeout(() => {
      this._labelTimer = 0;
      this.updatePageLabel();
    }, 120);
  }

  updatePageLabel() {
    if (!this.pageInput) return;
    const total = this.pdf ? this.pdf.numPages : 0;
    if (!total) {
      this.pageInput.value = "1";
      if (this.pageCount) this.pageCount.textContent = "/ 0";
      return;
    }
    // Never rewrite the input while the reader is typing a jump.
    if (document.activeElement !== this.pageInput) {
      this.pageInput.value = String(this.anchorPage());
    }
    if (this.pageCount) this.pageCount.textContent = `/ ${total}`;
  }

  anchorPage() {
    if (!this.scroller || !this.entries.length) return 1;
    const top = this.scroller.getBoundingClientRect().top + 12;
    let current = 1;
    for (const entry of this.entries) {
      if (entry.el.getBoundingClientRect().top <= top) current = entry.num;
      else break;
    }
    return current;
  }

  scrollToPage(num) {
    if (!this.scroller) return;
    const value = parseInt(num, 10);
    if (!Number.isFinite(value)) return;
    const target = clamp(value, 1, this.pdf ? this.pdf.numPages : 1);
    const entry = this.entries[target - 1];
    if (!entry) return;
    const top =
      entry.el.getBoundingClientRect().top -
      this.scroller.getBoundingClientRect().top +
      this.scroller.scrollTop;
    this.scroller.scrollTop = Math.max(0, top - 8);
    this.updatePageLabel();
  }

  applyToolbar() {
    if (this.zoomLabel) {
      this.zoomLabel.textContent = `${Math.round(this.scale * 100)}%`;
    }
    if (this.fitButton) {
      this.fitButton.classList.toggle("is-active", this.fitMode);
      this.fitButton.setAttribute("aria-pressed", String(this.fitMode));
    }
    if (this.waspButton) {
      const on = this.plugin.settings.enabled;
      this.waspButton.setAttribute("aria-pressed", String(on));
    }
    this.applyInvert();
  }

  // -------------------------------------------------------------------------
  // Toolbar actions
  // -------------------------------------------------------------------------

  stepPage(delta) {
    const current = parseInt(this.pageInput.value, 10) || this.anchorPage();
    this.scrollToPage(current + delta);
  }

  toggleWasp() {
    const settings = this.plugin.settings;
    settings.enabled = !settings.enabled;
    void this.plugin.saveSettings();
    this.applyToolbar();
  }

  /**
   * Invert the page independent of the Obsidian theme. `invertPdf` is tri-state:
   * `null` follows the theme (dark themes invert automatically, light ones do
   * not), `true` always inverts and `false` always shows the page as authored.
   * The toolbar button flips between the two explicit states.
   */
  toggleInvert() {
    const settings = this.plugin.settings;
    settings.invertPdf =
      settings.invertPdf === null
        ? !this.isDarkTheme()
        : !settings.invertPdf;
    void this.plugin.saveSettings();
    this.applyInvert();
  }

  isDarkTheme() {
    return document.body.classList.contains("theme-dark");
  }

  applyInvert() {
    const settings = this.plugin.settings;
    const on =
      settings.invertPdf === null ? this.isDarkTheme() : settings.invertPdf;
    this.contentEl.classList.toggle("wl-pdf-invert", on);
    if (this.invertButton) {
      this.invertButton.setAttribute("aria-pressed", String(on));
    }
  }

  setScale(next) {
    const scale = clamp(next, MIN_SCALE, MAX_SCALE);
    if (Math.abs(scale - this.scale) < 0.001) return;
    this.fitMode = false;
    this.rebuild(scale);
  }

  fitWidth() {
    if (!this.pdf) return;
    this.fitMode = true;
    this.rebuild(this.fitScale());
  }

  rebuild(scale, anchor) {
    const pageAnchor = this.anchorPage();
    this.scale = scale;
    this.buildPages();
    this.applyToolbar();
    // The new placeholders reuse the same page sizes, so the old scroll
    // position is close; landing on the page the reader was looking at is
    // more useful after a zoom than a pixel offset.
    window.requestAnimationFrame(() => {
      if (!this.scroller) return;
      if (anchor) this.scrollToZoomAnchor(anchor);
      else this.scrollToPage(pageAnchor);
    });
  }

  // -------------------------------------------------------------------------
  // Gesture zoom (pinch, trackpad, Ctrl+wheel) — ported from the extension
  // -------------------------------------------------------------------------

  /** Pin a viewport point to a page and a position inside it. */
  captureZoomAnchor(x, y) {
    if (!this.scroller) return null;
    let page = null;
    const hit = document.elementFromPoint(x, y);
    if (hit) page = hit.closest(".wl-pdf-page");
    if (!page) {
      let best = null;
      let bestDist = Infinity;
      for (const candidate of this.scroller.querySelectorAll(".wl-pdf-page")) {
        const r = candidate.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const d = Math.abs((r.top + r.bottom) / 2 - y);
        if (d < bestDist) {
          bestDist = d;
          best = candidate;
        }
      }
      page = best;
    }
    if (!page) return null;
    const r = page.getBoundingClientRect();
    return {
      page: page.dataset.page,
      rx: (x - r.left) / Math.max(1, r.width),
      ry: (y - r.top) / Math.max(1, r.height),
      x,
      y
    };
  }

  /** Keep the anchored page point under the cursor or fingers. */
  scrollToZoomAnchor(anchor) {
    if (!anchor || !this.scroller) return;
    const page = this.scroller.querySelector(
      `.wl-pdf-page[data-page="${anchor.page}"]`
    );
    if (!page) return;
    const r = page.getBoundingClientRect();
    const dx = r.left + anchor.rx * r.width - anchor.x;
    const dy = r.top + anchor.ry * r.height - anchor.y;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      this.scroller.scrollLeft += dx;
      this.scroller.scrollTop += dy;
    }
  }

  wheelDeltaPx(e) {
    if (e.deltaMode === 1) return e.deltaY * 33;
    if (e.deltaMode === 2) return e.deltaY * (window.innerHeight || 800);
    return e.deltaY;
  }

  /** Lightweight visual zoom while a gesture is in progress. */
  applyZoomPreview(scale, anchor) {
    this._pendingPreview = { scale, anchor };
    if (this._previewFrame) return;
    this._previewFrame = window.requestAnimationFrame(() => {
      this._previewFrame = 0;
      const next = this._pendingPreview;
      this._pendingPreview = null;
      if (!next || !this.scroller) return;
      this.scroller.style.zoom = String(
        clamp(next.scale, MIN_SCALE, MAX_SCALE) / this.scale
      );
      if (this.zoomLabel) {
        this.zoomLabel.textContent = `${Math.round(next.scale * 100)}%`;
      }
      if (next.anchor) this.scrollToZoomAnchor(next.anchor);
    });
  }

  clearZoomPreview() {
    if (this._previewFrame) window.cancelAnimationFrame(this._previewFrame);
    this._previewFrame = 0;
    this._pendingPreview = null;
    if (this.scroller) this.scroller.style.zoom = "";
    this.applyToolbar();
  }

  /** Replace the preview with a real re-render at the final scale. */
  commitZoomPreview(scale, anchor) {
    this.clearZoomPreview();
    const next = clamp(scale, MIN_SCALE, MAX_SCALE);
    if (Math.abs(next - this.scale) >= 0.0001) {
      this.fitMode = false;
      this.rebuild(next, anchor);
    }
  }

  wireGestures() {
    const scroller = this.scroller;
    if (!scroller) return;
    let pinch = null;
    let wheel = null;

    const distance = (a, b) =>
      Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const midpoint = (a, b) => ({
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2
    });

    const endPinch = () => {
      if (!pinch) return;
      const finished = pinch;
      pinch = null;
      this.commitZoomPreview(finished.scale, finished.anchor);
    };

    // Two-finger pinch on touch screens. `touch-action` in the stylesheet
    // keeps the browser from page-zooming, so the document itself scales.
    this.registerDomEvent(
      scroller,
      "touchstart",
      (e) => {
        if (e.touches.length !== 2 || !this.pdf) return;
        const [a, b] = e.touches;
        const dist = distance(a, b);
        if (dist < 24) return;
        const mid = midpoint(a, b);
        pinch = {
          startDist: dist,
          startScale: this.scale,
          scale: this.scale,
          anchor: this.captureZoomAnchor(mid.x, mid.y)
        };
      },
      { passive: true }
    );

    this.registerDomEvent(
      scroller,
      "touchmove",
      (e) => {
        if (!pinch || e.touches.length !== 2) return;
        e.preventDefault();
        const [a, b] = e.touches;
        const dist = distance(a, b);
        if (pinch.startDist <= 0) return;
        const mid = midpoint(a, b);
        pinch.scale = clamp(
          pinch.startScale * (dist / pinch.startDist),
          MIN_SCALE,
          MAX_SCALE
        );
        if (pinch.anchor) {
          pinch.anchor.x = mid.x;
          pinch.anchor.y = mid.y;
        }
        this.applyZoomPreview(pinch.scale, pinch.anchor);
      },
      { passive: false }
    );

    this.registerDomEvent(
      scroller,
      "touchend",
      (e) => {
        if (pinch && e.touches.length < 2) endPinch();
      },
      { passive: true }
    );
    this.registerDomEvent(scroller, "touchcancel", endPinch, { passive: true });

    // Trackpad pinch and Ctrl+wheel. Chromium reports trackpad pinch as a
    // wheel event with ctrlKey set; both paths scale the PDF, not the page.
    this.registerDomEvent(
      scroller,
      "wheel",
      (e) => {
        if (!e.ctrlKey || !this.pdf) return;
        e.preventDefault();
        const now = performance.now();
        if (!wheel || now - wheel.at > 600) {
          wheel = {
            scale: this.scale,
            anchor: this.captureZoomAnchor(e.clientX, e.clientY),
            at: now,
            timer: 0
          };
        }
        wheel.at = now;
        const exponent = clamp(-this.wheelDeltaPx(e) * 0.003, -0.6, 0.6);
        wheel.scale = clamp(
          wheel.scale * Math.exp(exponent),
          MIN_SCALE,
          MAX_SCALE
        );
        if (wheel.anchor) {
          wheel.anchor.x = e.clientX;
          wheel.anchor.y = e.clientY;
        }
        this.applyZoomPreview(wheel.scale, wheel.anchor);
        window.clearTimeout(wheel.timer);
        wheel.timer = window.setTimeout(() => {
          if (!wheel) return;
          const finished = wheel;
          wheel = null;
          this.commitZoomPreview(finished.scale, finished.anchor);
        }, 150);
      },
      { passive: false }
    );
  }

  /**
   * Repaint after a settings or theme change. The canvas inversion itself is
   * CSS, so a theme change only matters when the colours actually changed.
   */
  repaint() {
    if (!this.scroller) return;
    this.applyToolbar();

    const sig = this.colorSignature();
    if (sig === this._colorSig) return;
    this._colorSig = sig;

    for (const entry of this.entries) {
      if (entry.state !== "done" || !entry.canvas) continue;
      if (this.wantsColor() && entry.hasText) {
        void this.colorizeEntry(entry, true);
      } else {
        void this.decolorizeEntry(entry);
      }
    }
  }

  colorSignature() {
    const settings = this.plugin.settings;
    return JSON.stringify([
      settings.enabled,
      settings.gradientSize,
      settings.colors,
      settings.autoContrast
    ]);
  }

  // -------------------------------------------------------------------------
  // States and cleanup
  // -------------------------------------------------------------------------

  showState(text) {
    if (!this.scroller) return;
    this.scroller.empty();
    this.entries = [];
    const el = this.scroller.createDiv({ cls: "wl-pdf-state" });
    el.textContent = text;
    this.updatePageLabel();
  }

  disconnectObserver() {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }

  cancelPageTasks() {
    for (const entry of this.entries) {
      try {
        entry.renderTask?.cancel();
        entry.canvasTask?.cancel();
      } catch {
        // already finished
      }
      entry.renderTask = null;
      entry.canvasTask = null;
      entry.canvasToken++;
    }
  }

  teardownDocument() {
    this.disconnectObserver();
    this.cancelPageTasks();
    if (this.loadingTask) {
      void this.loadingTask.destroy();
      this.loadingTask = null;
    }
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.pdf = null;
  }

  async onClose() {
    this.token++;
    this.layoutToken++;
    window.clearTimeout(this._labelTimer);
    window.clearTimeout(this._resizeTimer);
    if (this._previewFrame) window.cancelAnimationFrame(this._previewFrame);
    this._previewFrame = 0;
    this._pendingPreview = null;
    if (this.scroller) this.scroller.style.zoom = "";
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.teardownDocument();
  }
}

/** Repaint every open PDF view after a settings or theme change. */
export function refreshPdfViews(plugin) {
  for (const leaf of plugin.app.workspace.getLeavesOfType(PDF_VIEW_TYPE)) {
    const view = leaf.view;
    if (view && typeof view.repaint === "function") view.repaint();
  }
}

/** True when a leaf's view is showing this exact file. */
function viewShowsFile(view, file) {
  if (!view) return false;
  if (view.file && view.file.path === file.path) return true;
  const state = typeof view.getState === "function" ? view.getState() : null;
  return !!(state && state.file === file.path);
}

/**
 * Open a PDF in the WaspLine view without leaving a duplicate tab behind.
 *
 * `openFile` hands PDFs to Obsidian's own PDF view first, which used to stay
 * open next to ours. The active leaf is therefore reused when it already shows
 * this file, and any other copy of the file is closed, so exactly one tab for
 * the document remains.
 */
export async function openPdf(plugin, file) {
  const workspace = plugin.app.workspace;
  const waspline = workspace
    .getLeavesOfType(PDF_VIEW_TYPE)
    .filter((leaf) => viewShowsFile(leaf.view, file));
  const native = workspace
    .getLeavesOfType("pdf")
    .filter((leaf) => viewShowsFile(leaf.view, file));
  const active = workspace.activeLeaf;

  const state = { type: PDF_VIEW_TYPE, state: { file: file.path }, active: true };

  if (active && viewShowsFile(active.view, file)) {
    // Convert the tab the file is already open in (typically the native PDF
    // view) in place, then drop the rest.
    await active.setViewState(state);
    for (const leaf of [...waspline, ...native]) {
      if (leaf !== active) leaf.detach();
    }
    return;
  }

  if (waspline.length) {
    for (const leaf of native) leaf.detach();
    workspace.setActiveLeaf(waspline[0], { focus: true });
    return;
  }

  for (const leaf of native) leaf.detach();
  const leaf = workspace.getLeaf("tab");
  await leaf.setViewState(state);
}
