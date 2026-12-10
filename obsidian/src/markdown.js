import { MarkdownView, Notice } from "obsidian";

// Glyph mode wraps every character in a span, so cap it for mobile memory.
const MAX_GLYPH_CHARS = 80000;

let frame = 0;
let warnedLong = false;

/** Coalesce refreshes: many workspace events can fire in one tick. */
export function requestRefresh(plugin) {
  // A timer rather than requestAnimationFrame: rAF is throttled when the
  // Obsidian window is minimised or hidden, which would leave a note unstyled.
  if (frame) clearTimeout(frame);
  frame = setTimeout(() => {
    frame = 0;
    apply(plugin);
  }, 16);
}

export function apply(plugin) {
  const W = window.WaspLine;
  if (!W) return;

  const s = plugin.settings;
  const body = document.body;

  // Which views get colour. Reading and editing are styled by separate scopes,
  // so one can be turned off without touching the other.
  const inReading = s.scope !== "editing";
  const inEditing = s.scope !== "reading";

  const lineMode = s.enabled && s.mode === "line" && inReading;
  body.classList.toggle("waspline-line", lineMode);
  body.classList.toggle("waspline-live", s.enabled && inEditing);
  body.classList.toggle("waspline-headings", s.enabled && s.includeHeadings);

  body.style.setProperty("--wl-color-1", s.colors[0]);
  body.style.setProperty("--wl-color-2", s.colors[1]);
  // The extension fades over a share of each line's width, then leaves the rest
  // plain. 50 (the default) fades out by roughly a third of the line.
  const fadePct = Math.max(0, Math.min(100, s.gradientSize)) * 0.7;
  body.style.setProperty("--wl-fade", fadePct.toFixed(1) + "%");
  if (s.textColor) body.style.setProperty("--wl-text", s.textColor);
  else body.style.removeProperty("--wl-text");

  if (!s.enabled || s.mode !== "glyph" || !inReading) {
    W.reset();
    plugin._wlRoot = null;
    plugin._wlSig = null;
    return;
  }

  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
  const container = view && view.getMode() === "preview" ? view.previewMode.containerEl : null;

  if (!container || !container.isConnected) {
    W.reset();
    plugin._wlRoot = null;
    plugin._wlSig = null;
    return;
  }

  // A long note would generate tens of thousands of spans. Fall back to the
  // CSS line effect for that note instead of freezing the phone.
  if ((container.textContent || "").length > MAX_GLYPH_CHARS) {
    body.classList.add("waspline-line");
    W.reset();
    plugin._wlRoot = null;
    plugin._wlSig = null;
    if (!warnedLong) {
      warnedLong = true;
      new Notice("WaspLine: note is long — using line mode for performance.");
    }
    return;
  }

  const sig = JSON.stringify([
    s.colors,
    s.textColor,
    s.gradientSize,
    s.autoContrast,
    s.includeHeadings
  ]);

  // Obsidian can re-render the preview in place, wiping our spans while the
  // root stays the same. Check the DOM, not just the core's state.
  const hasSpans = !!container.querySelector("[data-dpw-char]");
  if (plugin._wlRoot === container && plugin._wlSig === sig && hasSpans) return;

  const theme = pageColors(container);
  W.apply({
    colors: s.colors.slice(),
    textColor: s.textColor || theme.textColor,
    background: theme.background,
    gradientSize: s.gradientSize,
    mode: "full",
    autoContrast: s.autoContrast,
    includeHeadings: s.includeHeadings,
    root: container
  });

  plugin._wlRoot = container;
  plugin._wlSig = sig;
}

export function teardown(plugin) {
  if (window.WaspLine) window.WaspLine.reset();

  const body = document.body;
  body.classList.remove("waspline-line", "waspline-live", "waspline-headings");
  for (const prop of ["--wl-color-1", "--wl-color-2", "--wl-size", "--wl-fade", "--wl-text"]) {
    body.style.removeProperty(prop);
  }

  plugin._wlRoot = null;
  plugin._wlSig = null;
}

/** "rgb(30, 30, 30)" -> "#1e1e1e", or null when transparent/unparseable. */
function toHex(color) {
  const m = /^rgba?\(([^)]+)\)$/i.exec((color || "").trim());
  if (!m) return null;
  const parts = m[1].split(",").map((n) => parseFloat(n));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length > 3 && parts[3] === 0) return null;
  return (
    "#" +
    parts
      .slice(0, 3)
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0"))
      .join("")
  );
}

/** Resolve the effective page background and text colour for contrast. */
function pageColors(el) {
  let node = el;
  let background = null;
  while (node && !background) {
    background = toHex(getComputedStyle(node).backgroundColor);
    node = node.parentElement;
  }
  return {
    background: background || "#ffffff",
    textColor: toHex(getComputedStyle(el).color) || "#000000"
  };
}
