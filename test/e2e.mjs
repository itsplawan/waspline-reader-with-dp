// End-to-end smoke test for the unpacked extension.
//
// Prerequisites:
//   1. node test/serve.mjs
//   2. Launch Edge/Chrome with the extension loaded and remote debugging on.
//   3. PORT=<debug port> SITE=http://127.0.0.1:8765 node test/e2e.mjs
//
// The extension ID is detected from the running service worker.

import {
  CDP,
  check,
  defaultContext,
  detectExtensionId,
  findWaspContext,
  listTargets,
  openTarget,
  sleep,
  waitFor,
} from "./lib/cdp.mjs";

const PORT = Number(process.env.PORT || 9450);
const SITE = process.env.SITE || "http://127.0.0.1:8765";

function absoluteUrl(path) {
  return new URL(path, SITE).href;
}

async function main() {
  const extensionId = await waitFor(() => detectExtensionId(PORT), 10000);
  if (!extensionId) {
    throw new Error(
      "Could not detect the extension ID. Is the extension loaded and the browser started with --remote-debugging-port?"
    );
  }
  console.log(`Extension: ${extensionId}`);

  const targets = await listTargets(PORT);
  const page = targets.find((t) => t.type === "page");
  if (!page) throw new Error("No page target available");

  const tab = new CDP(page.webSocketDebuggerUrl);
  await tab.connect();
  await tab.enablePages();

  const optionsTab = await openTarget(
    PORT,
    `chrome-extension://${extensionId}/options.html`
  );
  const options = new CDP(optionsTab.webSocketDebuggerUrl);
  await options.connect();
  await options.enablePages();

  const optionsReady = await waitFor(async () => {
    const ctx = defaultContext(options);
    return ctx && (await options.evaluate(ctx.id, "!!document.getElementById('main')"));
  });
  if (!optionsReady) throw new Error("Options page did not load");

  const optionsCtx = defaultContext(options).id;

  // Reset settings to a known baseline and force a light theme.
  const baseline = {
    s_bg: "FFFFFF",
    s_text: "000000",
    s_link: "000099",
    s_table: "cccccc",
    font: "Arial",
    fontsize: "12",
    wpEnable: "true",
    wpMode: "full",
    wpColor1: "#0000FF",
    wpColor2: "#FF0000",
    wpUseDpText: "true",
    wpAutoContrast: "true",
    wpIncludeHeadings: "false",
    wpGradientSize: 50,
    pdfAutoOpen: "true",
    pdfDark: "false",
    pdfSkipAttachments: "true",
    pdfExceptions: "",
    pdfDefaultView: "layout",
    pdfOverlayButton: "true",
  };
  await options.evaluate(
    optionsCtx,
    `new Promise(async (resolve) => {
      await new Promise((r) => chrome.storage.local.set(${JSON.stringify(
        baseline
      )}, r));
      chrome.runtime.sendMessage({ reqtype: "settings-changed" }, () =>
        setTimeout(resolve, 800)
      );
    })`,
    true
  );

  // ---------------------------------------------------------------------
  // 1. Content script and reversible WaspLine engine
  // ---------------------------------------------------------------------
  await tab.send("Page.navigate", { url: absoluteUrl("/article.html") });
  await tab.send("Page.bringToFront");
  await sleep(1600);

  const waspCtx = await waitFor(() => findWaspContext(tab), 8000);
  if (!waspCtx) throw new Error("WaspLine content script was not injected");

  const engine = await tab.evaluate(
    waspCtx.id,
    `(() => {
      const settings = {
        colors: ["#0000FF", "#FF0000"],
        textColor: "#000000",
        background: "#FFFFFF",
        gradientSize: 50,
        mode: "full",
        autoContrast: true,
        includeHeadings: false
      };
      const before = document.querySelectorAll("[data-dpw-char]").length;
      const applied = window.WaspLine.apply(settings);
      const spans = document.querySelectorAll("[data-dpw-char]").length;
      const first = document.querySelector("[data-dpw-char]");
      const color = first ? getComputedStyle(first).color : null;
      const text = document.body.innerText;
      window.WaspLine.reset();
      return {
        before,
        applied,
        spans,
        color,
        textLength: text.length,
        restoredLength: document.body.innerText.length,
        after: document.querySelectorAll("[data-dpw-char]").length,
        api: Object.keys(window.WaspLine)
      };
    })()`
  );

  check("WaspLine exposes the public API", engine.api.length >= 5, engine.api);
  check("WaspLine creates character spans", engine.spans > 1000, engine.spans);
  check("WaspLine sets inline colours", /^rgb\(/.test(engine.color || ""), engine.color);
  check("WaspLine reset removes every span", engine.after === 0, engine.after);
  check(
    "WaspLine preserves text content",
    engine.textLength === engine.restoredLength,
    { before: engine.textLength, after: engine.restoredLength }
  );

  // ---------------------------------------------------------------------
  // 2. Cloak + WaspLine integration
  // ---------------------------------------------------------------------
  const probe = `new Promise(async (resolve) => {
    const state = await new Promise((r) =>
      chrome.runtime.sendMessage({ reqtype: "get-tab-state" }, r)
    );
    const styles = document.querySelectorAll(
      "style[__decreased__^='productivity']"
    ).length;
    resolve({
      styles,
      enable: state.enable,
      spans: document.querySelectorAll("[data-dpw-char]").length
    });
  })`;

  let state = await tab.evaluate(waspCtx.id, probe, true);
  if (state.enable) {
    await tab.evaluate(
      waspCtx.id,
      `new Promise((r) => chrome.runtime.sendMessage({ reqtype: "toggle" }, () => setTimeout(r, 900)))`,
      true
    );
  }

  const toggle = `new Promise((r) =>
    chrome.runtime.sendMessage({ reqtype: "toggle" }, () => setTimeout(r, 1400))
  )`;
  const wasplineToggle = `new Promise((r) =>
    chrome.runtime.sendMessage({ reqtype: "waspline-toggle" }, () => setTimeout(r, 1400))
  )`;

  await tab.evaluate(waspCtx.id, toggle, true);
  state = await tab.evaluate(waspCtx.id, probe, true);
  check("Cloak hotkey applies cloak CSS", state.styles === 1, state);
  check("Cloak no longer applies WaspLine", state.spans === 0, state);

  await tab.evaluate(waspCtx.id, wasplineToggle, true);
  state = await tab.evaluate(waspCtx.id, probe, true);
  check("WaspLine hotkey applies WaspLine", state.spans > 1000, state);

  await tab.evaluate(waspCtx.id, wasplineToggle, true);
  state = await tab.evaluate(waspCtx.id, probe, true);
  check("WaspLine hotkey removes WaspLine", state.spans === 0, state);

  await tab.evaluate(waspCtx.id, toggle, true);
  state = await tab.evaluate(waspCtx.id, probe, true);
  check("Cloak hotkey removes cloak CSS", state.styles === 0, state);

  // ---------------------------------------------------------------------
  // 2b. Paranoid keeps text readable, hides media and page chrome
  // ---------------------------------------------------------------------
  await options.evaluate(
    optionsCtx,
    `new Promise((r) => chrome.storage.local.set({
      sfwmode: "Paranoid",
      savedsfwmode: "",
      hidePageTitles: "true",
      pageTitleText: "Google Chrome",
      disableFavicons: "true",
      maxwidth: "0",
      maxheight: "0",
      wpEnable: "false"
    }, r))`,
    true
  );
  await options.evaluate(
    optionsCtx,
    `new Promise((r) => chrome.runtime.sendMessage({ reqtype: "settings-changed" }, () => setTimeout(r, 800)))`,
    true
  );

  await tab.send("Page.navigate", { url: absoluteUrl("/login.html") });
  await tab.send("Page.bringToFront");
  await sleep(1500);
  const loginCtx = await waitFor(() => findWaspContext(tab), 8000);
  if (!loginCtx) throw new Error("Content script missing on the login fixture");

  const paranoidProbe = `(() => {
    const h1 = document.querySelector("h1");
    const img = document.querySelector("img");
    return {
      title: document.title,
      cloakStyle: document.querySelectorAll("style[__decreased__^='productivity']").length,
      blankIcon: !!document.querySelector("link[id^='decreasedproductivity']"),
      h1Fill: getComputedStyle(h1).webkitTextFillColor,
      h1Text: h1.textContent.trim(),
      imgDisplay: img ? getComputedStyle(img).display : null,
      bodyBg: getComputedStyle(document.body).backgroundColor
    };
  })()`;

  // Cloak an already-open tab: the page-chrome settings must still apply.
  const loginState = await tab.evaluate(loginCtx.id, paranoidProbe);
  if (loginState.cloakStyle) {
    await tab.evaluate(
      loginCtx.id,
      `new Promise((r) => chrome.runtime.sendMessage({ reqtype: "toggle" }, () => setTimeout(r, 1000)))`,
      true
    );
  }
  await tab.evaluate(
    loginCtx.id,
    `new Promise((r) => chrome.runtime.sendMessage({ reqtype: "toggle" }, () => setTimeout(r, 1200)))`,
    true
  );

  const cloaked = await tab.evaluate(loginCtx.id, paranoidProbe);
  check(
    "Cloaking an open tab applies the fake title",
    cloaked.cloakStyle === 1 && cloaked.title === "Google Chrome",
    cloaked
  );
  check("Cloaking an open tab blanks the favicon", cloaked.blankIcon === true, cloaked);
  check(
    "Paranoid keeps page text readable",
    cloaked.h1Fill !== "rgba(0, 0, 0, 0)" && cloaked.h1Text.length > 0,
    cloaked
  );
  check(
    "Paranoid hides images",
    cloaked.imgDisplay === "none",
    cloaked
  );

  await tab.evaluate(
    loginCtx.id,
    `new Promise((r) => chrome.runtime.sendMessage({ reqtype: "toggle" }, () => setTimeout(r, 1000)))`,
    true
  );
  const uncloaked = await tab.evaluate(loginCtx.id, paranoidProbe);
  check(
    "Uncloaking restores the real title",
    uncloaked.cloakStyle === 0 && uncloaked.title !== "Google Chrome",
    uncloaked
  );

  // Dynamic pages rewrite the title/favicon after load (Gmail does this); the
  // cloak must keep re-applying the fake title and blank favicon.
  await tab.send("Page.navigate", { url: absoluteUrl("/dynamic.html") });
  await tab.send("Page.bringToFront");
  await sleep(1200);
  const dynCtx = await waitFor(() => findWaspContext(tab), 8000);
  if (!dynCtx) throw new Error("Content script missing on the dynamic fixture");

  const dynProbe = `(() => ({
    title: document.title,
    cloakStyle: document.querySelectorAll("style[__decreased__^='productivity']").length,
    blankIcon: !!document.querySelector("link[id^='decreasedproductivity']"),
    relIcons: document.querySelectorAll("link[rel*='icon']").length
  }))()`;

  const dynBefore = await tab.evaluate(dynCtx.id, dynProbe);
  if (dynBefore.cloakStyle) {
    await tab.evaluate(
      dynCtx.id,
      `new Promise((r) => chrome.runtime.sendMessage({ reqtype: "toggle" }, () => setTimeout(r, 1000)))`,
      true
    );
  }
  await tab.evaluate(
    dynCtx.id,
    `new Promise((r) => chrome.runtime.sendMessage({ reqtype: "toggle" }, () => setTimeout(r, 1000)))`,
    true
  );
  // Let the page's own timer rewrite the title/favicon several times.
  await sleep(1600);

  const dyn = await tab.evaluate(dynCtx.id, dynProbe);
  check(
    "Dynamic page keeps the fake title",
    dyn.cloakStyle === 1 && dyn.title === "Google Chrome",
    dyn
  );
  check(
    "Dynamic page keeps the favicon blank",
    dyn.blankIcon === true && dyn.relIcons === 1,
    dyn
  );

  await tab.evaluate(
    dynCtx.id,
    `new Promise((r) => chrome.runtime.sendMessage({ reqtype: "toggle" }, () => setTimeout(r, 1000)))`,
    true
  );

  // Restore the baseline for the remaining sections.
  await options.evaluate(
    optionsCtx,
    `new Promise((r) => chrome.storage.local.set({
      sfwmode: "SFW",
      savedsfwmode: "",
      hidePageTitles: "false",
      pageTitleText: "Google Chrome",
      disableFavicons: "false",
      wpEnable: "true"
    }, r))`,
    true
  );
  await options.evaluate(
    optionsCtx,
    `new Promise((r) => chrome.runtime.sendMessage({ reqtype: "settings-changed" }, () => setTimeout(r, 800)))`,
    true
  );

  // ---------------------------------------------------------------------
  // 3. Options page
  // ---------------------------------------------------------------------
  const optionFields = await options.evaluate(
    optionsCtx,
    `(() => ({
      title: document.title,
      tabs: [...document.querySelectorAll("#tabs ul li a")].map((a) => a.textContent),
      wpEnable: document.getElementById("wpEnable")?.checked,
      wpHotkey: document.getElementById("wpHotkey")?.value,
      wpGradientSize: document.getElementById("wpGradientSize")?.value,
      pdfAutoOpen: document.getElementById("pdfAutoOpen")?.checked,
      preview: !!document.getElementById("wp-preview")
    }))()`
  );
  check("Options page has a WaspLine tab", optionFields.tabs.includes("WaspLine"), optionFields.tabs);
  check("Options page exposes WaspLine controls", optionFields.preview === true);
  check("Default WaspLine hotkey is Ctrl+Shift+L", optionFields.wpHotkey === "CTRL SHIFT L", optionFields.wpHotkey);
  check("Options page has a Shortcuts tab", optionFields.tabs.includes("Shortcuts"), optionFields.tabs);

  const expectedCommands = [
    "toggle-cloak",
    "toggle-waspline",
    "toggle-paranoid",
    "open-options",
    "open-pdf-reader",
    "pdf-layout-text",
    "pdf-toggle-invert",
  ];
  const commands = await options.evaluate(
    optionsCtx,
    `new Promise((resolve) => chrome.commands.getAll((list) => resolve(list.map((c) => c.name))))`,
    true
  );
  check(
    "Browser commands are registered",
    expectedCommands.every((name) => commands.includes(name)),
    commands
  );

  const shortcutRows = await options.evaluate(
    optionsCtx,
    `document.querySelectorAll("#shortcut-list .shortcut-row").length`
  );
  check(
    "Shortcut list shows every binding",
    shortcutRows >= expectedCommands.length,
    shortcutRows
  );

  const saved = await options.evaluate(
    optionsCtx,
    `new Promise((resolve) => {
      document.getElementById("wpColor1").value = "#2266ff";
      document.querySelector(".i18_save").click();
      setTimeout(async () => {
        const stored = await new Promise((r) => chrome.storage.local.get(null, r));
        resolve({ stored: stored.wpColor1, message: document.getElementById("message").textContent });
      }, 1200);
    })`,
    true
  );
  check("Options page saves WaspLine colours", saved.stored === "#2266ff", saved);

  // Restore the default colour.
  await options.evaluate(
    optionsCtx,
    `new Promise((r) => chrome.storage.local.set({ wpColor1: "#0000FF" }, r))`,
    true
  );

  // ---------------------------------------------------------------------
  // 4. PDF reader
  // ---------------------------------------------------------------------
  await tab.send("Page.navigate", { url: absoluteUrl("/sample.pdf") });
  await tab.send("Page.bringToFront");
  // The execution context origin for an extension page is just
  // chrome-extension://<id>, so read the document URL instead.
  const pdfCtx = await waitFor(async () => {
    const ctx = defaultContext(tab);
    if (!ctx) return null;
    try {
      const href = await tab.evaluate(ctx.id, "location.href");
      return /pdf-reader\.html/.test(href) ? ctx : null;
    } catch {
      return null;
    }
  }, 15000);
  if (!pdfCtx) throw new Error("PDF did not open in the reader");

  const layout = await waitFor(async () => {
    const result = await tab.evaluate(
      pdfCtx.id,
      `(() => ({
        pages: document.querySelectorAll(".pdf-page").length,
        canvases: document.querySelectorAll(".pdf-page canvas").length,
        textSpans: document.querySelectorAll(".textLayer span").length,
        colorizedPages: [...document.querySelectorAll(".pdf-page")]
          .filter((p) => p.dataset.wasp === "1").length,
        error: !document.getElementById("errorPanel").hidden
      }))()`
    );
    return result.canvases > 0 || result.error ? result : null;
  }, 15000);

  check("PDF reader renders a page canvas", layout?.canvases === 1, layout);
  check("PDF reader builds a text layer", layout?.textSpans > 0, layout);
  check("PDF layout applies WaspLine", layout?.colorizedPages > 0, layout);

  // WaspLine colours are baked into the canvas, so count saturated pixels in
  // the page image rather than looking for CSS gradients on text spans.
  const colorRatioExpr = `(() => {
    const canvas = document.querySelector(".pdf-page canvas");
    if (!canvas) return null;
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    let colored = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx > 90 && mx - mn > 50) colored++;
    }
    return { colored, total: data.length / 4, ratio: colored / (data.length / 4) };
  })()`;

  // Sample the first body line area to verify the page canvas itself carries
  // the gradient (not the transparent HTML text layer).
  const darkRatioExpr = `(() => {
    const span = document.querySelector(".textLayer span");
    const canvas = document.querySelector(".pdf-page canvas");
    if (!span || !canvas) return null;
    const sr = span.getBoundingClientRect();
    const cr = canvas.getBoundingClientRect();
    const sx = canvas.width / cr.width;
    const sy = canvas.height / cr.height;
    const x = Math.max(0, Math.floor((sr.left - cr.left) * sx));
    const y = Math.max(0, Math.floor((sr.top - cr.top) * sy));
    const w = Math.max(1, Math.min(canvas.width - x, Math.ceil(sr.width * sx)));
    const h = Math.max(1, Math.min(canvas.height - y, Math.ceil(sr.height * sy)));
    const data = canvas.getContext("2d").getImageData(x, y, w, h).data;
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      if ((data[i] + data[i + 1] + data[i + 2]) / 3 < 100) dark++;
    }
    return { dark, total: data.length / 4, ratio: dark / (data.length / 4) };
  })()`;

  const colored = await tab.evaluate(pdfCtx.id, colorRatioExpr);
  check(
    "PDF canvas glyphs are colorised while WaspLine is on",
    colored && colored.ratio > 0.001,
    colored
  );

  const surfaces = await tab.evaluate(
    pdfCtx.id,
    `(() => {
      const display = (id) => getComputedStyle(document.getElementById(id)).display;
      return {
        empty: display("emptyState"),
        drop: display("dropOverlay"),
        layout: display("layoutView"),
        text: display("textView")
      };
    })()`
  );
  check(
    "PDF hides the empty and drag-and-drop panels",
    surfaces.empty === "none" && surfaces.drop === "none",
    surfaces
  );
  check(
    "PDF shows only the layout view",
    surfaces.layout !== "none" && surfaces.text === "none",
    surfaces
  );

  // Pinch-to-zoom must scale the PDF itself (including zooming out from the
  // initial fit), not the browser's page zoom.
  await tab.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 2,
  });
  const zoomState = () =>
    tab.evaluate(
      pdfCtx.id,
      `(() => {
        const page = document.querySelector(".pdf-page");
        return {
          label: document.getElementById("zoomLevel").textContent,
          width: Math.round(page.getBoundingClientRect().width)
        };
      })()`
    );

  const beforePinch = await zoomState();
  const cx = 640;
  const cy = 400;
  const touchPoints = (gap) => [
    { x: cx - gap, y: cy, id: 1 },
    { x: cx + gap, y: cy, id: 2 },
  ];
  await tab.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: touchPoints(180),
  });
  for (let i = 1; i <= 6; i++) {
    await tab.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: touchPoints(180 - 20 * i),
    });
    await sleep(30);
  }
  await tab.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await sleep(1200);
  const afterPinch = await zoomState();
  check(
    "PDF pinch zooms out from the initial fit",
    afterPinch.width < beforePinch.width &&
      afterPinch.label !== beforePinch.label,
    { beforePinch, afterPinch }
  );
  await tab.send("Emulation.setTouchEmulationEnabled", { enabled: false });

  await tab.evaluate(pdfCtx.id, `document.getElementById("darkToggle").click()`);
  await sleep(800);
  const dark = await tab.evaluate(
    pdfCtx.id,
    `(() => ({
      dark: document.body.classList.contains("dark"),
      filter: getComputedStyle(document.querySelector(".pdf-page canvas")).filter
    }))()`
  );
  check("PDF dark mode inverts the page", dark.dark && dark.filter !== "none", dark);

  await tab.evaluate(pdfCtx.id, `document.getElementById("waspToggle").click()`);
  await sleep(600);
  const off = await tab.evaluate(
    pdfCtx.id,
    `(() => ({
      colorizedPages: [...document.querySelectorAll(".pdf-page")]
        .filter((p) => p.dataset.wasp === "1").length,
      textBackgrounds: [...document.querySelectorAll(".textLayer span")]
        .filter((s) => s.style.backgroundImage).length
    }))()`
  );
  check(
    "PDF WaspLine toggle removes the gradient",
    off.colorizedPages === 0 && off.textBackgrounds === 0,
    off
  );

  await sleep(1000);
  const restored = await tab.evaluate(pdfCtx.id, darkRatioExpr);
  check(
    "PDF canvas text returns when WaspLine is off",
    restored && restored.ratio > 0.05,
    restored
  );

  await tab.evaluate(pdfCtx.id, `document.getElementById("waspToggle").click()`);
  await tab.evaluate(pdfCtx.id, `document.getElementById("viewText").click()`);
  await sleep(1500);
  const textView = await tab.evaluate(
    pdfCtx.id,
    `(() => ({
      visible: !document.getElementById("textView").hidden,
      lines: document.querySelectorAll(".pdf-line").length,
      gradientLines: [...document.querySelectorAll(".pdf-line")]
        .filter((s) => s.style.backgroundImage).length
    }))()`
  );
  check("PDF text view renders lines", textView.visible && textView.lines > 0, textView);
  check("PDF text view applies WaspLine", textView.gradientLines > 0, textView);

  const textSurfaces = await tab.evaluate(
    pdfCtx.id,
    `(() => {
      const display = (id) => getComputedStyle(document.getElementById(id)).display;
      return { layout: display("layoutView"), text: display("textView") };
    })()`
  );
  check(
    "PDF text view replaces the layout view",
    textSurfaces.layout === "none" && textSurfaces.text !== "none",
    textSurfaces
  );

  // ---------------------------------------------------------------------
  // 4b. PDF kept in the browser's own viewer
  // ---------------------------------------------------------------------
  await options.evaluate(
    optionsCtx,
    `new Promise((r) => chrome.storage.local.set({ pdfAutoOpen: "false" }, r))`,
    true
  );
  await sleep(600);
  await tab.send("Page.navigate", { url: absoluteUrl("/sample.pdf") });
  await tab.send("Page.bringToFront");

  const overlay = await waitFor(async () => {
    const ctx = defaultContext(tab);
    if (!ctx) return null;
    try {
      return await tab.evaluate(
        ctx.id,
        `(() => {
          const b = document.getElementById("dp-wasp-pdf-button");
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return {
            text: b.textContent,
            visible: r.width > 0 && r.height > 0,
            right: Math.round(innerWidth - r.right),
            bottom: Math.round(innerHeight - r.bottom)
          };
        })()`
      );
    } catch {
      return null;
    }
  }, 15000);
  check(
    "Browser PDF shows the floating WaspLine button",
    Boolean(overlay && overlay.visible && /WaspLine/.test(overlay.text)),
    overlay
  );

  const viewerTab = await options.evaluate(
    optionsCtx,
    `new Promise((r) =>
      chrome.tabs.query({}, (list) => {
        const t = list.find((x) => x.url === ${JSON.stringify(
          absoluteUrl("/sample.pdf")
        )});
        r(t ? { id: t.id } : null);
      })
    )`,
    true
  );
  const badge = viewerTab
    ? await options.evaluate(
        optionsCtx,
        `new Promise((r) => chrome.action.getBadgeText({ tabId: ${viewerTab.id} }, r))`,
        true
      )
    : null;
  check("Browser PDF tab gets a PDF action badge", badge === "PDF", {
    viewerTab,
    badge,
  });

  const overlayCtx = defaultContext(tab);
  await tab.evaluate(
    overlayCtx.id,
    `document.getElementById("dp-wasp-pdf-button").click()`
  );
  const readerUrl = await waitFor(async () => {
    const ctx = defaultContext(tab);
    if (!ctx) return null;
    try {
      const href = await tab.evaluate(ctx.id, "location.href");
      return /pdf-reader\.html\?file=/.test(href) ? href : null;
    } catch {
      return null;
    }
  }, 15000);
  check(
    "WaspLine button opens the browser PDF in the reader",
    Boolean(readerUrl && /sample\.pdf/.test(decodeURIComponent(readerUrl))),
    readerUrl
  );

  // ---------------------------------------------------------------------
  // 5. Diagnostics
  // ---------------------------------------------------------------------
  await options.evaluate(
    optionsCtx,
    `new Promise((r) => chrome.storage.local.set({ s_bg: "FFFFFF", s_text: "000000", s_link: "000099", pdfDark: "false" }, r))`,
    true
  );

  const errors = [...tab.consoleErrors, ...options.consoleErrors];
  const exceptions = [...tab.exceptions, ...options.exceptions];
  check("No console errors", errors.length === 0, errors);
  check("No uncaught exceptions", exceptions.length === 0, exceptions);

  options.close();
  tab.close();

  if (process.exitCode) {
    console.error("\nSome checks failed.");
  } else {
    console.log("\nAll checks passed.");
  }
}

main()
  .then(() => process.exit(process.exitCode || 0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
