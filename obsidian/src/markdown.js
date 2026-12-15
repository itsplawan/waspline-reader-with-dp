import { MarkdownView, Notice } from "obsidian";

// Glyph mode wraps every character in a span, so cap it for mobile memory.
const MAX_GLYPH_CHARS = 80000;
// Beyond this many measured lines the per-line paint costs more than it is
// worth; the per-block CSS gradient takes over.
const MAX_PAINTED_LINES = 20000;

const BODY_BLOCKS = "p, li, blockquote, dd, dt, figcaption, td, th";
const HEADING_BLOCKS = "h1, h2, h3, h4, h5, h6";

// Elements that open a new block. Text inside one of these is measured by that
// element, never by an ancestor, so a list item's own text and its nested list
// are counted separately.
const NESTED_BLOCKS = new Set([
  "P", "DIV", "LI", "UL", "OL", "BLOCKQUOTE", "PRE", "TABLE", "THEAD", "TBODY",
  "TR", "TD", "TH", "SECTION", "ARTICLE", "FIGURE", "FIGCAPTION", "DETAILS",
  "SUMMARY", "H1", "H2", "H3", "H4", "H5", "H6", "HR"
]);

// Containers whose text keeps its own styling.
const SKIP_ANCESTORS = "pre, .callout, .markdown-embed, .popover, .math, .mermaid";

// Editor lines that keep their own styling: code, frontmatter, and rendered
// blocks such as tables and embedded notes.
const EDITOR_SKIP = ".HyperMD-codeblock, .HyperMD-frontmatter, .cm-embed-block";

let frame = 0;
let warnedLong = false;

/** Coalesce refreshes: many workspace events can fire in one tick. */
export function requestRefresh(plugin) {
  if (plugin._wlOff) return;
  // A timer rather than requestAnimationFrame: rAF is throttled when the
  // Obsidian window is minimised or hidden, which would leave a note unstyled.
  if (frame) clearTimeout(frame);
  frame = setTimeout(() => {
    frame = 0;
    apply(plugin);
  }, 16);
}

/**
 * The extension's fade length: `gradientSize / 50 * 100` percent of the line,
 * so the default 50 fades across the whole line and 100 leaves it half
 * coloured at the far edge.
 */
export function fadePercent(size) {
  const s = Math.max(0, Math.min(100, Number(size) || 0));
  return Math.max(0, Math.min(200, (s / 50) * 100));
}

/**
 * Repaint after scrolling.
 *
 * CodeMirror applies its viewport changes in its own measure cycle, which can
 * run after a plain repaint and take the inline layers with it. The rewrite is
 * caught by the mutation observer in `watchEditorDom`, so this only has to
 * schedule the timer; requesting a CodeMirror measure here would be redundant
 * (and its write callback is not invoked in current Obsidian anyway).
 */
export function requestEditorPaint(plugin) {
  requestRefresh(plugin);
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

  // The plugin-controlled Markdown surface (dark/light) is applied before the
  // theme is measured, so the palette follows the surface, not the app.
  applyMarkdownSurface(plugin);
  ensureMarkdownToolbar(plugin);

  const lineMode = s.enabled && s.mode === "line";
  const fade = fadePercent(s.gradientSize);
  const theme = readTheme(plugin);
  // The surface is a plugin decision, not a theme one, so it decides the
  // palette: a forced white page must never get the dark-page lift.
  const pal = resolvePalette(s, theme, markdownSurfaceDark(plugin));

  body.classList.toggle("waspline-line", lineMode && inReading);
  body.classList.toggle("waspline-live", s.enabled && inEditing);

  body.style.setProperty("--wl-color-1", pal.c1);
  body.style.setProperty("--wl-color-2", pal.c2);
  body.style.setProperty("--wl-text", pal.base);
  body.style.setProperty("--wl-fade", fade.toFixed(1) + "%");

  // Reading view: every visual line is painted on its own, exactly like the
  // extension's reader.
  if (lineMode && inReading) paintLineGradients(plugin, s, fade, pal);
  else clearPainted(plugin);

  // The editor is painted the same way: per visual row, measured.
  if (s.enabled && inEditing) paintEditorLines(plugin, s, fade, pal);
  else unpaintEditor(plugin);

  if (!s.enabled || s.mode !== "glyph" || !inReading) {
    W.reset();
    plugin._wlRoot = null;
    plugin._wlSig = null;
    return;
  }

  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
  const container = view && view.getMode() === "preview" ? surfaceElement(view) : null;

  if (!container || !container.isConnected) {
    W.reset();
    plugin._wlRoot = null;
    plugin._wlSig = null;
    return;
  }

  // A long note would generate tens of thousands of spans. Fall back to the
  // line effect for that note instead of freezing the phone.
  if ((container.textContent || "").length > MAX_GLYPH_CHARS) {
    body.classList.add("waspline-line");
    paintLineGradients(plugin, s, fade, pal);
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

  const glyphTheme = pageColors(container);
  W.apply({
    colors: s.colors.slice(),
    textColor: s.textColor || glyphTheme.textColor,
    background: glyphTheme.background,
    gradientSize: s.gradientSize,
    mode: "full",
    autoContrast: s.autoContrast,
    includeHeadings: s.includeHeadings,
    root: container
  });

  plugin._wlRoot = container;
  plugin._wlSig = sig;
}

/**
 * Paint one gradient per visual line, copying the extension's reader:
 *
 *   active = floor(line / 2) % 2 ? colour2 : colour1
 *   dir    = line % 2 === 0 ? 270deg : 90deg
 *   fade   = gradientSize / 50 * 100  (percent of that line's own width)
 *
 * Each line's background layer is sized to the line's text, not the column, so
 * a short line finishes its ramp at its last glyph instead of staying tinted.
 */
function paintLineGradients(plugin, s, fade, pal) {
  if (!(fade > 0)) {
    clearPainted(plugin);
    return;
  }

  const containers = [];
  for (const el of document.querySelectorAll(".markdown-preview-view")) {
    if (!el.isConnected) continue;
    containers.push(el);
    watchScroller(plugin, el, () => requestRefresh(plugin));
    watchScroller(plugin, el.parentElement, () => requestRefresh(plugin));
    watchPreviewDom(plugin, el);
  }

  // Anything that changes how a line is drawn invalidates every layer.
  const sig = JSON.stringify([
    pal.c1,
    pal.c2,
    pal.base,
    fade,
    s.includeHeadings,
    Math.round(window.innerWidth),
    containers.map((el) => Math.round(el.clientWidth))
  ]);

  if (plugin._wlPaintSig !== sig) {
    unpaintAll(plugin);
    plugin._wlPaintSig = sig;
    plugin._wlBlockSig = new WeakMap();
  }
  const marks = plugin._wlBlockSig;

  // Line mode paints both body and heading blocks so headings still take part
  // in the rhythm, exactly as a heading is a line in the extension's page.
  // They are only *coloured* when the setting asks for it.
  const selector = `${BODY_BLOCKS}, ${HEADING_BLOCKS}`;

  // Where each rendered section starts in the note. This is the anchor for the
  // rhythm: it is deterministic, so the flow matches the editor and can be
  // reproduced instead of depending on a hash of the text.
  const sectionLines = sectionLineMap(plugin);

  // Measure first, write afterwards: interleaving getClientRects with style
  // writes would force a reflow per block.
  const measured = [];
  let total = 0;

  for (const container of containers) {
    const sizer = container.querySelector(".markdown-preview-sizer");
    const sections = sizer ? [...sizer.children] : [container];

    for (const section of sections) {
      if (total > MAX_PAINTED_LINES) break;

      const blocks = [];
      if (section.matches(selector)) blocks.push(section);
      blocks.push(...section.querySelectorAll(selector));
      if (!blocks.length) continue;

      const start = sectionLines.get(section);
      const base = typeof start === "number" ? start : textHash(section.textContent || "") % 4;
      let offset = 0;

      for (const block of blocks) {
        if (block.closest(SKIP_ANCESTORS)) continue;

        const isHeading = block.matches(HEADING_BLOCKS);
        const paint = !isHeading || s.includeHeadings;

        // Scrolling mounts new blocks, and Obsidian can also recycle a block's
        // element for other content. Skip only what is already painted with
        // this palette *and* still holds the same text.
        const hash = textHash(block.textContent || "");
        const mark = marks.get(block);
        const fresh = mark && mark.sig === sig && mark.hash === hash && block.isConnected;

        let rows;
        if (fresh) {
          rows = mark.rows;
        } else {
          const lines = measureLines(block);
          rows = lines.length;
          marks.set(block, { sig, hash, rows });
          if (!rows) continue;

          if (paint) {
            measured.push({
              block,
              hash,
              lines,
              phase: (base + offset) % 4,
              base: pal.base,
              // Border widths shift the padding box, where positions start.
              originX: block.getBoundingClientRect().left + block.clientLeft,
              originY: block.getBoundingClientRect().top + block.clientTop
            });
          }
        }
        if (!rows) continue;

        total += rows;
        if (total > MAX_PAINTED_LINES) break;

        // A skipped heading still consumes its lines, so the rhythm continues
        // across it rather than jumping.
        offset += rows;
      }
    }
  }

  for (const item of measured) {
    const images = [];
    const sizes = [];
    const positions = [];

    for (let i = 0; i < item.lines.length; i++) {
      const n = item.phase + i;
      const line = item.lines[i];
      const colour = Math.floor(n / 2) % 2 === 0 ? pal.c1 : pal.c2;
      const dir = n % 2 === 0 ? 270 : 90;
      const w = Math.max(1, line.right - line.left);
      const h = Math.max(1, line.bottom - line.top);

      images.push(lineGradient(colour, item.base, fade, dir));
      sizes.push(`${w.toFixed(1)}px ${h.toFixed(1)}px`);
      positions.push(
        `${(line.left - item.originX).toFixed(1)}px ${(line.top - item.originY).toFixed(1)}px`
      );
    }

    const st = item.block.style;
    st.setProperty("background-image", images.join(", "));
    st.setProperty("background-size", sizes.join(", "));
    st.setProperty("background-position", positions.join(", "));
    st.setProperty("background-repeat", "no-repeat");
    // The clip itself is scoped to this attribute, so a block that was never
    // painted keeps its normal text colour instead of turning invisible.
    item.block.setAttribute("data-wl-painted", "1");
    marks.set(item.block, { sig, hash: item.hash, rows: item.lines.length });
    plugin._wlPainted.add(item.block);
  }

  // Scrolling mounts and drops many blocks; do not hold detached ones forever.
  if (plugin._wlPainted.size > 4000) {
    for (const el of plugin._wlPainted) {
      if (!el.isConnected) plugin._wlPainted.delete(el);
    }
  }
}

/** 32-bit FNV-1a of a string; stable across sessions. */
function textHash(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * The text boxes of one block, merged into visual lines. Ranges give a rect per
 * line (and per inline run); rects that share a band are folded together.
 */
function measureLines(block) {
  const nodes = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
      let p = node.parentElement;
      while (p && p !== block) {
        if (NESTED_BLOCKS.has(p.tagName)) return NodeFilter.FILTER_REJECT;
        p = p.parentElement;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  let node = walker.nextNode();
  while (node) {
    nodes.push(node);
    if (nodes.length > 4000) break;
    node = walker.nextNode();
  }
  if (!nodes.length) return [];

  const rects = [];
  const range = document.createRange();
  for (const text of nodes) {
    range.selectNodeContents(text);
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      rects.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
    }
  }
  range.detach?.();

  if (!rects.length) return [];
  rects.sort((a, b) => a.top - b.top || a.left - b.left);

  const lines = [];
  for (const r of rects) {
    let hit = null;
    for (let i = lines.length - 1; i >= 0 && i >= lines.length - 40; i--) {
      const l = lines[i];
      const overlap = Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top);
      const minHeight = Math.min(l.bottom - l.top, r.bottom - r.top);
      if (overlap > minHeight * 0.5) {
        hit = l;
        break;
      }
    }
    if (hit) {
      hit.left = Math.min(hit.left, r.left);
      hit.right = Math.max(hit.right, r.right);
      hit.top = Math.min(hit.top, r.top);
      hit.bottom = Math.max(hit.bottom, r.bottom);
    } else {
      lines.push({ ...r });
    }
  }

  lines.sort((a, b) => a.top - b.top);
  return lines;
}

/**
 * Repaint when a scroller moves. Listeners are attached to the scrolling
 * elements themselves: a `scroll` event is dispatched at its element and does
 * not reach the document, so a delegated listener never fires.
 *
 * The bookkeeping lives on the plugin, not on the element: a flag stored on the
 * element outlives a plugin reload, and the reloaded plugin would then never
 * attach its own listener.
 */
function watchScroller(plugin, el, handler) {
  if (!el || !plugin._wlScrollers || plugin._wlScrollers.has(el)) return;
  plugin._wlScrollers.add(el);
  plugin.registerDomEvent(el, "scroll", handler, { passive: true });
}

/**
 * Repaint when Obsidian mounts or drops sections. Reading view renders only the
 * window around the viewport, so scrolling replaces whole sections — and each
 * new one arrives without its layers.
 */
function watchPreviewDom(plugin, container) {
  const sizer = container.querySelector(".markdown-preview-sizer");
  if (!sizer || !plugin._wlPreviewObservers || plugin._wlPreviewObservers.has(sizer)) return;
  plugin._wlPreviewObservers.add(sizer);
  const observer = new MutationObserver(() => requestRefresh(plugin));
  observer.observe(sizer, { childList: true, subtree: true, characterData: true });
  plugin.register(() => observer.disconnect());
}

/**
 * Where each rendered section starts in the note, taken from Obsidian's own
 * preview renderer. Reading view mounts only the window around the viewport, so
 * a counter over the note is not stable; a section's source line is, and it is
 * the same anchor the editor uses.
 */
function sectionLineMap(plugin) {
  const map = new WeakMap();
  for (const leaf of plugin.app.workspace.getLeavesOfType("markdown")) {
    const renderer = leaf.view && leaf.view.previewMode && leaf.view.previewMode.renderer;
    const sections = renderer && renderer.sections;
    if (!Array.isArray(sections)) continue;
    for (const section of sections) {
      if (!section || !section.el) continue;
      // `start` is a document position in current Obsidian, but older builds
      // hand over a plain line number.
      const start = section.start;
      const line =
        typeof start === "number"
          ? start
          : start && typeof start.line === "number"
            ? start.line
            : null;
      if (line !== null) map.set(section.el, line);
    }
  }
  return map;
}

/**
 * Live Preview and source mode.
 *
 * CodeMirror keeps one `.cm-line` per *source* line, and a long source line
 * wraps into several visual rows. Styling the element therefore stretches a
 * single gradient down the whole wrapped block — colour along one edge, plain
 * at the other, identical on every row. Measuring the rows and painting one
 * layer each gives the editor the same rhythm as Reading view.
 *
 * The phase is the line's own number in the note, plus one step per visual row
 * inside it. Note positions do not move with the scroll, and Reading view uses
 * the same anchor through its section map, so both views produce the same flow.
 */
function paintEditorLines(plugin, s, fade, pal) {
  // Painted elements are recycled as lines scroll, so start clean each time.
  unpaintEditor(plugin);
  if (!(fade > 0)) return;

  const measured = [];
  let total = 0;
  let fallback = 0;

  for (const sv of document.querySelectorAll(".markdown-source-view.mod-cm6")) {
    // Obsidian keeps every leaf's editor mounted; the hidden ones have no box.
    if (!sv.isConnected || !sv.offsetParent) continue;

    watchScroller(plugin, sv.querySelector(".cm-scroller"), () => requestEditorPaint(plugin));
    watchEditorDom(plugin, sv);

    const content = sv.querySelector(".cm-content");
    const cm = content && content.cmTile && content.cmTile.view;

    for (const el of sv.querySelectorAll(".cm-line")) {
      if (el.matches(EDITOR_SKIP)) continue;
      // A rendered block (table, embed) lives inside the line; leave it alone.
      if (el.querySelector(".cm-embed-block, .cm-table-widget")) continue;

      const isHeading = el.classList.contains("HyperMD-header");
      const paint = !isHeading || s.includeHeadings;

      const lines = measureLines(el);
      if (!lines.length) {
        // Still consumes a note line, so the rhythm carries across it.
        fallback++;
        continue;
      }

      // The line's own number is the anchor — no accumulating counter, so a
      // recycled element cannot shift anything.
      let base = fallback;
      if (cm) {
        try {
          base = cm.state.doc.lineAt(cm.posAtDOM(el, 0)).number - 1;
        } catch {
          base = fallback;
        }
      }
      fallback = base + lines.length;
      if (!paint) continue;

      total += lines.length;
      if (total > MAX_PAINTED_LINES) break;

      const rect = el.getBoundingClientRect();
      measured.push({
        el,
        lines,
        base,
        originX: rect.left + el.clientLeft,
        originY: rect.top + el.clientTop
      });
    }
  }

  for (const item of measured) {
    const images = [];
    const sizes = [];
    const positions = [];

    for (let i = 0; i < item.lines.length; i++) {
      const n = item.base + i;
      const line = item.lines[i];
      const colour = Math.floor(n / 2) % 2 === 0 ? pal.c1 : pal.c2;
      const dir = n % 2 === 0 ? 270 : 90;
      const w = Math.max(1, line.right - line.left);
      const h = Math.max(1, line.bottom - line.top);

      images.push(`linear-gradient(${dir}deg, ${colour} 0%, ${pal.base} ${fade}%)`);
      sizes.push(`${w.toFixed(1)}px ${h.toFixed(1)}px`);
      positions.push(
        `${(line.left - item.originX).toFixed(1)}px ${(line.top - item.originY).toFixed(1)}px`
      );
    }

    const st = item.el.style;
    st.setProperty("background-image", images.join(", "));
    st.setProperty("background-size", sizes.join(", "));
    st.setProperty("background-position", positions.join(", "));
    st.setProperty("background-repeat", "no-repeat");
    item.el.setAttribute("data-wl-painted", "1");
    plugin._wlEditorPainted.add(item.el);
  }
}

/**
 * CodeMirror rewrites and recycles its line elements while scrolling, which
 * drops the inline layers. Its own measure hook (`requestMeasure`) is not
 * usable here — the callback is never invoked in current Obsidian — so the
 * rewrite itself is the trigger.
 *
 * The observer also watches `style`, because CodeMirror can rewrite a line's
 * style attribute without touching its children. A mutation is only honoured
 * when the element is left with no gradient, which is what keeps this plugin's
 * own writes from feeding back into it.
 */
function watchEditorDom(plugin, sv) {
  const root = sv.querySelector(".cm-editor") || sv;
  if (!plugin._wlEditorObservers || plugin._wlEditorObservers.has(root)) return;
  plugin._wlEditorObservers.add(root);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (record.type === "attributes" && el.nodeType === 1 && el.style.backgroundImage) continue;
      requestEditorPaint(plugin);
      return;
    }
  });
  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["style", "class"]
  });
  plugin.register(() => observer.disconnect());
}

function unpaintEditor(plugin) {
  const painted = plugin._wlEditorPainted;
  if (!painted || !painted.size) return;
  for (const el of painted) {
    if (!el.isConnected) {
      painted.delete(el);
      continue;
    }
    el.style.removeProperty("background-image");
    el.style.removeProperty("background-size");
    el.style.removeProperty("background-position");
    el.style.removeProperty("background-repeat");
    el.removeAttribute("data-wl-painted");
  }
  painted.clear();
}

function unpaintAll(plugin) {
  const painted = plugin._wlPainted;
  if (!painted || !painted.size) return;
  for (const el of painted) {
    if (!el.isConnected) {
      painted.delete(el);
      continue;
    }
    el.style.removeProperty("background-image");
    el.style.removeProperty("background-size");
    el.style.removeProperty("background-position");
    el.style.removeProperty("background-repeat");
    el.removeAttribute("data-wl-painted");
  }
  painted.clear();
}

function clearPainted(plugin) {
  unpaintAll(plugin);
  plugin._wlPaintSig = null;
}

export function teardown(plugin) {
  if (window.WaspLine) window.WaspLine.reset();
  clearPainted(plugin);
  unpaintEditor(plugin);

  for (const selector of [
    ".markdown-preview-view",
    ".markdown-source-view.mod-cm6"
  ]) {
    for (const el of document.querySelectorAll(selector)) {
      el.classList.remove("wl-surface-light", "wl-surface-dark");
    }
  }
  for (const bar of document.querySelectorAll(".wl-md-toolbar")) bar.remove();

  const body = document.body;
  body.classList.remove("waspline-line", "waspline-live", "waspline-headings");
  for (const prop of ["--wl-color-1", "--wl-color-2", "--wl-size", "--wl-fade", "--wl-text"]) {
    body.style.removeProperty(prop);
  }

  plugin._wlRoot = null;
  plugin._wlSig = null;
}

/** "rgb(30, 30, 30)" or "#1e1e1e" -> "#1e1e1e", or null when unparseable. */
function toHex(color) {
  const text = (color || "").trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(text);
  if (hex) return "#" + hex[1].toLowerCase();
  const m = /^rgba?\(([^)]+)\)$/i.exec(text);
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
export function pageColors(el) {
  let node = el;
  let background = null;
  while (node && !background) {
    background = toHex(getComputedStyle(node).backgroundColor);
    node = node.parentElement;
  }
  if (!background) {
    // Obsidian's surfaces are often transparent; the theme variable is not.
    const themed = toHex(getComputedStyle(document.body).getPropertyValue("--background-primary"));
    background = themed || (document.body.classList.contains("theme-dark") ? "#1e1e1e" : "#ffffff");
  }
  return {
    background,
    textColor: toHex(getComputedStyle(el).color) || "#000000"
  };
}

/** The colours as they should actually be drawn, matching the extension. */
export function resolvePalette(s, theme, surfaceDark) {
  const bg = hexToRgb(theme.background) || { r: 255, g: 255, b: 255 };
  // The caller may know the surface better than the DOM does (the reading view
  // is a transparent wrapper, so measuring it lands on the app's chrome).
  const isDark = typeof surfaceDark === "boolean" ? surfaceDark : luminance(bg) < 0.18;

  let c1 = hexToRgb(s.colors[0]) || { r: 0, g: 0, b: 255 };
  let c2 = hexToRgb(s.colors[1]) || { r: 255, g: 0, b: 0 };
  let base = hexToRgb(s.textColor) || hexToRgb(theme.textColor) || surfaceBase(isDark);

  // A measured text colour can come from the app's chrome rather than the page.
  // When it is on the wrong side of the surface, fall back to the surface's own.
  if (!s.textColor && luminance(base) > 0.5 !== isDark) base = surfaceBase(isDark);

  // paletteFor(): on a dark page the extension lifts the colours 45% toward
  // white and the base 88%, or a saturated blue sits at ~1.8:1 contrast and
  // reads as a thin smudge.
  if (isDark && s.autoContrast) {
    c1 = lighten(c1, 0.45);
    c2 = lighten(c2, 0.45);
    base = lighten(base, 0.88);
  }

  return { c1: rgbToHex(c1), c2: rgbToHex(c2), base: rgbToHex(base), isDark };
}

/** The text colour the plugin's own surfaces are drawn with. */
function surfaceBase(isDark) {
  return isDark ? { r: 232, g: 234, b: 237 } : { r: 30, g: 30, b: 30 };
}

/** Whether the Obsidian app is on its dark theme. */
function isDarkTheme() {
  return document.body.classList.contains("theme-dark");
}

/**
 * Effective dark state of the Markdown surface. `invertMarkdown` is tri-state:
 * null follows the theme, true forces dark, false forces light.
 */
function markdownSurfaceDark(plugin) {
  const value = plugin.settings.invertMarkdown;
  return value === null ? isDarkTheme() : value;
}

/** Apply the plugin-controlled surface to every Reading and editor surface. */
function applyMarkdownSurface(plugin) {
  const dark = markdownSurfaceDark(plugin);
  const light = !dark;
  for (const selector of [
    ".markdown-preview-view",
    ".markdown-source-view.mod-cm6"
  ]) {
    for (const el of document.querySelectorAll(selector)) {
      if (!el.isConnected) continue;
      el.classList.toggle("wl-surface-light", light);
      el.classList.toggle("wl-surface-dark", dark);
    }
  }
}

/**
 * A slim top bar on the Reading view with the same toggles as the PDF view.
 *
 * It is inserted *beside* the scroller, as the first child of the reading view,
 * not inside `.markdown-preview-view`. That scroller is padded (and the padding
 * is bigger on phones), so a sticky bar inside it stops at the padding edge and
 * leaves a strip above it where the note shows through. As a sibling in the
 * reading view's flex column the bar is a fixed strip under the app header and
 * the scroller gets what is left. It is re-checked on every apply pass.
 */
function ensureMarkdownToolbar(plugin) {
  const s = plugin.settings;
  const dark = markdownSurfaceDark(plugin);
  for (const el of document.querySelectorAll(".markdown-preview-view")) {
    if (!el.isConnected) continue;
    const scroller = el;
    const host =
      el.parentElement && el.parentElement.classList.contains("markdown-reading-view")
        ? el.parentElement
        : el;
    let bar = host.querySelector(":scope > .wl-md-toolbar");
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "wl-md-toolbar";
      bar.setAttribute("role", "toolbar");
      bar.setAttribute("aria-label", "WaspLine reading controls");

      const wasp = document.createElement("button");
      wasp.type = "button";
      wasp.className = "wl-md-btn";
      wasp.textContent = "WaspLine";
      const invert = document.createElement("button");
      invert.type = "button";
      invert.className = "wl-md-btn";
      invert.textContent = "Invert";
      wasp.addEventListener("click", () => {
        s.enabled = !s.enabled;
        void plugin.saveSettings();
      });
      invert.addEventListener("click", () => {
        s.invertMarkdown =
          s.invertMarkdown === null ? !isDarkTheme() : !s.invertMarkdown;
        void plugin.saveSettings();
      });

      bar.appendChild(wasp);
      bar.appendChild(invert);
      host.insertBefore(bar, host === scroller ? scroller.firstChild : scroller);
    }
    const [waspBtn, invertBtn] = bar.children;
    waspBtn.setAttribute("aria-pressed", String(s.enabled));
    invertBtn.setAttribute("aria-pressed", String(dark));
  }
}

/**
 * The element that actually carries the surface (background/text/border), for
 * whichever mode the view is in. Reading view's own container is a transparent
 * wrapper, so measuring it picks up the app's chrome instead of the page.
 */
function surfaceElement(view) {
  if (!view) return null;
  const root = view.containerEl;
  if (!root) return null;
  return view.getMode() === "preview"
    ? root.querySelector(".markdown-preview-view")
    : root.querySelector(".markdown-source-view.mod-cm6");
}

/** The view whose surface the colours should contrast against. */
function readTheme(plugin) {
  const view = plugin.app.workspace.getActiveViewOfType(MarkdownView);
  let el = surfaceElement(view);
  if (!el || !el.isConnected) {
    el =
      document.querySelector(".markdown-preview-view") ||
      document.querySelector(".markdown-source-view.mod-cm6") ||
      document.body;
  }
  return pageColors(el);
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex || "").trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHex(c) {
  return (
    "#" +
    [c.r, c.g, c.b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
  );
}

export function mixRgb(a, b, t) {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t
  };
}

function lighten(c, amount) {
  return mixRgb(c, { r: 255, g: 255, b: 255 }, amount);
}

// WCAG relative luminance, as used by the extension.
function srgbToLinear(c) {
  c = c / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(c) {
  return 0.2126 * srgbToLinear(c.r) + 0.7152 * srgbToLinear(c.g) + 0.0722 * srgbToLinear(c.b);
}

/** The same one-line gradient the extension draws. */
export function lineGradient(colour, base, fade, dir) {
  return `linear-gradient(${dir}deg, ${colour} 0%, ${base} ${fade}%)`;
}

/**
 * Palette for text drawn into a PDF page canvas.
 *
 * The canvas is painted the way the document was authored, then the whole page
 * is inverted by CSS in dark mode (exactly like the extension). So a line's
 * base colour has to follow the *page* behind it, not the reader's theme: black
 * on white paper, white on a dark banner, and never the reader's surface.
 * Colours are lifted only when the page itself is dark, like `paletteFor`.
 */
export function pagePalette(settings, isDark) {
  let c1 = hexToRgb(settings.colors[0]) || { r: 0, g: 0, b: 255 };
  let c2 = hexToRgb(settings.colors[1]) || { r: 255, g: 0, b: 0 };
  let base = isDark ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
  if (isDark && settings.autoContrast) {
    c1 = lighten(c1, 0.45);
    c2 = lighten(c2, 0.45);
    base = lighten(base, 0.88);
  }
  return { c1, c2, base };
}

/** CSS colour for an RGB object. */
export function rgbCss(c) {
  return `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`;
}
