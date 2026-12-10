/**
 * WaspLine Reader - content script
 * =====================================================================
 * A self-contained, dependency-free content script that implements the
 * WaspLine / BeeLine-style color-gradient reading effect on web pages.
 *
 * It is a plain classic script (no modules, no jQuery, no imports). It
 * defines exactly one global:
 *
 *   window.WaspLine = {
 *     apply(settings)  -> boolean   // apply the effect (synchronous for
 *                                   //   normal pages; large pages may
 *                                   //   finish over the next frame(s))
 *     reset()          -> undefined // restore the original DOM
 *     toggle(settings) -> boolean   // flip applied <-> reset
 *     isApplied()      -> boolean
 *     getState()       -> object    // diagnostic snapshot
 *   };
 *
 * settings (all optional, defensively validated):
 *   {
 *     colors:          ["#0000FF", "#FF0000"], // two gradient endpoints
 *     textColor:       "#000000",              // base / fade-out color
 *     background:      "#FFFFFF",              // page background (contrast)
 *     gradientSize:    50,                     // 0..100, 50 == default
 *     mode:            "full",                 // "full" | "fast"
 *     autoContrast:    true,                   // fix low-contrast colors
 *     includeHeadings: false                   // also color h1..h6
 *   }
 *
 * Algorithm (full mode)
 * ---------------------
 * 1. Collect readable text blocks, dropping outer containers that contain
 *    inner candidates (so <article><p>..</p></article> colors the <p>,
 *    never the <article>). Skipped: code/pre/form/embedded/media/editables
 *    and this extension's own UI.
 * 2. For each block, wrap every visible character in
 *    <span class="dp-waspline-char" data-dpw-char="1">.
 * 3. Group the spans into visual lines using their measured vertical
 *    offset (the approach from the original WaspLine contentScript).
 * 4. Color each character by linear interpolation between the line's
 *    active gradient color and the base text color. Even lines are
 *    reversed (so both left- and right-facing gradients start with the
 *    saturated color); the two endpoint colors alternate every two lines.
 *    Colors are written as inline `color: rgb(...) !important` so they
 *    beat Decreased Productivity's stylesheet `!important` rules.
 *
 * Fast mode
 * ---------
 * Instead of per-character spans it adds `.dp-waspline-fast` to each
 * block and drives a CSS text-clip gradient through custom properties.
 * A debounced MutationObserver colors newly added blocks.
 *
 * Reset unwraps every span back into text nodes, normalizes the affected
 * parents, removes injected styles, classes, custom properties and all
 * data-dpw-* attributes.
 *
 * Limitations
 * -----------
 * - Text split across very many inline elements on the same visual line
 *   can occasionally be mis-grouped (same as the original WaspLine).
 * - Elements whose box is 0x0 but still contain visible text are skipped.
 * - CSS `transitions` on `color` would override inline !important; pages
 *   with such transitions may resist the effect.
 * - `article`/`section` containers with direct text plus nested readable
 *   children only color the inner children (nested roots are deduped).
 * - If apply() is called before <body> exists nothing is applied.
 */

(function (global) {
  'use strict';

  // ------------------------------------------------------------------
  // Constants
  // ------------------------------------------------------------------

  var DEFAULT_COLOR_1 = '#0000FF';
  var DEFAULT_COLOR_2 = '#FF0000';
  var DEFAULT_TEXT_COLOR = '#000000';
  var DEFAULT_BACKGROUND = '#FFFFFF';

  // Leaf-ish readable blocks. Containers (article/section/main, li with a
  // nested p, blockquote with a nested p, ...) are later dropped by the
  // nested-root dedupe in favour of their inner blocks.
  var READABLE_SELECTOR =
    'p, li, blockquote, dd, dt, figcaption, td, th, article, section, main';
  var HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

  // Anything below one of these must never be touched.
  var SKIP_SELECTOR = [
    'pre', 'code', 'kbd', 'samp',
    'textarea', 'input', 'select', 'option',
    'script', 'style', 'noscript',
    'svg', 'math', 'canvas', 'iframe', 'video', 'audio',
    '[contenteditable]', '[aria-hidden="true"]',
    // extension's own UI / generated markup
    '[class*="dp-waspline"]', '[id^="dp-"]'
  ].join(', ');

  var STYLE_ID = 'dp-waspline-style';
  var CHAR_CLASS = 'dp-waspline-char';
  var CHAR_ATTR = 'data-dpw-char';
  var ROOT_ATTR = 'data-dpw-root';
  var FAST_CLASS = 'dp-waspline-fast';

  // Safety / performance caps.
  var MAX_BLOCKS = 2500;          // readable blocks per apply
  var MAX_CHARS = 120000;         // generated char spans per apply
  var SYNC_CHAR_BUDGET = 50000;   // processed before apply() returns
  var SYNC_BLOCK_BUDGET = 1500;
  var BATCH_CHAR_BUDGET = 20000;  // processed per animation frame after that
  var BATCH_BLOCK_BUDGET = 400;
  var OBSERVE_DEBOUNCE = 250;     // ms, fast-mode MutationObserver

  // NodeFilter numeric codes (avoid referencing the global if missing).
  var SHOW_TEXT = 4;
  var FILTER_ACCEPT = 1;
  var FILTER_REJECT = 2;

  // The fast-mode gradient stylesheet. Uses text-clip so the block text
  // itself is painted with the gradient.
  var FAST_CSS = [
    '.dp-waspline-fast {',
    '  background-image: linear-gradient(var(--dpw-dir, 90deg), var(--dpw-c1), var(--dpw-base), var(--dpw-c2)) !important;',
    '  background-size: 100% 100% !important;',
    '  -webkit-background-clip: text !important;',
    '  background-clip: text !important;',
    '  color: transparent !important;',
    '  -webkit-text-fill-color: transparent !important;',
    '}',
    '.dp-waspline-fast ::selection { color: #000 !important; background: #ffe066 !important; -webkit-text-fill-color: #000 !important; }'
  ].join('\n');

  var raf = (global.requestAnimationFrame && global.requestAnimationFrame.bind(global)) ||
    function (cb) { return global.setTimeout(cb, 16); };

  // ------------------------------------------------------------------
  // Module state
  // ------------------------------------------------------------------

  var state = {
    applied: false,
    mode: null,
    settings: null,
    charCount: 0,
    blockCount: 0
  };

  // Every processed root: { root, spans (full), block (fast), mode }
  var trackedRoots = [];

  // Incremented on every apply()/reset(); pending rAF / observer work whose
  // captured generation no longer matches is discarded.
  var generation = 0;

  var mutationObserver = null;
  var debounceTimer = null;
  var fastBlockIndex = 0;

  // ------------------------------------------------------------------
  // Small utilities
  // ------------------------------------------------------------------

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function matchesSelector(el, sel) {
    var fn = el.matches || el.msMatchesSelector || el.webkitMatchesSelector;
    return fn ? fn.call(el, sel) : false;
  }

  /** True when `el` or any ancestor is in the skip list. */
  function inSkipped(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest) {
      try { return !!el.closest(SKIP_SELECTOR); } catch (e) { /* fall through */ }
    }
    var node = el;
    while (node && node.nodeType === 1) {
      if (matchesSelector(node, SKIP_SELECTOR)) return true;
      node = node.parentElement;
    }
    return false;
  }

  function isHidden(el) {
    var cs = null;
    try { cs = global.getComputedStyle(el); } catch (e) { cs = null; }
    if (cs) {
      if (cs.display === 'none') return true;
      if (cs.visibility === 'hidden' || cs.visibility === 'collapse') return true;
    }
    var rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    if (rect && rect.width === 0 && rect.height === 0) return true;
    return false;
  }

  function countVisibleChars(str) {
    if (!str) return 0;
    var m = str.match(/\S/g);
    return m ? m.length : 0;
  }

  // ------------------------------------------------------------------
  // Color helpers
  // ------------------------------------------------------------------

  function normalizeHex(value, fallback) {
    if (typeof value !== 'string') return fallback;
    var v = value.trim();
    if (v.charAt(0) === '#') v = v.slice(1);
    if (/^[0-9a-fA-F]{3}$/.test(v)) {
      v = v.charAt(0) + v.charAt(0) + v.charAt(1) + v.charAt(1) + v.charAt(2) + v.charAt(2);
    } else if (!/^[0-9a-fA-F]{6}$/.test(v)) {
      return fallback;
    }
    return '#' + v.toUpperCase();
  }

  function hexToRgb(hex) {
    var v = hex.charAt(0) === '#' ? hex.slice(1) : hex;
    return [
      parseInt(v.substr(0, 2), 16),
      parseInt(v.substr(2, 2), 16),
      parseInt(v.substr(4, 2), 16)
    ];
  }

  function rgbToHex(rgb) {
    function h(n) {
      var s = clamp(Math.round(n), 0, 255).toString(16);
      return s.length === 1 ? '0' + s : s;
    }
    return '#' + h(rgb[0]) + h(rgb[1]) + h(rgb[2]);
  }

  // WCAG relative luminance.
  function srgbToLinear(c) {
    c = c / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function luminance(rgb) {
    return 0.2126 * srgbToLinear(rgb[0]) +
      0.7152 * srgbToLinear(rgb[1]) +
      0.0722 * srgbToLinear(rgb[2]);
  }

  function contrastRatio(l1, l2) {
    var hi = Math.max(l1, l2);
    var lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  function mixRgb(rgb, target, t) {
    return [
      Math.round(lerp(rgb[0], target[0], t)),
      Math.round(lerp(rgb[1], target[1], t)),
      Math.round(lerp(rgb[2], target[2], t))
    ];
  }

  /**
   * If `rgb` has less than `target` contrast against a background with
   * luminance `bgLum`, mix it toward `toward` (white for dark backgrounds,
   * black for light ones) until it roughly reaches the target. Never
   * reaches pure white/black (mix capped at 0.94) so hues stay intact.
   */
  function adjustForContrast(rgb, bgLum, target, toward) {
    if (contrastRatio(luminance(rgb), bgLum) >= target) return rgb;
    var lo = 0, hi = 0.94, best = rgb;
    for (var i = 0; i < 12; i++) {
      var mid = (lo + hi) / 2;
      var cand = mixRgb(rgb, toward, mid);
      if (contrastRatio(luminance(cand), bgLum) >= target) {
        best = cand;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------
  // Settings
  // ------------------------------------------------------------------

  function normalizeGradientSize(value) {
    var n = (typeof value === 'number') ? value : parseFloat(value);
    if (!isFinite(n)) return 50;
    return clamp(n, 0, 100);
  }

  function normalizeSettings(input) {
    var s = (input && typeof input === 'object') ? input : {};
    var out = {};

    var rawColors = s.colors;
    if (typeof rawColors === 'string') rawColors = [rawColors];
    if (!rawColors || typeof rawColors.length !== 'number') rawColors = [];

    out.colors = [
      normalizeHex(rawColors[0], DEFAULT_COLOR_1),
      normalizeHex(rawColors[1], DEFAULT_COLOR_2)
    ];
    out.textColor = normalizeHex(s.textColor, DEFAULT_TEXT_COLOR);
    out.background = normalizeHex(s.background, DEFAULT_BACKGROUND);
    out.gradientSize = normalizeGradientSize(s.gradientSize);
    out.mode = (s.mode === 'fast') ? 'fast' : 'full';
    out.autoContrast = !(s.autoContrast === false || s.autoContrast === 0 || s.autoContrast === 'false');
    out.includeHeadings = (s.includeHeadings === true || s.includeHeadings === 1 || s.includeHeadings === 'true');
    // Optional scope. Embedders (e.g. the Obsidian plugin) pass the container
    // that holds the document so the effect never touches surrounding app UI.
    // Browsers omit it and keep the default document-wide behaviour.
    out.root = (s.root && typeof s.root.querySelectorAll === 'function') ? s.root : null;
    return out;
  }

  /**
   * Resolve final RGB colors (applying auto-contrast) and attach derived
   * fields used during rendering.
   */
  function prepareColors(s) {
    var bg = hexToRgb(s.background);
    var bgLum = luminance(bg);
    var isDark = bgLum < 0.18;

    var c1 = hexToRgb(s.colors[0]);
    var c2 = hexToRgb(s.colors[1]);
    var base = hexToRgb(s.textColor);

    if (s.autoContrast) {
      if (isDark) {
        // Lighten dark gradient colors on dark backgrounds.
        c1 = adjustForContrast(c1, bgLum, 3.0, [255, 255, 255]);
        c2 = adjustForContrast(c2, bgLum, 3.0, [255, 255, 255]);
      } else {
        // Darken vanishingly pale colors on light backgrounds.
        c1 = adjustForContrast(c1, bgLum, 1.9, [0, 0, 0]);
        c2 = adjustForContrast(c2, bgLum, 1.9, [0, 0, 0]);
      }
    }

    // Keep the base text color readable regardless of autoContrast.
    base = adjustForContrast(base, bgLum, 3.0, isDark ? [255, 255, 255] : [0, 0, 0]);

    s._rgbColors = [c1, c2];
    s._baseRgb = base;
    s._bgRgb = bg;
    s._c1Hex = rgbToHex(c1);
    s._c2Hex = rgbToHex(c2);
    s._baseHex = rgbToHex(base);
    s._isDark = isDark;
  }

  // ------------------------------------------------------------------
  // Root collection
  // ------------------------------------------------------------------

  /** Steps up the tree marking every ancestor of a candidate. */
  function markAncestors(el, set, arr) {
    var p = el.parentElement;
    while (p) {
      if (set) set.add(p); else if (arr.indexOf(p) === -1) arr.push(p);
      p = p.parentElement;
    }
  }

  /**
   * Return the flat list of readable blocks to process, with nested roots
   * deduplicated (the inner block wins) and hidden/empty blocks removed.
   */
  function collectReadableBlocks(s) {
    var body = s.root || document.body || document.documentElement;
    if (!body) return [];

    var selector = s.includeHeadings
      ? READABLE_SELECTOR + ', ' + HEADING_SELECTOR
      : READABLE_SELECTOR;

    var raw;
    try { raw = body.querySelectorAll(selector); } catch (e) { return []; }

    // Basic eligibility: not in a skip subtree and currently rendered.
    var eligible = [];
    for (var i = 0; i < raw.length; i++) {
      var el = raw[i];
      if (inSkipped(el)) continue;
      if (isHidden(el)) continue;
      eligible.push(el);
    }
    if (!eligible.length) return [];

    // Deduplicate nested roots: if a candidate contains another candidate
    // anywhere below it, drop the outer one and keep the inner one.
    var canSet = (typeof Set === 'function');
    var candidateSet = canSet ? new Set(eligible) : null;
    var descendantSet = canSet ? new Set() : null;
    var descendantArr = canSet ? null : [];
    for (var j = 0; j < eligible.length; j++) {
      markAncestors(eligible[j], descendantSet, descendantArr);
    }

    var roots = [];
    for (var k = 0; k < eligible.length; k++) {
      var candidate = eligible[k];
      var hasDescendant = canSet
        ? descendantSet.has(candidate)
        : (descendantArr.indexOf(candidate) !== -1);
      if (!hasDescendant) roots.push(candidate);
    }

    if (roots.length > MAX_BLOCKS) roots = roots.slice(0, MAX_BLOCKS);
    return roots;
  }

  // ------------------------------------------------------------------
  // Full mode
  // ------------------------------------------------------------------

  /** Text nodes inside `root` that are eligible to be wrapped. */
  function collectEligibleTextNodes(root) {
    var nodes = [];
    if (!document.createTreeWalker) return nodes;
    var walker = document.createTreeWalker(
      root,
      SHOW_TEXT,
      {
        acceptNode: function (node) {
          var value = node.nodeValue;
          if (!value || !/\S/.test(value)) return FILTER_REJECT; // whitespace only
          var parent = node.parentElement;
          if (!parent || inSkipped(parent)) return FILTER_REJECT;
          return FILTER_ACCEPT;
        }
      },
      false
    );
    var n;
    while ((n = walker.nextNode())) nodes.push(n);
    return nodes;
  }

  /** Group char spans into visual lines by measured vertical offset. */
  function detectLines(spans) {
    var lines = [];
    var current = [];
    var lastKey = null;
    for (var i = 0; i < spans.length; i++) {
      var span = spans[i];
      var rect = span.getBoundingClientRect();
      var key = Math.round(span.offsetTop + rect.height);
      if (lastKey === null || Math.abs(key - lastKey) <= 1) {
        current.push(span);
      } else {
        if (current.length) lines.push(current);
        current = [span];
      }
      // Always advance the comparison key, otherwise slight per-character
      // rounding differences within one visual line can split the line.
      lastKey = key;
    }
    if (current.length) lines.push(current);
    return lines;
  }

  /** Wrap every eligible character of `root` and color the resulting lines. */
  function processRootFull(root, s, ps) {
    var nodes = collectEligibleTextNodes(root);
    if (!nodes.length) return null;

    var total = 0;
    for (var i = 0; i < nodes.length; i++) total += countVisibleChars(nodes[i].nodeValue);
    if (total < 2) return null; // skip < 2 visible characters

    var spans = [];
    for (var j = 0; j < nodes.length; j++) {
      var textNode = nodes[j];
      var parent = textNode.parentNode;
      if (!parent) continue;
      var value = textNode.nodeValue;
      if (!value) continue;

      var frag = document.createDocumentFragment();
      for (var c = 0; c < value.length; c++) {
        var span = document.createElement('span');
        span.className = CHAR_CLASS;
        span.setAttribute(CHAR_ATTR, '1');
        // Decorative shadows would survive under the gradient and look like a
        // muddy second copy of every glyph.
        span.style.setProperty('text-shadow', 'none', 'important');
        span.appendChild(document.createTextNode(value.charAt(c)));
        frag.appendChild(span);
        spans.push(span);
      }
      parent.replaceChild(frag, textNode);
    }
    if (!spans.length) return null;

    var lines = detectLines(spans);
    for (var li = 0; li < lines.length; li++) colorLine(lines[li], s, ps);
    return spans;
  }

  /**
   * Color one visual line. Even lines are reversed; the active gradient
   * color alternates every two lines (like the original WaspLine).
   */
  function colorLine(line, s, ps) {
    var lineIndex = ps.line++;
    var colors = s._rgbColors;
    var active = colors[Math.floor(lineIndex / 2) % colors.length];
    var base = s._baseRgb;

    var sequence = (lineIndex % 2 === 0) ? line.slice().reverse() : line;

    // Original WaspLine curve: denominator = length * gradientSize / 50.
    var span = sequence.length * (s.gradientSize / 50);
    if (!isFinite(span) || span <= 0) span = 1;

    for (var loc = 0; loc < sequence.length; loc++) {
      var t = clamp(1 - (loc / span), 0, 1);
      var r = Math.round(lerp(base[0], active[0], t));
      var g = Math.round(lerp(base[1], active[1], t));
      var b = Math.round(lerp(base[2], active[2], t));
      // Inline !important beats Decreased Productivity's stylesheet !important.
      sequence[loc].style.setProperty('color', 'rgb(' + r + ',' + g + ',' + b + ')', 'important');
    }
  }

  /** Process a full-mode batch, then chain the next batch on rAF. */
  function processFullBatch(ps, isSync) {
    if (ps.gen !== generation) return;

    var s = ps.settings;
    var charLimit = isSync ? SYNC_CHAR_BUDGET : BATCH_CHAR_BUDGET;
    var blockLimit = isSync ? SYNC_BLOCK_BUDGET : BATCH_BLOCK_BUDGET;
    var startChars = ps.chars;
    var startBlocks = ps.index;
    var processedSomething = false;

    while (ps.index < ps.roots.length) {
      if (ps.chars >= MAX_CHARS) break;
      if ((ps.chars - startChars) >= charLimit) break;
      if ((ps.index - startBlocks) >= blockLimit) break;

      var root = ps.roots[ps.index++];
      var spans = null;
      try {
        spans = processRootFull(root, s, ps);
      } catch (e) {
        console.warn('[WaspLine] failed to process a block:', e);
      }

      if (spans && spans.length) {
        try { root.setAttribute(ROOT_ATTR, '1'); } catch (e) { /* ignore */ }
        trackedRoots.push({ root: root, spans: spans, mode: 'full' });
        ps.chars += spans.length;
        processedSomething = true;
      }
    }

    state.charCount = ps.chars;
    state.blockCount = trackedRoots.length;

    if (ps.index < ps.roots.length && ps.gen === generation) {
      raf(function () { processFullBatch(ps, false); });
    }
    return processedSomething;
  }

  function runFullPass(s, roots, gen) {
    var ps = { gen: gen, settings: s, roots: roots, index: 0, line: 0, chars: 0 };
    processFullBatch(ps, true);
    state.charCount = ps.chars;
    state.blockCount = trackedRoots.length;
    state.applied = trackedRoots.length > 0;
  }

  // ------------------------------------------------------------------
  // Fast mode
  // ------------------------------------------------------------------

  function ensureFastStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute('type', 'text/css');
    style.appendChild(document.createTextNode(FAST_CSS));
    (document.head || document.documentElement).appendChild(style);
  }

  function removeInjectedStyle() {
    var el = document.getElementById(STYLE_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function applyFastBlock(block, s, index) {
    var dir = (index % 2 === 0) ? '90deg' : '270deg';
    block.classList.add(FAST_CLASS);
    block.style.setProperty('--dpw-c1', s._c1Hex);
    block.style.setProperty('--dpw-c2', s._c2Hex);
    block.style.setProperty('--dpw-base', s._baseHex);
    block.style.setProperty('--dpw-dir', dir);

    // Decreased Productivity injects `background-image: none !important` and
    // `color: ... !important` on nearly every element. Inline !important is
    // required to win regardless of style-sheet insertion order.
    block.style.setProperty(
      'background-image',
      'linear-gradient(' + dir + ', ' + s._c1Hex + ', ' + s._baseHex + ', ' + s._c2Hex + ')',
      'important'
    );
    block.style.setProperty('background-size', '100% 100%', 'important');
    block.style.setProperty('-webkit-background-clip', 'text', 'important');
    block.style.setProperty('background-clip', 'text', 'important');
    block.style.setProperty('color', 'transparent', 'important');
    block.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
    block.style.setProperty('text-shadow', 'none', 'important');

    trackedRoots.push({ root: block, block: block, mode: 'fast' });
    fastBlockIndex = index + 1;
  }

  function applyFastAll(s, roots) {
    ensureFastStyle();
    var limit = Math.min(roots.length, MAX_BLOCKS);
    for (var i = 0; i < limit; i++) {
      try {
        applyFastBlock(roots[i], s, i);
      } catch (e) {
        console.warn('[WaspLine] failed to apply fast block:', e);
      }
    }
    state.charCount = 0;
    state.blockCount = trackedRoots.length;
    state.applied = trackedRoots.length > 0;
    if (state.applied) setupFastObserver();
  }

  function setupFastObserver() {
    if (typeof MutationObserver === 'undefined') return;
    if (mutationObserver) mutationObserver.disconnect();
    mutationObserver = new MutationObserver(function () {
      if (!state.applied || state.mode !== 'fast') return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = global.setTimeout(function () {
        debounceTimer = null;
        applyFastToNewBlocks();
      }, OBSERVE_DEBOUNCE);
    });
    try {
      mutationObserver.observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) {
      console.warn('[WaspLine] could not install MutationObserver:', e);
    }
  }

  function applyFastToNewBlocks() {
    try {
      if (!state.applied || state.mode !== 'fast' || !state.settings) return;
      var blocks = collectReadableBlocks(state.settings);
      for (var i = 0; i < blocks.length; i++) {
        if (trackedRoots.length >= MAX_BLOCKS) break;
        var block = blocks[i];
        if (block.classList && block.classList.contains(FAST_CLASS)) continue;
        applyFastBlock(block, state.settings, fastBlockIndex);
      }
      state.blockCount = trackedRoots.length;
    } catch (e) {
      console.warn('[WaspLine] fast mutation pass failed:', e);
    }
  }

  // ------------------------------------------------------------------
  // Reset
  // ------------------------------------------------------------------

  /** Replace char spans with plain text nodes and re-merge the text. */
  function unwrapSpans(spans) {
    var parents = [];
    for (var i = 0; i < spans.length; i++) {
      var span = spans[i];
      var parent = span.parentNode;
      if (!parent) continue;
      var text = document.createTextNode(span.textContent != null ? span.textContent : '');
      parent.replaceChild(text, span);
      if (parents.indexOf(parent) === -1) parents.push(parent);
    }
    for (var j = 0; j < parents.length; j++) {
      try { parents[j].normalize(); } catch (e) { /* ignore */ }
    }
  }

  function reset() {
    try {
      generation++; // invalidate any pending batch / observer work

      if (mutationObserver) {
        mutationObserver.disconnect();
        mutationObserver = null;
      }
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }

      for (var i = 0; i < trackedRoots.length; i++) {
        var rec = trackedRoots[i];

        if (rec.spans && rec.spans.length) {
          unwrapSpans(rec.spans);
        }

        if (rec.block) {
          try {
            rec.block.classList.remove(FAST_CLASS);
            rec.block.style.removeProperty('--dpw-c1');
            rec.block.style.removeProperty('--dpw-c2');
            rec.block.style.removeProperty('--dpw-base');
            rec.block.style.removeProperty('--dpw-dir');
            rec.block.style.removeProperty('background-image');
            rec.block.style.removeProperty('background-size');
            rec.block.style.removeProperty('-webkit-background-clip');
            rec.block.style.removeProperty('background-clip');
            rec.block.style.removeProperty('color');
            rec.block.style.removeProperty('-webkit-text-fill-color');
            rec.block.style.removeProperty('text-shadow');
          } catch (e) { /* ignore */ }
        }

        if (rec.root && rec.root.removeAttribute) {
          try { rec.root.removeAttribute(ROOT_ATTR); } catch (e) { /* ignore */ }
        }
      }

      trackedRoots = [];
      removeInjectedStyle();

      state.applied = false;
      state.mode = null;
      state.settings = null;
      state.charCount = 0;
      state.blockCount = 0;
      fastBlockIndex = 0;
    } catch (e) {
      console.warn('[WaspLine] reset failed:', e);
    }
  }

  // ------------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------------

  function apply(settings) {
    try {
      var s = normalizeSettings(settings);

      // Idempotent: undo any previous application first.
      if (state.applied || trackedRoots.length) reset();

      generation++;
      var gen = generation;

      prepareColors(s);

      var roots = collectReadableBlocks(s);
      state.settings = s;
      state.mode = s.mode;

      if (!roots.length) {
        state.applied = false;
        return false;
      }

      if (s.mode === 'fast') {
        applyFastAll(s, roots);
      } else {
        runFullPass(s, roots, gen);
      }
      return state.applied;
    } catch (e) {
      console.warn('[WaspLine] apply failed:', e);
      return false;
    }
  }

  function resetPublic() {
    reset();
  }

  function toggle(settings) {
    if (state.applied) {
      reset();
      return false;
    }
    apply(settings);
    return state.applied;
  }

  function isApplied() {
    return !!state.applied;
  }

  function getState() {
    var s = state.settings;
    return {
      applied: !!state.applied,
      mode: state.mode,
      rootCount: trackedRoots.length,
      charCount: state.charCount,
      blockCount: state.blockCount,
      settings: s ? {
        colors: s.colors.slice(),
        textColor: s.textColor,
        background: s.background,
        gradientSize: s.gradientSize,
        mode: s.mode,
        autoContrast: s.autoContrast,
        includeHeadings: s.includeHeadings
      } : null
    };
  }

  global.WaspLine = {
    apply: apply,
    reset: resetPublic,
    toggle: toggle,
    isApplied: isApplied,
    getState: getState
  };

})(window);
