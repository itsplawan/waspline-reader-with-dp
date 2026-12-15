// Minimal Chrome DevTools Protocol helper used by the manual test scripts.
// No dependencies: Node 22+ provides fetch and WebSocket globally.

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.contexts = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id) {
        const pending = this.pending.get(msg.id);
        if (pending) {
          this.pending.delete(msg.id);
          if (msg.error) pending.reject(new Error(JSON.stringify(msg.error)));
          else pending.resolve(msg.result);
        }
        return;
      }
      this.events.push(msg);
      if (msg.method === "Runtime.executionContextCreated") {
        this.contexts.set(msg.params.context.id, msg.params.context);
      } else if (msg.method === "Runtime.executionContextDestroyed") {
        this.contexts.delete(msg.params.executionContextId);
      } else if (msg.method === "Runtime.executionContextsCleared") {
        this.contexts.clear();
      } else if (msg.method === "Runtime.consoleAPICalled") {
        if (msg.params.type === "error") {
          this.consoleErrors.push(
            msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ")
          );
        }
      } else if (msg.method === "Runtime.exceptionThrown") {
        this.exceptions.push(
          msg.params.exceptionDetails.exception?.description ||
            msg.params.exceptionDetails.text
        );
      }
    };
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(contextId, expression, awaitPromise = false) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      contextId,
      returnByValue: true,
      awaitPromise,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ||
          result.exceptionDetails.text
      );
    }
    return result.result?.value;
  }

  async enablePages() {
    await this.send("Runtime.enable");
    await this.send("Page.enable");
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // already closed
    }
  }
}

export async function listTargets(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  if (!res.ok) throw new Error(`CDP target list failed: ${res.status}`);
  return res.json();
}

export async function openTarget(port, url) {
  const res = await fetch(
    `http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`,
    { method: "PUT" }
  );
  if (!res.ok) throw new Error(`CDP target create failed: ${res.status}`);
  return res.json();
}

// The unpacked extension ID is derived from its install path, so it differs
// between machines. Read it from the running service worker instead of
// hard-coding it. Verify the manifest name so a browser's built-in extension
// (also served from /js/background.js) is not mistaken for ours.
const EXTENSION_NAME = "Decreased Productivity + WaspLine Reader";

export async function detectExtensionId(port) {
  const targets = await listTargets(port);
  const workers = targets.filter(
    (t) => t.type === "service_worker" && /\/js\/background\.js$/.test(t.url)
  );
  for (const worker of workers) {
    let host;
    try {
      host = new URL(worker.url).host;
    } catch {
      continue;
    }
    const cdp = new CDP(worker.webSocketDebuggerUrl);
    try {
      await cdp.connect();
      await cdp.send("Runtime.enable");
      const name = await cdp.evaluate(
        undefined,
        "chrome.runtime.getManifest().name"
      );
      if (name === EXTENSION_NAME) return host;
    } catch {
      // Not our worker, or it stopped between listing and connecting.
    } finally {
      cdp.close();
    }
  }
  return null;
}

export function defaultContext(cdp) {
  const defaultCtx = [...cdp.contexts.values()].find((c) => c.auxData?.isDefault);
  const frameId = defaultCtx?.auxData?.frameId;
  return (
    [...cdp.contexts.values()].find(
      (c) => c.auxData?.isDefault && c.auxData?.frameId === frameId
    ) || defaultCtx
  );
}

export async function findWaspContext(cdp) {
  const frameId = defaultContext(cdp)?.auxData?.frameId;
  for (const ctx of cdp.contexts.values()) {
    if (ctx.auxData?.frameId !== frameId) continue;
    try {
      if ((await cdp.evaluate(ctx.id, "typeof window.WaspLine")) === "object") {
        return ctx;
      }
    } catch {
      // context went away; keep looking
    }
  }
  return null;
}

export async function waitFor(check, timeout = 12000, interval = 250) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const value = await check();
      if (value) return value;
    } catch {
      // not ready yet
    }
    await sleep(interval);
  }
  return null;
}

export function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
  throw new Error(message);
}

export function check(name, condition, details) {
  if (condition) {
    console.log(`PASS  ${name}`);
  } else {
    console.error(`FAIL  ${name}`, details ?? "");
    process.exitCode = 1;
  }
}
