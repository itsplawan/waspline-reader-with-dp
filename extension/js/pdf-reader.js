// ============================================================================
// WaspLine PDF Reader
// A full-page PDF.js reader for the DP / WaspLine extension.
//
// - Layout view : canvas + PDF.js text layer, rendered lazily.
// - Text view   : extracted text rebuilt into a clean long-form article.
// - WaspLine    : per-line gradient applied on top of the text.
//
// This file is an ES module loaded from pdf-reader.html (MV3 CSP safe: no
// inline scripts, no eval, no remote assets). All UI strings are local.
// ============================================================================

import * as pdfjsLib from "../vendor/pdfjs/build/pdf.mjs";

// ---------------------------------------------------------------------------
// PDF.js worker + asset paths (extension-local, same origin)
// ---------------------------------------------------------------------------
pdfjsLib.GlobalWorkerOptions.workerSrc =
	chrome.runtime.getURL("vendor/pdfjs/build/pdf.worker.mjs");

const PDF_ASSETS = {
	cMapUrl: chrome.runtime.getURL("vendor/pdfjs/cmaps/"),
	cMapPacked: true,
	standardFontDataUrl: chrome.runtime.getURL("vendor/pdfjs/standard_fonts/"),
	wasmUrl: chrome.runtime.getURL("vendor/pdfjs/wasm/"),
	iccUrl: chrome.runtime.getURL("vendor/pdfjs/iccs/"),
	useWorkerFetch: false,
	withCredentials: true,
};

// ---------------------------------------------------------------------------
// Settings (chrome.storage.local) with DP / WaspLine defaults
// ---------------------------------------------------------------------------
const STORAGE_DEFAULTS = {
	s_bg: "FFFFFF",
	s_text: "000000",
	s_link: "000099",
	s_table: "cccccc",
	font: "Arial",
	customfont: "",
	fontsize: "12",
	wpEnable: true,
	wpColor1: "#0000FF",
	wpColor2: "#FF0000",
	wpTextColor: "#000000",
	wpUseDpText: true,
	wpGradientSize: 50,
	wpAutoContrast: true,
	wpMode: "full",
	pdfDefaultView: "layout",
	pdfDark: false,
	pdfAutoOpen: true,
};

// Live settings object (mutated by storage.onChanged)
const settings = Object.assign({}, STORAGE_DEFAULTS);

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state = {
	pdf: null,
	numPages: 0,
	loadingTask: null,
	renderToken: 0,
	layoutToken: 0,
	scale: 1,
	view: "layout", // "layout" | "text"
	waspOn: true,
	dark: false,
	dims: [], // 1-based: { w, h } in PDF points (scale 1)
	defaultDims: { w: 612, h: 792 },
	layout: { entries: [], observer: null },
	text: { entries: [], observer: null, cache: new Map() },
	objectUrl: null,
	srcUrl: "",
	zoomBasePx: 12,
};

// Small convenience DOM references
const $ = (id) => document.getElementById(id);
const el = {
	prevPage: $("prevPage"),
	nextPage: $("nextPage"),
	pageNum: $("pageNum"),
	pageCount: $("pageCount"),
	zoomOut: $("zoomOut"),
	zoomIn: $("zoomIn"),
	zoomLevel: $("zoomLevel"),
	fitWidth: $("fitWidth"),
	viewLayout: $("viewLayout"),
	viewText: $("viewText"),
	waspToggle: $("waspToggle"),
	darkToggle: $("darkToggle"),
	openLocal: $("openLocal"),
	openOriginal: $("openOriginal"),
	fileInput: $("fileInput"),
	status: $("status"),
	viewer: $("viewer"),
	layoutView: $("layoutView"),
	textView: $("textView"),
	emptyState: $("emptyState"),
	emptyMsg: $("emptyMsg"),
	emptyOpen: $("emptyOpen"),
	emptyOriginal: $("emptyOriginal"),
	startPanel: $("startPanel"),
	startMsg: $("startMsg"),
	startLoad: $("startLoad"),
	startOriginal: $("startOriginal"),
	loadingPanel: $("loadingPanel"),
	loadingText: $("loadingText"),
	errorPanel: $("errorPanel"),
	errorTitle: $("errorTitle"),
	errorMsg: $("errorMsg"),
	retryBtn: $("retryBtn"),
	errorOriginal: $("errorOriginal"),
	errorLocal: $("errorLocal"),
	dropOverlay: $("dropOverlay"),
};

// ===========================================================================
// Generic helpers
// ===========================================================================

/** Robustly read the ?file= parameter (value may be raw or percent-encoded). */
function getFileParam() {
	const search = location.search;
	if (!search) return "";
	const raw = search.startsWith("?file=")
		? search.slice(6)
		: new URLSearchParams(search).get("file") || "";
	// DNR redirects pass the original URL raw; manual links pass an encoded
	// URL. Only decode when the scheme itself is encoded, so we do not mangle
	// intentional %xx escapes inside an already-raw URL.
	if (/^(?:https?|file)%3A/i.test(raw)) {
		try {
			return decodeURIComponent(raw);
		} catch {
			return raw;
		}
	}
	return raw;
}

/** Promise wrapper around chrome.storage.local.get with defaults applied. */
function storageGet(defaults) {
	return new Promise((resolve) => {
		try {
			if (globalThis.chrome && chrome.storage && chrome.storage.local) {
				chrome.storage.local.get(defaults, (res) =>
					resolve(Object.assign({}, defaults, res || {}))
				);
			} else {
				resolve(Object.assign({}, defaults));
			}
		} catch {
			resolve(Object.assign({}, defaults));
		}
	});
}

function sessionGet(key) {
	try {
		return sessionStorage.getItem(key);
	} catch {
		return null;
	}
}
function sessionSet(key, value) {
	try {
		sessionStorage.setItem(key, value);
	} catch {
		/* ignore */
	}
}

function isTrue(value) {
	return value === true || value === "true" || value === 1 || value === "1";
}

function clamp(v, lo, hi) {
	return Math.min(hi, Math.max(lo, v));
}

function setStatus(msg) {
	el.status.textContent = msg || "";
}

// ===========================================================================
// Colour helpers (WaspLine gradient + auto-contrast)
// ===========================================================================

/** Parse "#RRGGBB", "#RGB", "RRGGBB" or "rgb(...)" into {r,g,b}. */
function parseColor(input, fallback) {
	if (input == null) return fallback;
	let s = String(input).trim();
	if (!s) return fallback;
	if (s[0] === "#") s = s.slice(1);
	if (/^[0-9a-fA-F]{3}$/.test(s)) {
		s = s
			.split("")
			.map((c) => c + c)
			.join("");
	}
	if (/^[0-9a-fA-F]{6}$/.test(s)) {
		return {
			r: parseInt(s.slice(0, 2), 16),
			g: parseInt(s.slice(2, 4), 16),
			b: parseInt(s.slice(4, 6), 16),
		};
	}
	const m = s.match(/^rgba?\(([^)]+)\)$/i);
	if (m) {
		const p = m[1].split(",").map((x) => parseFloat(x));
		return { r: p[0] | 0, g: p[1] | 0, b: p[2] | 0 };
	}
	return fallback;
}

function cssRgb(c) {
	return `rgb(${c.r | 0}, ${c.g | 0}, ${c.b | 0})`;
}

function mixColor(a, b, t) {
	return {
		r: a.r * (1 - t) + b.r * t,
		g: a.g * (1 - t) + b.g * t,
		b: a.b * (1 - t) + b.b * t,
	};
}

function lighten(c, amount) {
	return mixColor(c, { r: 255, g: 255, b: 255 }, amount);
}

/**
 * Build the WaspLine palette for a given background.
 * When the effective background is dark (or invert is on) and auto-contrast is
 * enabled, colours are lightened so the gradient stays readable.
 */
function paletteFor(isDark, baseOverride, ignoreTheme = false) {
	let c1 = parseColor(settings.wpColor1, { r: 0, g: 0, b: 255 });
	let c2 = parseColor(settings.wpColor2, { r: 255, g: 0, b: 0 });
	let base = baseOverride
		? baseOverride
		: isTrue(settings.wpUseDpText)
		? parseColor(settings.s_text, { r: 0, g: 0, b: 0 })
		: parseColor(settings.wpTextColor, { r: 0, g: 0, b: 0 });
	const auto = isTrue(settings.wpAutoContrast);
	if (isDark && (auto || (!ignoreTheme && state.dark))) {
		c1 = lighten(c1, 0.45);
		c2 = lighten(c2, 0.45);
		base = lighten(base, 0.88);
	}
	return { c1, c2, base };
}

/**
 * How far (in % of the line) the active colour takes to fade into the base
 * colour. This mirrors WaspLine's `gradientSize` semantics:
 *   0   -> no gradient (base colour)
 *   50  -> fades across the whole line (default)
 *   100 -> still half-coloured at the end of the line
 * The CSS gradient is allowed to end beyond 100% so values above 50 behave
 * the same way as the original per-character algorithm.
 */
function fadePercent(size) {
	const s = clamp(Number(size) || 0, 0, 100);
	return clamp((s / 50) * 100, 0, 200);
}

/** Compose a WaspLine-style gradient for one line. */
function lineGradient(dir, pal, fade, active) {
	if (fade <= 0) {
		return `linear-gradient(${dir}deg, ${cssRgb(pal.base)}, ${cssRgb(pal.base)})`;
	}
	return `linear-gradient(${dir}deg, ${cssRgb(active)} 0%, ${cssRgb(pal.base)} ${fade}%)`;
}

/**
 * Was the reading paper dark? The text view now uses the viewer's own paper
 * colour, which only inverts when the reader's Invert toggle is on.
 */
function readerIsDark() {
	return state.dark;
}

// ===========================================================================
// Theme
// ===========================================================================
function applyTheme() {
	const root = document.documentElement;
	document.body.classList.toggle("dark", state.dark);

	const family =
		settings.font === "-Custom-" && settings.customfont
			? settings.customfont
			: settings.font || "Arial";
	root.style.setProperty("--dp-font", `${family}, Arial, sans-serif`);
	const fs = parseFloat(settings.fontsize) || 12;
	state.zoomBasePx = fs;
	root.style.setProperty("--dp-fontsize", `${fs}px`);

	updateToggleButtons();
}

function updateToggleButtons() {
	el.waspToggle.setAttribute("aria-pressed", String(state.waspOn));
	el.darkToggle.setAttribute("aria-pressed", String(state.dark));
	const layout = state.view === "layout";
	el.viewLayout.setAttribute("aria-pressed", String(layout));
	el.viewText.setAttribute("aria-pressed", String(!layout));
}

// ===========================================================================
// Document loading
// ===========================================================================

/** Show exactly one central panel (or none). */
function showPanel(which) {
	el.emptyState.hidden = which !== "empty";
	el.startPanel.hidden = which !== "start";
	el.loadingPanel.hidden = which !== "loading";
	el.errorPanel.hidden = which !== "error";
}

function setOpenOriginal(url) {
	state.srcUrl = url || "";
	for (const a of [el.openOriginal, el.emptyOriginal, el.startOriginal, el.errorOriginal]) {
		if (!a) continue;
		if (url) {
			a.href = url;
			a.hidden = false;
		} else {
			a.hidden = true;
		}
	}
}

function showError(title, message, { retry = false } = {}) {
	showPanel("error");
	el.errorTitle.textContent = title;
	el.errorMsg.textContent = message;
	el.retryBtn.hidden = !retry;
	setStatus("");
	el.loadingPanel.hidden = true;
}

/** Human-friendly message for a pdf.js / network failure. */
function describeError(err) {
	const name = err && (err.name || err.constructor?.name);
	const msg = (err && err.message) || String(err);
	if (name === "InvalidPDFException")
		return "This file is not a valid PDF, or it is corrupt and cannot be parsed.";
	if (name === "MissingPDFException")
		return "The PDF could not be found at that address.";
	if (name === "PasswordException")
		return "This PDF is password-protected and could not be unlocked.";
	if (name === "UnexpectedResponseException" || /status/i.test(msg))
		return "The server refused to serve the PDF (network or CORS error).";
	if (name === "AbortException") return "Loading was cancelled.";
	return "Something went wrong while reading this PDF. " + msg;
}

function resetDocument() {
	// Cancel any pending work and drop the previous document.
	state.renderToken++;
	if (state.loadingTask) {
		try {
			state.loadingTask.destroy();
		} catch {
			/* ignore */
		}
		state.loadingTask = null;
	}
	if (state.layout.observer) state.layout.observer.disconnect();
	if (state.text.observer) state.text.observer.disconnect();
	for (const e of state.layout.entries) {
		try {
			e.renderTask?.cancel();
			e.canvasTask?.cancel();
		} catch {
			/* ignore */
		}
	}
	state.layout = { entries: [], observer: null };
	state.text = { entries: [], observer: null, cache: new Map() };
	el.layoutView.textContent = "";
	el.textView.textContent = "";
	state.dims = [];
	state.pdf = null;
	state.numPages = 0;
}

async function openPdf(url, { isLocal = false } = {}) {
	// Clean up a previous local object URL.
	if (state.objectUrl && state.objectUrl !== url) {
		try {
			URL.revokeObjectURL(state.objectUrl);
		} catch {
			/* ignore */
		}
		state.objectUrl = null;
	}
	if (isLocal) state.objectUrl = url;

	resetDocument();
	setOpenOriginal(url);
	showPanel("loading");
	el.loadingText.textContent = "Loading PDF…";
	setStatus("");
	el.pageNum.value = "1";
	el.pageCount.textContent = "/ 0";

	const token = state.renderToken;
	let loadingTask;
	try {
		loadingTask = pdfjsLib.getDocument({
			url,
			...PDF_ASSETS,
		});
	} catch (err) {
		showError("Could not open this PDF", describeError(err), { retry: true });
		return;
	}
	state.loadingTask = loadingTask;

	loadingTask.onProgress = ({ loaded, total }) => {
		if (token !== state.renderToken) return;
		if (total) {
			el.loadingText.textContent = `Loading PDF… ${Math.round((loaded / total) * 100)}%`;
		}
	};

	// Password-protected documents: ask, then retry.
	loadingTask.onPassword = (updatePassword, reason) => {
		const incorrect = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
		const prompt = incorrect
			? "Incorrect password. Enter the password for this PDF:"
			: "This PDF is password-protected. Enter the password:";
		const pw = window.prompt(prompt);
		if (pw === null) {
			// User cancelled — invalidate this load and abort cleanly.
			state.renderToken++;
			loadingTask.destroy();
			showError(
				"Password required",
				"This PDF is password-protected. Enter the password to read it.",
				{ retry: true }
			);
			return;
		}
		updatePassword(pw);
	};

	let pdf;
	try {
		pdf = await loadingTask.promise;
	} catch (err) {
		if (token !== state.renderToken) return;
		if (err && err.name === "PasswordException") {
			showError(
				"Password required",
				"This PDF is password-protected. Enter the password to read it.",
				{ retry: true }
			);
		} else {
			showError("Could not open this PDF", describeError(err), { retry: true });
		}
		return;
	}
	if (token !== state.renderToken) return;

	state.pdf = pdf;
	state.numPages = pdf.numPages;
	el.pageCount.textContent = `/ ${pdf.numPages}`;
	el.pageNum.max = String(pdf.numPages);

	// Title from the file name when available.
	try {
		const name = pdfjsLib.getFilenameFromUrl(url);
		if (name) document.title = `${decodeURIComponent(name)} — WaspLine PDF`;
	} catch {
		/* ignore */
	}

	// Fetch page 1 dimensions up front so placeholders are sized correctly.
	try {
		const p1 = await pdf.getPage(1);
		const vp = p1.getViewport({ scale: 1 });
		state.dims[1] = { w: vp.width, h: vp.height };
		state.defaultDims = { w: vp.width, h: vp.height };
	} catch {
		/* keep fallback dims */
	}

	// Start at actual size. Auto-fitting blew pages up to 200% on wide
	// windows; the Fit button is still there for users who want width fit.
	state.scale = 1;
	updateZoomLabel();

	showPanel(null);
	setView(state.view, { preserveScroll: false });

	// Resolve remaining page sizes in the background (non-blocking).
	loadAllDims(token);
}

/** Sequentially resolve and cache page sizes for accurate placeholders. */
async function loadAllDims(token) {
	for (let i = 1; i <= state.numPages; i++) {
		if (token !== state.renderToken || !state.pdf) return;
		if (!state.dims[i]) {
			try {
				const p = await state.pdf.getPage(i);
				const vp = p.getViewport({ scale: 1 });
				state.dims[i] = { w: vp.width, h: vp.height };
			} catch {
				state.dims[i] = Object.assign({}, state.defaultDims);
			}
		}
		const entry = state.layout.entries[i - 1];
		if (entry && entry.state !== "done") sizeLayoutEntry(entry);
	}
}

// ===========================================================================
// Layout view
// ===========================================================================

function dimsFor(num) {
	return state.dims[num] || state.defaultDims;
}

function sizeLayoutEntry(entry) {
	const d = dimsFor(entry.num);
	entry.el.style.width = Math.round(d.w * state.scale) + "px";
	entry.el.style.height = Math.round(d.h * state.scale) + "px";
	entry.el.style.setProperty("--scale-factor", String(state.scale));
	entry.el.style.setProperty("--user-unit", "1");
}

function buildLayout() {
	if (!state.pdf) return;
	state.layoutToken++;
	if (state.layout.observer) state.layout.observer.disconnect();

	const frag = document.createDocumentFragment();
	state.layout.entries = [];

	for (let i = 1; i <= state.numPages; i++) {
		const pageEl = document.createElement("div");
		pageEl.className = "pdf-page";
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
			state: "idle",
			renderTask: null,
			canvasTask: null,
			canvasToken: 0,
			canvasMode: "none",
			colorized: false,
			lines: null,
			hasText: true,
		};
		sizeLayoutEntry(entry);

		const ph = document.createElement("div");
		ph.className = "pdf-placeholder";
		ph.innerHTML = '<div class="spinner"></div>';
		pageEl.appendChild(ph);

		frag.appendChild(pageEl);
		state.layout.entries.push(entry);
	}
	el.layoutView.appendChild(frag);

	// Observe pages to render lazily.
	const observer = new IntersectionObserver(
		(observed) => {
			for (const o of observed) {
				if (o.isIntersecting) {
					const entry = state.layout.entries[Number(o.target.dataset.page) - 1];
					if (entry) renderLayoutPage(entry);
				}
			}
		},
		{ root: null, rootMargin: "800px 0px", threshold: 0.01 }
	);
	for (const entry of state.layout.entries) observer.observe(entry.el);
	state.layout.observer = observer;

	// Also render anything near the viewport immediately. Kick off page 1 even
// when the tab is in the background (rAF/IntersectionObserver are throttled
// there), so switching to the tab shows a rendered page right away.
	requestAnimationFrame(renderNearbyLayout);
	if (state.layout.entries[0]) renderLayoutPage(state.layout.entries[0]);
}

/** Render pages whose placeholder is close to the current viewport. */
function renderNearbyLayout() {
	const margin = 800;
	const vh = window.innerHeight;
	for (const entry of state.layout.entries) {
		if (entry.state === "done" || entry.state === "rendering") continue;
		const r = entry.el.getBoundingClientRect();
		if (r.bottom > -margin && r.top < vh + margin) renderLayoutPage(entry);
	}
}

/**
 * Render pages above the display resolution. On a 125% Windows display a
 * 1x canvas gets upscaled by the compositor and looks soft; a 2x bitmap
 * downsamples to crisp text. Cap the total pixels so deep zoom levels do not
 * allocate enormous canvases.
 */
const MAX_CANVAS_PIXELS = 16 * 1024 * 1024;
function canvasOutputScale(viewport) {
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

/**
 * Re-render a page canvas in one of two modes:
 *   normal - PDF.js paints the page exactly as authored
 *   color  - full page, with per-character WaspLine colours baked in
 *
 * Keeping the colours inside the canvas (instead of styling the HTML text
 * layer) means selections, images and background banners are untouched and
 * there is no second, offset copy of the glyphs underneath.
 */
async function renderEntryCanvas(entry, mode) {
	if (!state.pdf || !entry.canvas) return false;

	const token = state.renderToken;
	const ltoken = state.layoutToken;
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
		const page = entry.page || (entry.page = await state.pdf.getPage(entry.num));
		if (
			token !== state.renderToken ||
			ltoken !== state.layoutToken ||
			taskToken !== entry.canvasToken
		) {
			return false;
		}

		const viewport = entry.viewport || page.getViewport({ scale: state.scale });
		const outputScale = entry.outputScale || canvasOutputScale(viewport);
		const transform = [outputScale, 0, 0, outputScale, 0, 0];
		const ctx = entry.canvas.getContext("2d", { alpha: false });
		ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height);

		if (mode === "color" && entry.lines && entry.lines.length) {
			const deviceScale =
				entry.canvas.width / Math.max(1, entry.cssWidth || viewport.width);
			restoreFillText = installTextColorizer(ctx, entry.lines, deviceScale);
		}

		const task = page.render({
			canvasContext: ctx,
			viewport,
			transform,
			background: "rgb(255,255,255)",
		});
		entry.canvasTask = task;
		await task.promise;

		if (
			token !== state.renderToken ||
			ltoken !== state.layoutToken ||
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
			console.warn("WaspLine PDF: canvas render failed", entry.num, err);
		}
		return false;
	} finally {
		if (restoreFillText) restoreFillText();
		if (taskToken === entry.canvasToken) entry.canvasTask = null;
	}
}

/** Paint WaspLine colours into an already-rendered page. */
async function colorizeEntry(entry, force = false) {
	if (!entry.canvas || !entry.textLayer || !entry.hasText) return false;
	if (entry.colorized && !force) return true;

	// The canvas currently shows PDF.js's own colours (or a previous WaspLine
	// pass). Build the line map from it before repainting; if that fails the
	// original page stays visible instead of a blank one.
	if (!entry.lines || entry.lines.length === 0) {
		entry.lines = buildLayoutLines(entry);
		if (entry.lines.length === 0) return false;
	} else {
		refreshLinePalettes(entry.lines);
	}

	if (!state.waspOn) return false;
	return renderEntryCanvas(entry, "color");
}

/** Restore PDF.js's own text colours. */
async function decolorizeEntry(entry) {
	if (!entry.colorized && entry.canvasMode === "normal") return true;
	return renderEntryCanvas(entry, "normal");
}

async function renderLayoutPage(entry) {
	if (entry.state === "rendering" || entry.state === "done") return;
	entry.state = "rendering";
	const token = state.renderToken;
	const ltoken = state.layoutToken;
	const num = entry.num;

	try {
		const page = await state.pdf.getPage(num);
		if (token !== state.renderToken || ltoken !== state.layoutToken) return;
		entry.page = page;

		const viewport = page.getViewport({ scale: state.scale });
		entry.viewport = viewport;
		entry.cssWidth = viewport.width;
		entry.cssHeight = viewport.height;
		entry.el.style.width = Math.round(viewport.width) + "px";
		entry.el.style.height = Math.round(viewport.height) + "px";
		entry.el.style.setProperty("--scale-factor", String(state.scale));

		const canvas = document.createElement("canvas");
		const outputScale = canvasOutputScale(viewport);
		entry.outputScale = outputScale;
		canvas.width = Math.floor(viewport.width * outputScale);
		canvas.height = Math.floor(viewport.height * outputScale);
		entry.canvas = canvas;

		// Paint the page as authored. The WaspLine pass follows the text layer,
		// because the line map is read from that layer.
		await renderEntryCanvas(entry, "normal");
		if (token !== state.renderToken || ltoken !== state.layoutToken) return;

		// Text layer overlay (PDF.js 6 TextLayer). It stays transparent and
		// supplies selection/search while the canvas carries the glyphs.
		let hasText = false;
		try {
			const textContent = await page.getTextContent();
			if (token !== state.renderToken || ltoken !== state.layoutToken) return;
			hasText = Array.isArray(textContent.items)
				? textContent.items.some((it) => it && typeof it.str === "string" && it.str.trim() !== "")
				: false;

			const textLayerDiv = document.createElement("div");
			textLayerDiv.className = "textLayer";
			textLayerDiv.dir = textContent.dir || "ltr";
			entry.el.appendChild(textLayerDiv);
			entry.textLayer = textLayerDiv;

			if (hasText) {
				const textLayer = new pdfjsLib.TextLayer({
					textContentSource: textContent,
					container: textLayerDiv,
					viewport,
				});
				await textLayer.render();
				if (token !== state.renderToken || ltoken !== state.layoutToken) return;
			}
		} catch (err) {
			// Text layer is best-effort; the canvas still shows the page.
			console.warn("WaspLine PDF: text layer failed", err);
		}
		entry.hasText = hasText;

		if (state.waspOn && hasText) {
			await colorizeEntry(entry);
			if (token !== state.renderToken || ltoken !== state.layoutToken) return;
		}

		// Insert canvas under the (already appended) text layer, then clean up.
		entry.el.insertBefore(canvas, entry.el.firstChild);
		const ph = entry.el.querySelector(".pdf-placeholder");
		if (ph) ph.remove();

		if (!hasText) {
			const badge = document.createElement("div");
			badge.className = "scanned-badge";
			badge.textContent = "Scanned page — no text layer";
			entry.el.appendChild(badge);
		}

		entry.state = "done";
		entry.renderTask = null;
	} catch (err) {
		if (err && err.name === "RenderingCancelledException") {
			entry.state = "idle";
			return;
		}
		console.warn("WaspLine PDF: page render failed", num, err);
		entry.state = "idle";
	}
}

/**
 * Return true when the dominant colour behind a text line is dark.
 * Coordinates are CSS pixels relative to the page/canvas, so the sample works
 * before the canvas is inserted into the document.
 *
 * Glyphs are avoided by sampling thin bands just outside the line box, which
 * keeps white text on a dark banner readable even when the glyphs themselves
 * cover much of the box. Falls back to the box interior if there is no room.
 */
function lineBackgroundIsDark(canvas, cssWidth, cssHeight, left, top, right, bottom) {
	if (!canvas || !cssWidth || !cssHeight) return null;
	const sx = canvas.width / cssWidth;
	const sy = canvas.height / cssHeight;
	const pad = clamp((bottom - top) * 0.35, 2, 6);

	const bands = [
		[left - pad, top - pad, right + pad, top - 1],
		[left - pad, bottom + 1, right + pad, bottom + pad],
		[left - pad, top, left - 1, bottom],
		[right + 1, top, right + pad, bottom],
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
			// Sample a grid rather than every device pixel.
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
		// Too little surrounding space (e.g. a tightly cropped page): sample
		// the line box itself and let the modal bin decide.
		if (samples < 40) addBand(left, top, right, bottom);
		if (samples < 10) return null;
		let best = 0;
		for (let i = 1; i < bins.length; i++) if (bins[i] > bins[best]) best = i;
		return (best + 0.5) / bins.length < 0.45;
	} catch {
		return null;
	}
}

/**
 * Build the visual line map used by the canvas colouriser. Geometry comes
 * from the PDF.js text layer (which already groups runs into lines); the
 * background darkness of each line is sampled around it on the page canvas.
 */
function buildLayoutLines(entry) {
	const textLayerDiv = entry.textLayer;
	if (!textLayerDiv || !entry.canvas) return [];

	const pageRect = entry.el.getBoundingClientRect();
	const spans = Array.from(textLayerDiv.querySelectorAll("span")).filter(
		(s) =>
			!s.classList.contains("markedContent") &&
			s.textContent &&
			s.textContent.trim() !== ""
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

	// Median height drives the line-grouping tolerance.
	const heights = items
		.map((i) => i.height)
		.filter((h) => h > 0)
		.sort((a, b) => a - b);
	const medH = heights.length ? heights[Math.floor(heights.length / 2)] : 10;
	const tol = Math.max(2, medH * 0.55);

	items.sort((a, b) => a.top - b.top || a.left - b.left);

	const groups = [];
	for (const it of items) {
		const last = groups[groups.length - 1];
		const midY = (it.top + it.bottom) / 2;
		if (last && Math.abs(last.midY - midY) <= tol) {
			last.left = Math.min(last.left, it.left);
			last.right = Math.max(last.right, it.right);
			last.top = Math.min(last.top, it.top);
			last.bottom = Math.max(last.bottom, it.bottom);
			last.midY = (last.top + last.bottom) / 2;
		} else {
			groups.push({
				left: it.left,
				right: it.right,
				top: it.top,
				bottom: it.bottom,
				midY,
			});
		}
	}

	const cssWidth = entry.cssWidth || entry.el.offsetWidth;
	const cssHeight = entry.cssHeight || entry.el.offsetHeight;
	const lines = groups.map((line, index) => {
		let isDark = lineBackgroundIsDark(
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
			isDark,
		};
	});

	refreshLinePalettes(lines);
	return lines;
}

/** Recompute per-line colours after a settings or theme change. */
function refreshLinePalettes(lines) {
	if (!lines) return;
	const fade = fadePercent(settings.wpGradientSize);
	for (const line of lines) {
		const isDark = line.isDark === true;
		const pal = paletteFor(
			isDark,
			isDark ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 },
			// The canvas is painted before the reader's CSS inversion, so the
			// palette follows the page itself, not the inverted view.
			true
		);
		line.base = pal.base;
		line.active =
			Math.floor(line.index / 2) % 2 === 0 ? pal.c1 : pal.c2;
		line.dir = line.index % 2 === 0 ? 270 : 90;
		line.fade = fade;
	}
}

/** Colour of a line at CSS x, matching the WaspLine CSS gradient. */
function lineColorAt(line, x) {
	const width = Math.max(1, line.right - line.left);
	const t =
		line.dir === 90
			? (x - line.left) / width
			: (line.right - x) / width;
	if (line.fade <= 0) return line.base;
	const k = clamp(t, 0, 1) / (line.fade / 100);
	return mixColor(line.active, line.base, clamp(k, 0, 1));
}

/**
 * Temporarily teach a 2D context to colour each glyph as PDF.js draws it.
 * Works on the per-character fillText calls emitted by the renderer, so the
 * gradient is baked into the page canvas instead of overlaid as HTML.
 */
function installTextColorizer(ctx, lines, deviceScale) {
	const original = ctx.fillText;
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
			if (line) this.fillStyle = cssRgb(lineColorAt(line, px));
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

/** Re-apply / clear WaspLine across every already-rendered layout page. */
function refreshLayoutGradients(force = false) {
	for (const entry of state.layout.entries) {
		if (!entry.canvas || entry.state !== "done") continue;
		if (state.waspOn && entry.hasText) {
			colorizeEntry(entry, force).catch(() => {});
		} else {
			decolorizeEntry(entry).catch(() => {});
		}
	}
}

// ===========================================================================
// Text view
// ===========================================================================

function buildText() {
	if (!state.pdf) return;
	if (state.text.observer) state.text.observer.disconnect();

	const frag = document.createDocumentFragment();
	state.text.entries = [];

	for (let i = 1; i <= state.numPages; i++) {
		const section = document.createElement("section");
		section.className = "pdf-text-page";
		section.dataset.page = String(i);
		section.setAttribute("role", "region");
		section.setAttribute("aria-label", `Page ${i} text`);

		if (i > 1) {
			const hr = document.createElement("hr");
			hr.className = "pdf-page-break";
			section.appendChild(hr);
		}

		const marker = document.createElement("div");
		marker.className = "pdf-page-marker";
		marker.textContent = `Page ${i}`;
		section.appendChild(marker);

		const bodyEl = document.createElement("div");
		bodyEl.className = "pdf-text-body";
		const loading = document.createElement("div");
		loading.className = "pdf-text-loading";
		loading.textContent = "Loading page text…";
		bodyEl.appendChild(loading);
		section.appendChild(bodyEl);

		const entry = { num: i, el: section, body: bodyEl, state: "idle" };
		frag.appendChild(section);
		state.text.entries.push(entry);
	}
	el.textView.appendChild(frag);
	applyTextViewZoom();

	const observer = new IntersectionObserver(
		(observed) => {
			for (const o of observed) {
				if (o.isIntersecting) {
					const entry = state.text.entries[Number(o.target.dataset.page) - 1];
					if (entry && entry.state === "idle") renderTextPage(entry);
				}
			}
		},
		{ root: null, rootMargin: "1000px 0px", threshold: 0.01 }
	);
	for (const entry of state.text.entries) observer.observe(entry.el);
	state.text.observer = observer;

	requestAnimationFrame(renderNearbyText);
	if (state.text.entries[0]) renderTextPage(state.text.entries[0]);
}

function renderNearbyText() {
	const margin = 1000;
	const vh = window.innerHeight;
	for (const entry of state.text.entries) {
		if (entry.state !== "idle") continue;
		const r = entry.el.getBoundingClientRect();
		if (r.bottom > -margin && r.top < vh + margin) renderTextPage(entry);
	}
}

/** Extract a page's text and render it as an article section. */
async function renderTextPage(entry) {
	entry.state = "loading";
	const token = state.renderToken;
	const num = entry.num;
	let lines;
	try {
		if (state.text.cache.has(num)) {
			lines = state.text.cache.get(num);
		} else {
			const page = await state.pdf.getPage(num);
			if (token !== state.renderToken) return;
			const textContent = await page.getTextContent();
			if (token !== state.renderToken) return;
			lines = linesFromContent(textContent);
			state.text.cache.set(num, lines);
		}
	} catch (err) {
		console.warn("WaspLine PDF: text extraction failed", num, err);
		entry.body.textContent = "";
		const errEl = document.createElement("div");
		errEl.className = "pdf-text-empty";
		errEl.textContent = "Could not extract text from this page.";
		entry.body.appendChild(errEl);
		entry.state = "done";
		return;
	}

	entry.body.textContent = "";
	if (!lines || lines.length === 0) {
		const empty = document.createElement("div");
		empty.className = "pdf-text-empty";
		empty.textContent = "This page has no extractable text (it may be a scanned image).";
		entry.body.appendChild(empty);
		entry.state = "done";
		return;
	}

	const paragraphs = paragraphsFromLines(lines);
	for (const para of paragraphs) {
		const p = document.createElement("p");
		p.className = "pdf-paragraph";
		for (const line of para) {
			const span = document.createElement("span");
			span.className = "pdf-line";
			span.textContent = line.text;
			p.appendChild(span);
		}
		entry.body.appendChild(p);
	}

	if (state.waspOn) applyTextGradient(entry.body, readerIsDark());
	entry.state = "done";
}

/**
 * Group raw text items into visual lines, then join with space/partial-gap
 * heuristics derived from item geometry.
 */
function linesFromContent(textContent) {
	const items = Array.isArray(textContent.items) ? textContent.items : [];
	const lines = [];
	let cur = null;

	const flush = () => {
		if (cur && cur.items.length) lines.push(cur);
		cur = null;
	};

	for (const it of items) {
		if (!it || it.str === undefined) {
			if (it && it.hasEOL) flush();
			continue;
		}
		if (it.str === "") {
			if (it.hasEOL) flush();
			continue;
		}
		const tr = it.transform || [1, 0, 0, 1, 0, 0];
		const x = tr[4];
		const y = tr[5];
		const fh = Math.hypot(tr[2], tr[3]) || it.height || 10;
		if (!cur) cur = { y, items: [] };
		else if (Math.abs(cur.y - y) > Math.max(2, fh * 0.4)) {
			flush();
			cur = { y, items: [] };
		}
		cur.items.push({ x, width: it.width || 0, str: it.str, fh });
		if (it.hasEOL) flush();
	}
	flush();

	return lines
		.map((line) => {
			line.items.sort((a, b) => a.x - b.x);
			let text = "";
			for (let i = 0; i < line.items.length; i++) {
				const item = line.items[i];
				if (i > 0) {
					const prev = line.items[i - 1];
					const gap = item.x - (prev.x + prev.width);
					if (gap > Math.max(0.5, item.fh * 0.15)) text += " ";
				}
				text += item.str;
			}
			const fh = Math.max(...line.items.map((i) => i.fh));
			return { y: line.y, text: text.replace(/\s+$/, ""), fh };
		})
		.filter((l) => l.text !== "")
		.sort((a, b) => b.y - a.y); // PDF y grows upward
}

/** Split lines into paragraphs using vertical gaps. */
function paragraphsFromLines(lines) {
	const avgH =
		lines.reduce((s, l) => s + l.fh, 0) / Math.max(1, lines.length) || 10;
	const paras = [];
	let para = [];
	for (let i = 0; i < lines.length; i++) {
		if (i > 0) {
			const gap = lines[i - 1].y - lines[i].y;
			if (gap > 1.5 * avgH) {
				if (para.length) paras.push(para);
				para = [];
			}
		}
		para.push(lines[i]);
	}
	if (para.length) paras.push(para);
	return paras;
}

/** Apply the WaspLine gradient to every line span in a text-view page. */
function applyTextGradient(container, isDark) {
	const pal = paletteFor(isDark);
	const fade = fadePercent(settings.wpGradientSize);
	const lines = container.querySelectorAll(".pdf-line");
	let idx = 0;
	for (const span of lines) {
		const dir = idx % 2 === 0 ? 270 : 90;
		const active = Math.floor(idx / 2) % 2 === 0 ? pal.c1 : pal.c2;
		idx++;
		const st = span.style;
		st.backgroundImage = lineGradient(dir, pal, fade, active);
		st.backgroundSize = "100% 100%";
		st.backgroundRepeat = "no-repeat";
		st.webkitBackgroundClip = "text";
		st.backgroundClip = "text";
		st.color = "transparent";
		st.webkitTextFillColor = "transparent";
	}
	container.classList.add("waspline");
}

function clearTextGradient(container) {
	container.classList.remove("waspline");
	for (const span of container.querySelectorAll(".pdf-line")) {
		const st = span.style;
		st.backgroundImage = "";
		st.backgroundSize = "";
		st.backgroundRepeat = "";
		st.webkitBackgroundClip = "";
		st.backgroundClip = "";
		st.color = "";
		st.webkitTextFillColor = "";
	}
}

function refreshTextGradients() {
	const isDark = readerIsDark();
	for (const entry of state.text.entries) {
		if (entry.state !== "done") continue;
		if (state.waspOn) applyTextGradient(entry.body, isDark);
		else clearTextGradient(entry.body);
	}
}

function applyTextViewZoom() {
	// Scale the text view font with the current zoom level.
	el.textView.style.fontSize = `calc(${state.zoomBasePx}px * ${state.scale})`;
}

// ===========================================================================
// View switching, navigation, zoom
// ===========================================================================

function setView(view, { preserveScroll = true } = {}) {
	if (view !== "layout" && view !== "text") view = "layout";
	state.view = view;
	sessionSet("wl.view", view);
	updateToggleButtons();

	const isLayout = view === "layout";
	el.layoutView.hidden = !isLayout;
	el.textView.hidden = isLayout;

	if (!state.pdf) return;

	if (isLayout) {
		if (state.layout.entries.length === 0) buildLayout();
		else refreshLayoutGradients();
	} else {
		if (state.text.entries.length === 0) buildText();
		else refreshTextGradients();
	}
	if (!preserveScroll) window.scrollTo(0, 0);
	requestAnimationFrame(updateCurrentPage);
}

/** Return [{num, el}] for the active view. */
function activePageElements() {
	if (state.view === "layout") {
		return state.layout.entries.map((e) => ({ num: e.num, el: e.el }));
	}
	return state.text.entries.map((e) => ({ num: e.num, el: e.el }));
}

function updateCurrentPage() {
	const pages = activePageElements();
	if (!pages.length) return;
	const threshold = 90;
	let current = pages[0].num;
	for (const p of pages) {
		const r = p.el.getBoundingClientRect();
		if (r.top <= threshold) current = p.num;
		else break;
	}
	if (String(current) !== el.pageNum.value && document.activeElement !== el.pageNum) {
		el.pageNum.value = String(current);
	}
}

function scrollToPage(num) {
	num = clamp(parseInt(num, 10) || 1, 1, state.numPages || 1);
	const pages = activePageElements();
	const target = pages.find((p) => p.num === num);
	if (!target) return;
	const toolbar = document.querySelector(".toolbar");
	const offset = toolbar ? toolbar.getBoundingClientRect().height + 12 : 12;
	const y = target.el.getBoundingClientRect().top + window.scrollY - offset;
	window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
	el.pageNum.value = String(num);
}

function updateZoomLabel() {
	el.zoomLevel.textContent = `${Math.round(state.scale * 100)}%`;
}

function setScale(
	scale,
	{ keepPage = true, anchor = null, preserveScroll = true } = {}
) {
	const prev = state.scale;
	const next = clamp(scale, 0.25, 5);
	const changed = Math.abs(prev - next) >= 0.0001;
	state.scale = next;
	if (!changed && !anchor) return;
	const current = parseInt(el.pageNum.value, 10) || 1;
	updateZoomLabel();
	applyTextViewZoom();

	if (state.view === "layout" && state.pdf) {
		if (changed) {
			rebuildLayoutAtScale({
				preserveScroll: preserveScroll && !anchor
			});
		}
		if (anchor) scrollToZoomAnchor(anchor);
		else if (changed && keepPage) {
			requestAnimationFrame(() => scrollToPage(current));
		}
	} else if (anchor) {
		// Text view only needs the font size to change; keep the same words
		// under the pinch or cursor.
		scrollToZoomAnchor(anchor);
	}
}

function rebuildLayoutAtScale({ preserveScroll = true } = {}) {
	const prevScrollY = window.scrollY;
	const prevFirst = activePageElements();
	// Remember which page was at the top of the viewport.
	let anchor = null;
	const threshold = 90;
	for (const p of prevFirst) {
		const r = p.el.getBoundingClientRect();
		if (r.top <= threshold) anchor = p.num;
		else break;
	}
	if (state.layout.observer) state.layout.observer.disconnect();
	for (const e of state.layout.entries) {
		try {
			e.renderTask?.cancel();
			e.canvasTask?.cancel();
		} catch {
			/* ignore */
		}
	}
	el.layoutView.textContent = "";
	buildLayout();
	if (!preserveScroll) return;
	// Restore approximate scroll position synchronously.
	window.scrollTo(0, prevScrollY);
	if (anchor) {
		requestAnimationFrame(() => {
			const pages = activePageElements();
			const t = pages.find((p) => p.num === anchor);
			if (t) {
				const toolbar = document.querySelector(".toolbar");
				const offset = toolbar ? toolbar.getBoundingClientRect().height + 12 : 12;
				const y = t.el.getBoundingClientRect().top + window.scrollY - offset;
				window.scrollTo(0, Math.max(0, y));
			}
		});
	}
}

function fitWidth() {
	if (!state.pdf) return;
	const avail = Math.max(200, el.viewer.clientWidth - 40);
	const s = avail / state.defaultDims.w;
	setScale(s, { keepPage: true });
}

// ---------------------------------------------------------------------------
// Gesture zoom (pinch, trackpad, Ctrl+wheel)
// ---------------------------------------------------------------------------

/** The visible document container and its page element selector. */
function activeViewEl() {
	return state.view === "layout" ? el.layoutView : el.textView;
}

function zoomPageSelector() {
	return state.view === "layout" ? ".pdf-page" : ".pdf-text-page";
}

/**
 * Pin a viewport point to a page and relative position inside it, so a zoom can
 * keep the same words under the user's fingers or cursor.
 */
function captureZoomAnchor(x, y) {
	const view = activeViewEl();
	if (!view) return null;
	const selector = zoomPageSelector();
	let page = null;
	const hit = document.elementFromPoint(x, y);
	if (hit) page = hit.closest(selector);
	if (!page) {
		let best = null;
		let bestDist = Infinity;
		for (const candidate of view.querySelectorAll(selector)) {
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

/** Scroll so the anchored page point lands back under the anchor coordinates. */
function scrollToZoomAnchor(anchor) {
	if (!anchor) return;
	const view = activeViewEl();
	if (!view) return;
	const page = view.querySelector(
		`${zoomPageSelector()}[data-page="${anchor.page}"]`
	);
	if (!page) return;
	const r = page.getBoundingClientRect();
	const dx = r.left + anchor.rx * r.width - anchor.x;
	const dy = r.top + anchor.ry * r.height - anchor.y;
	if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) window.scrollBy(dx, dy);
}

// Wheel deltas arrive in pixels, lines, or pages depending on the device.
// Normalise to pixels so a mouse notch, a line-mode wheel, and a trackpad
// pinch all zoom at the same rate the system scrolls.
function wheelDeltaPx(e) {
	if (e.deltaMode === 1) return e.deltaY * 33;
	if (e.deltaMode === 2) return e.deltaY * window.innerHeight;
	return e.deltaY;
}

// Coalesce preview updates to one per animation frame. High-resolution
// trackpads can fire far more wheel events than the screen can paint, and
// writing `zoom` on every one of them forces a layout each time.
let previewFrame = 0;
let pendingPreview = null;

/** Lightweight visual zoom while a gesture is in progress. */
function applyZoomPreview(scale, anchor) {
	pendingPreview = { scale, anchor };
	if (previewFrame) return;
	previewFrame = requestAnimationFrame(() => {
		previewFrame = 0;
		const next = pendingPreview;
		pendingPreview = null;
		const view = activeViewEl();
		if (!next || !view) return;
		view.style.zoom = String(clamp(next.scale, 0.25, 5) / state.scale);
		el.zoomLevel.textContent = `${Math.round(next.scale * 100)}%`;
		if (next.anchor) scrollToZoomAnchor(next.anchor);
	});
}

function clearZoomPreview() {
	if (previewFrame) {
		cancelAnimationFrame(previewFrame);
		previewFrame = 0;
	}
	pendingPreview = null;
	for (const view of [el.layoutView, el.textView]) {
		if (view) view.style.zoom = "";
	}
	updateZoomLabel();
}

/** Replace the preview with a real re-render at the final scale. */
function commitZoomPreview(scale, anchor) {
	clearZoomPreview();
	if (Math.abs(scale - state.scale) >= 0.0001) {
		setScale(scale, { keepPage: false, anchor, preserveScroll: false });
	}
}

// ===========================================================================
// Toggles
// ===========================================================================

function toggleWasp() {
	state.waspOn = !state.waspOn;
	sessionSet("wl.waspOn", state.waspOn ? "1" : "0");
	updateToggleButtons();
	if (state.view === "layout") refreshLayoutGradients();
	else refreshTextGradients();
}

function toggleDark() {
	state.dark = !state.dark;
	sessionSet("wl.dark", state.dark ? "1" : "0");
	applyTheme();
	// The layout canvas is coloured before the CSS inversion, so its glyphs
	// invert together with the page and need no re-render. The clean text view
	// paints gradients in CSS, so it does need a refresh.
	if (state.view !== "layout") refreshTextGradients();
}

// ===========================================================================
// Local files & drag and drop
// ===========================================================================

function openLocalFile(file) {
	if (!file) return;
	if (file.type && file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
		setStatus(`"${file.name}" does not look like a PDF.`);
		return;
	}
	const url = URL.createObjectURL(file);
	setStatus(`Opening ${file.name}…`);
	openPdf(url, { isLocal: true });
	// Reset the input so the same file can be chosen again.
	el.fileInput.value = "";
}

function wireDragAndDrop() {
	let dragDepth = 0;
	const show = () => {
		el.dropOverlay.hidden = false;
	};
	const hide = () => {
		el.dropOverlay.hidden = true;
	};

	window.addEventListener("dragenter", (e) => {
		if (!e.dataTransfer) return;
		e.preventDefault();
		dragDepth++;
		show();
	});
	window.addEventListener("dragover", (e) => {
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
	});
	window.addEventListener("dragleave", (e) => {
		e.preventDefault();
		dragDepth = Math.max(0, dragDepth - 1);
		if (dragDepth === 0) hide();
	});
	window.addEventListener("drop", (e) => {
		e.preventDefault();
		dragDepth = 0;
		hide();
		const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
		if (file) openLocalFile(file);
	});
}

// ===========================================================================
// Startup
// ===========================================================================

async function init() {
	// Load settings first so the theme is correct on first paint.
	const stored = await storageGet(STORAGE_DEFAULTS);
	Object.assign(settings, stored);
	// Defaults for toggles (session overrides storage).
	state.waspOn = sessionGet("wl.waspOn") != null
		? sessionGet("wl.waspOn") === "1"
		: isTrue(settings.wpEnable);
	state.dark = sessionGet("wl.dark") != null
		? sessionGet("wl.dark") === "1"
		: isTrue(settings.pdfDark);

	const sessionView = sessionGet("wl.view");
	state.view = sessionView === "text" || sessionView === "layout"
		? sessionView
		: settings.pdfDefaultView === "text"
		? "text"
		: "layout";

	applyTheme();
	updateZoomLabel();

	wireEvents();
	wireDragAndDrop();
	wireKeyboard();
	wireGestures();
	wireMessages();
	wireStorageChanges();
	wireOriginalLinks();

	// Resolve the source.
	const file = getFileParam();
	if (file) {
		setOpenOriginal(file);
		el.emptyOriginal.hidden = true;
		// `pdfAutoOpen` only controls background interception. Once the reader
		// is open (manually or automatically), always load the document.
		openPdf(file);
	} else {
		showPanel("empty");
		setOpenOriginal("");
	}
}

function wireEvents() {
	el.prevPage.addEventListener("click", () =>
		scrollToPage((parseInt(el.pageNum.value, 10) || 1) - 1)
	);
	el.nextPage.addEventListener("click", () =>
		scrollToPage((parseInt(el.pageNum.value, 10) || 1) + 1)
	);
	el.pageNum.addEventListener("change", () => scrollToPage(el.pageNum.value));
	el.pageNum.addEventListener("keydown", (e) => {
		if (e.key === "Enter") {
			e.preventDefault();
			scrollToPage(el.pageNum.value);
			el.pageNum.blur();
		}
	});

	el.zoomIn.addEventListener("click", () => setScale(state.scale * 1.2));
	el.zoomOut.addEventListener("click", () => setScale(state.scale / 1.2));
	el.fitWidth.addEventListener("click", fitWidth);

	el.viewLayout.addEventListener("click", () => setView("layout"));
	el.viewText.addEventListener("click", () => setView("text"));

	el.waspToggle.addEventListener("click", toggleWasp);
	el.darkToggle.addEventListener("click", toggleDark);

	const triggerFile = () => el.fileInput.click();
	el.openLocal.addEventListener("click", triggerFile);
	el.emptyOpen.addEventListener("click", triggerFile);
	el.errorLocal.addEventListener("click", triggerFile);
	el.fileInput.addEventListener("change", () => openLocalFile(el.fileInput.files[0]));

	el.retryBtn.addEventListener("click", () => {
		const file = getFileParam();
		if (!file) return;
		openPdf(file);
	});

	// Track the current page while scrolling.
	let ticking = false;
	window.addEventListener(
		"scroll",
		() => {
			if (ticking) return;
			ticking = true;
			requestAnimationFrame(() => {
				ticking = false;
				updateCurrentPage();
			});
		},
		{ passive: true }
	);
	window.addEventListener("resize", () => applyTextViewZoom());
	watchDevicePixelRatio();

	window.addEventListener("beforeunload", () => {
		if (state.objectUrl) {
			try {
				URL.revokeObjectURL(state.objectUrl);
			} catch {
				/* ignore */
			}
		}
	});
}

/** Re-render page canvases when the display scale (DPI) changes. */
function watchDevicePixelRatio() {
	let mq = null;
	const onchange = () => {
		arm();
		if (state.pdf && state.view === "layout") {
			rebuildLayoutAtScale({ preserveScroll: true });
		}
	};
	const arm = () => {
		if (mq) mq.removeEventListener("change", onchange);
		mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
		mq.addEventListener("change", onchange, { once: true });
	};
	arm();
}

function wireOriginalLinks() {
	// "Open original" must bypass the extension's own PDF auto-open, otherwise
	// the new tab would immediately bounce back into this reader.
	const links = [el.openOriginal, el.emptyOriginal, el.startOriginal, el.errorOriginal];
	for (const a of links) {
		if (!a) continue;
		a.addEventListener("click", (e) => {
			if (a.hidden) return;
			const href = a.getAttribute("href");
			if (!href || href === "#") return;
			const url = a.href;
			if (!/^(https?|file):/i.test(url)) return; // blob: opens normally
			e.preventDefault();
			try {
				chrome.runtime.sendMessage(
					{ reqtype: "open-pdf-original", url },
					(res) => {
						if (!res || res.error) window.open(url, "_blank", "noopener");
					}
				);
			} catch {
				window.open(url, "_blank", "noopener");
			}
		});
	}
}

function wireGestures() {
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
		document.body.classList.remove("pinching");
		commitZoomPreview(finished.scale, finished.anchor);
	};

	// Two-finger pinch on touch screens. `touch-action` in the stylesheet keeps
	// the browser from page-zooming, so the document itself scales instead.
	document.addEventListener(
		"touchstart",
		(e) => {
			if (e.touches.length !== 2 || !state.pdf) return;
			const [a, b] = e.touches;
			const dist = distance(a, b);
			if (dist < 24) return;
			const mid = midpoint(a, b);
			pinch = {
				startDist: dist,
				startScale: state.scale,
				scale: state.scale,
				anchor: captureZoomAnchor(mid.x, mid.y)
			};
			document.body.classList.add("pinching");
		},
		{ passive: true }
	);

	document.addEventListener(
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
				0.25,
				5
			);
			if (pinch.anchor) {
				pinch.anchor.x = mid.x;
				pinch.anchor.y = mid.y;
			}
			applyZoomPreview(pinch.scale, pinch.anchor);
		},
		{ passive: false }
	);

	document.addEventListener(
		"touchend",
		(e) => {
			if (pinch && e.touches.length < 2) endPinch();
		},
		{ passive: true }
	);
	document.addEventListener("touchcancel", endPinch, { passive: true });

	// Trackpad pinch and Ctrl+wheel. Chromium reports trackpad pinch as a wheel
	// event with ctrlKey set; both paths should scale the PDF, not the page.
	window.addEventListener(
		"wheel",
		(e) => {
			if (!e.ctrlKey || !state.pdf) return;
			e.preventDefault();
			const now = performance.now();
			if (!wheel || now - wheel.at > 600) {
				wheel = {
					scale: state.scale,
					anchor: captureZoomAnchor(e.clientX, e.clientY),
					at: now,
					timer: 0
				};
			}
			wheel.at = now;
			// ~35% per standard 100px notch; matches the pace of the system's
			// own scroll/zoom instead of crawling on line-mode deltas.
			const exponent = clamp(-wheelDeltaPx(e) * 0.003, -0.6, 0.6);
			wheel.scale = clamp(wheel.scale * Math.exp(exponent), 0.25, 5);
			if (wheel.anchor) {
				wheel.anchor.x = e.clientX;
				wheel.anchor.y = e.clientY;
			}
			applyZoomPreview(wheel.scale, wheel.anchor);
			clearTimeout(wheel.timer);
			wheel.timer = setTimeout(() => {
				if (!wheel) return;
				const finished = wheel;
				wheel = null;
				commitZoomPreview(finished.scale, finished.anchor);
			}, 150);
		},
		{ passive: false }
	);
}

function wireKeyboard() {
	window.addEventListener("keydown", (e) => {
		// Ctrl+Shift+K — toggle WaspLine.
		if (e.ctrlKey && e.shiftKey && (e.key === "K" || e.key === "k")) {
			e.preventDefault();
			toggleWasp();
			return;
		}
		// Ctrl+Shift+L — toggle Layout / Text.
		if (e.ctrlKey && e.shiftKey && (e.key === "L" || e.key === "l")) {
			e.preventDefault();
			setView(state.view === "layout" ? "text" : "layout");
			return;
		}
	});
}

function wireMessages() {
	if (!(globalThis.chrome && chrome.runtime && chrome.runtime.onMessage)) return;
	let myTabId = null;
	if (chrome.tabs && chrome.tabs.getCurrent) {
		chrome.tabs.getCurrent((tab) => {
			myTabId = tab && tab.id;
		});
	}
	chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
		if (!msg || msg.reqtype !== "pdf-command") return false;
		if (msg.targetTabId != null && myTabId != null && msg.targetTabId !== myTabId) {
			return false;
		}
		switch (msg.command) {
			case "layout-text":
				setView(state.view === "layout" ? "text" : "layout");
				break;
			case "toggle-invert":
				toggleDark();
				break;
			case "toggle-waspline":
				toggleWasp();
				break;
		}
		sendResponse({ ok: true });
		return true;
	});
}

function wireStorageChanges() {
	if (!(globalThis.chrome && chrome.storage && chrome.storage.onChanged)) return;
	chrome.storage.onChanged.addListener((changes, area) => {
		if (area && area !== "local") return;
		let themeChanged = false;
		let gradientChanged = false;
		for (const [key, change] of Object.entries(changes)) {
			if (!(key in STORAGE_DEFAULTS)) continue;
			settings[key] = change.newValue;
			if (key === "wpEnable") {
				state.waspOn = isTrue(change.newValue);
				gradientChanged = true;
				updateToggleButtons();
			}
			if (key === "pdfDark") {
				state.dark = isTrue(change.newValue);
				themeChanged = true;
			}
			if (["s_bg", "s_text", "s_link", "s_table", "font", "fontsize"].includes(key))
				themeChanged = true;
			if (
				[
					"wpColor1",
					"wpColor2",
					"wpTextColor",
					"wpUseDpText",
					"wpGradientSize",
					"wpAutoContrast",
				].includes(key)
			)
				gradientChanged = true;
		}
		if (themeChanged) applyTheme();
		if (gradientChanged) {
			if (state.view === "layout") refreshLayoutGradients(true);
			else refreshTextGradients();
		}
	});
}

// Kick things off.
init().catch((err) => {
	console.error("WaspLine PDF reader failed to initialise", err);
	showError(
		"Reader failed to start",
		describeError(err),
		{ retry: false }
	);
});
