// Regenerates the screenshots in /screenshots.
//
// Prerequisites:
//   1. node test/serve.mjs
//   2. Launch Edge/Chrome with the extension loaded and remote debugging on.
//   3. PORT=<debug port> node test/screenshots.mjs
//
// Requires Edge or Chrome (headless works).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CDP,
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
const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, "..", "screenshots");
fs.mkdirSync(outDir, { recursive: true });

async function screenshot(cdp, name, options = {}) {
  const params = { format: "png", fromSurface: true };
  if (options.clip) {
    params.clip = { scale: 1, ...options.clip };
    params.captureBeyondViewport = true;
  } else if (options.fullPage) {
    params.captureBeyondViewport = true;
  }
  const { data } = await cdp.send("Page.captureScreenshot", params);
  const file = path.join(outDir, name);
  fs.writeFileSync(file, Buffer.from(data, "base64"));
  console.log(`wrote ${file}`);
}

async function setSettings(cdp, ctx, patch) {
  await cdp.evaluate(
    ctx.id,
    `new Promise(async (resolve) => {
      await new Promise((r) => chrome.storage.local.set(${JSON.stringify(
        patch
      )}, r));
      chrome.runtime.sendMessage({ reqtype: "settings-changed" }, () =>
        setTimeout(resolve, 900)
      );
    })`,
    true
  );
}

async function ensureCloak(cdp, ctx, on) {
  const state = await cdp.evaluate(
    ctx.id,
    `new Promise((r) =>
      chrome.runtime.sendMessage({ reqtype: "get-tab-state" }, (s) => r(s.enable))
    )`,
    true
  );
  if (state !== on) {
    await cdp.evaluate(
      ctx.id,
      `new Promise((r) =>
        chrome.runtime.sendMessage({ reqtype: "toggle" }, () =>
          setTimeout(r, 1600)
        )
      )`,
      true
    );
    await sleep(600);
  }
}

async function main() {
  const extensionId = await waitFor(() => detectExtensionId(PORT), 10000);
  if (!extensionId) throw new Error("Extension not detected");

  const targets = await listTargets(PORT);
  const page = targets.find((t) => t.type === "page");
  if (!page) throw new Error("No page target");

  const tab = new CDP(page.webSocketDebuggerUrl);
  await tab.connect();
  await tab.enablePages();
  await tab.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const optionsTarget = await openTarget(
    PORT,
    `chrome-extension://${extensionId}/options.html`
  );
  const options = new CDP(optionsTarget.webSocketDebuggerUrl);
  await options.connect();
  await options.enablePages();
  const optionsCtx = await waitFor(() => defaultContext(options), 8000);
  await waitFor(
    () => options.evaluate(optionsCtx.id, "!!document.getElementById('main')"),
    8000
  );

  // Light theme, WaspLine on.
  await setSettings(options, optionsCtx, {
    s_bg: "FFFFFF",
    s_text: "000000",
    s_link: "000099",
    s_table: "cccccc",
    wpEnable: "true",
    wpFollowCloak: "true",
    wpColor1: "#0000FF",
    wpColor2: "#FF0000",
    wpUseDpText: "true",
    wpAutoContrast: "true",
    wpMode: "full",
    wpGradientSize: 50,
  });

  // Article: light cloak + WaspLine.
  await tab.send("Page.navigate", { url: `${SITE}/article.html` });
  await tab.send("Page.bringToFront");
  await sleep(1800);
  let wasp = await findWaspContext(tab);
  if (!wasp) throw new Error("WaspLine context missing");
  await ensureCloak(tab, wasp, true);
  await sleep(1200);
  await screenshot(tab, "article-light.png");

  // Article: dark cloak + auto-contrast.
  await setSettings(options, optionsCtx, {
    s_bg: "000000",
    s_text: "FFFFFF",
    s_link: "66CCFF",
  });
  await sleep(1400);
  await screenshot(tab, "article-dark.png");

  // Options -> WaspLine tab.
  await options.send("Page.bringToFront");
  await options.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: "light" }],
  });
  await options.send("Emulation.setDeviceMetricsOverride", {
    width: 1000,
    height: 1150,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(500);
  await options.evaluate(
    optionsCtx.id,
    `(() => {
      document.getElementById("main").style.opacity = "1";
      document.querySelector('a[href="#waspline"]').click();
      return true;
    })()`
  );
  await sleep(700);
  // Trim to the options card so the surrounding page is not captured.
  const clip = await options.evaluate(
    optionsCtx.id,
    `(() => {
      window.scrollTo(0, 0);
      const r = document.getElementById("main").getBoundingClientRect();
      return { x: 0, y: 0, width: Math.ceil(r.right) + 16, height: Math.ceil(r.bottom) + 10 };
    })()`
  );
  await screenshot(options, "options-waspline.png", { clip });

  // Options -> Shortcuts tab.
  await options.evaluate(
    optionsCtx.id,
    `document.querySelector('a[href="#shortcuts"]').click()`
  );
  await sleep(900);
  const shortcutsClip = await options.evaluate(
    optionsCtx.id,
    `(() => {
      window.scrollTo(0, 0);
      const r = document.getElementById("main").getBoundingClientRect();
      return { x: 0, y: 0, width: Math.ceil(r.right) + 16, height: Math.ceil(r.bottom) + 10 };
    })()`
  );
  await screenshot(options, "options-shortcuts.png", { clip: shortcutsClip });

  // PDF reader: light layout, then clean text.
  await setSettings(options, optionsCtx, {
    s_bg: "FFFFFF",
    s_text: "000000",
    s_link: "000099",
    pdfDark: "false",
  });
  await tab.send("Page.navigate", { url: `${SITE}/sample.pdf` });
  await tab.send("Page.bringToFront");
  await tab.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await waitFor(async () => {
    const ctx = defaultContext(tab);
    if (!ctx) return false;
    return tab.evaluate(
      ctx.id,
      `!!document.querySelector(".pdf-page canvas")`
    );
  }, 15000);
  await sleep(800);
  await screenshot(tab, "pdf-layout.png");

  const pdfCtx = defaultContext(tab);
  await tab.evaluate(pdfCtx.id, `document.getElementById("viewText").click()`);
  await sleep(1500);
  await screenshot(tab, "pdf-text.png");

  options.close();
  tab.close();
  console.log("done");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
