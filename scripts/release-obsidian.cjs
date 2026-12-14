#!/usr/bin/env node
// Publish the Obsidian plugin to the BRAT / community-plugin mirror repo.
//
//   node scripts/release-obsidian.cjs             # push the mirror, tag, wait for CI
//   node scripts/release-obsidian.cjs --dry-run   # build and package only
//   node scripts/release-obsidian.cjs --stage     # build the mirror layout locally
//
// The mirror repository is the release source of truth: its GitHub Actions
// workflow builds main.js from the committed sources and lockfile, attaches
// build provenance attestations, and uploads the three files Obsidian reads.
// This script stages that repository, pushes it and the version tag, then waits
// for the workflow. Nothing is built or uploaded from the local machine, so a
// release always matches what anyone can rebuild from the repository.
//
// The GitHub token is taken from GITHUB_TOKEN, or else from the credential
// helper git already uses for github.com.

const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const pluginDir = path.join(root, "obsidian");
const distDir = path.join(root, "dist", "obsidian");
const mirrorDir = path.join(root, "dist", "mirror");
const stageDir = path.join(root, "dist", "mirror-stage");
const extensionCore = path.join(root, "extension", "js", "waspline.js");
const { notesFor } = require(path.join(pluginDir, "scripts", "release-notes.cjs"));

const OWNER = process.env.WASPLINE_OWNER || "itsplawan";
const REPO = process.env.WASPLINE_MIRROR_REPO || "waspline-obsidian";
const API = "https://api.github.com";
const DRY_RUN = process.argv.includes("--dry-run");
const STAGE_ONLY = process.argv.includes("--stage");
const WAIT_MS = 15 * 60 * 1000;

const ASSETS = [
  ["manifest.json", "application/json"],
  ["main.js", "text/javascript"],
  ["styles.css", "text/css"]
];

function gitToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  // Ask for this account explicitly, and never prompt: the machine has more
  // than one git login, and a stray prompt blocks an unattended release.
  const account = process.env.WASPLINE_GITHUB_USER || "itsplawan";
  const quiet = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" };
  try {
    const out = execFileSync(
      "git",
      ["-c", "credential.interactive=false", "credential", "fill"],
      {
        input: `protocol=https\nhost=github.com\nusername=${account}\n\n`,
        encoding: "utf8",
        env: { ...process.env, ...quiet }
      }
    );
    const m = /^password=(.+)$/m.exec(out);
    if (m) return m[1].trim();
  } catch {
    // fall through
  }
  throw new Error(
    `No stored token for github.com/${account}.\n` +
      `Sign in once with:  git credential fill   (host=github.com, username=${account})\n` +
      "or set GITHUB_TOKEN."
  );
}

async function api(token, method, route, body) {
  // Reads are safe to retry; a dropped connection should not abort a release.
  const attempts = method === "GET" ? 3 : 1;
  let res;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await request(token, method, route, body);
      break;
    } catch (error) {
      const transient =
        error.name === "TimeoutError" || error.name === "TypeError";
      if (!transient || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const message = data && data.message ? data.message : text;
    throw new Error(`${method} ${route} -> ${res.status} ${message}`);
  }
  return data;
}

function request(token, method, route, body) {
  return fetch(route.startsWith("http") ? route : API + route, {
    method,
    signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: `token ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "waspline-release",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
}

/** The changelog section for this version, without the heading line. */
function releaseNotes(version) {
  return notesFor(
    fs.readFileSync(path.join(pluginDir, "CHANGELOG.md"), "utf8"),
    version
  );
}

async function ensureRepo(token, description) {
  try {
    return await api(token, "GET", `/repos/${OWNER}/${REPO}`);
  } catch (error) {
    if (!/-> 404 /.test(error.message)) throw error;
    console.log(`Creating ${OWNER}/${REPO}`);
    return api(token, "POST", "/user/repos", {
      name: REPO,
      description,
      homepage: "https://github.com/itsplawan/waspline-reader-with-dp",
      private: false,
      has_issues: true,
      has_wiki: false,
      has_projects: false,
      has_discussions: false
    });
  }
}

// The generated repository includes the plugin's source so it can be reviewed
// and rebuilt, but it must be able to build without the rest of the monorepo.
// The import shims are therefore generated rather than copied: they point at
// the vendored copies instead of extension/.
const MIRROR_CORE = `// The shared WaspLine core, vendored into this generated repository.
// The monorepo imports the same file from extension/js.
import "../vendor/waspline.js";
`;

const MIRROR_PDF_LIB = `// PDF.js, vendored into this generated repository.
// The monorepo imports the same build from extension/vendor/pdfjs.
export * from "../vendor/pdfjs/build/pdf.mjs";
`;

/** Add the source tree, vendored dependencies and build files to a mirror. */
function writeMirrorSources(dir, version) {
  fs.cpSync(path.join(pluginDir, "src"), path.join(dir, "src"), {
    recursive: true
  });
  fs.writeFileSync(path.join(dir, "src", "core.js"), MIRROR_CORE);
  fs.writeFileSync(path.join(dir, "src", "pdf-lib.js"), MIRROR_PDF_LIB);

  fs.mkdirSync(path.join(dir, "vendor"), { recursive: true });
  fs.copyFileSync(extensionCore, path.join(dir, "vendor", "waspline.js"));

  const pdfjs = path.join(root, "extension", "vendor", "pdfjs");
  const pdfjsOut = path.join(dir, "vendor", "pdfjs");
  fs.mkdirSync(path.join(pdfjsOut, "build"), { recursive: true });
  for (const name of ["pdf.mjs", "pdf.worker.mjs"]) {
    fs.copyFileSync(path.join(pdfjs, "build", name), path.join(pdfjsOut, "build", name));
  }
  fs.copyFileSync(path.join(pdfjs, "LICENSE"), path.join(pdfjsOut, "LICENSE"));

  // The build and release scripts are real source, not generated: the same
  // files run here, in the mirror, and in the mirror's workflow.
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  for (const name of ["build.cjs", "release-notes.cjs"]) {
    fs.copyFileSync(
      path.join(pluginDir, "scripts", name),
      path.join(dir, "scripts", name)
    );
  }

  // The mirror publishes itself: its workflow builds the assets and attaches
  // the provenance attestations, so a tag push is all a release needs.
  fs.mkdirSync(path.join(dir, ".github", "workflows"), { recursive: true });
  fs.copyFileSync(
    path.join(pluginDir, ".github", "workflows", "release.yml"),
    path.join(dir, ".github", "workflows", "release.yml")
  );

  fs.copyFileSync(path.join(pluginDir, "CHANGELOG.md"), path.join(dir, "CHANGELOG.md"));

  // A lockfile lets the directory's build verification resolve dependencies
  // exactly; its root version has to match the generated package.
  const lock = JSON.parse(
    fs.readFileSync(path.join(pluginDir, "package-lock.json"), "utf8")
  );
  lock.version = version;
  if (lock.packages && lock.packages[""]) lock.packages[""].version = version;
  fs.writeFileSync(
    path.join(dir, "package-lock.json"),
    JSON.stringify(lock, null, 2) + "\n"
  );

  const shots = path.join(pluginDir, "screenshots");
  if (fs.existsSync(shots)) {
    fs.cpSync(shots, path.join(dir, "screenshots"), { recursive: true });
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(pluginDir, "package.json"), "utf8"));
  const mirrorPkg = {
    name: "waspline-obsidian",
    version,
    private: true,
    description:
      "WaspLine Reader for Obsidian: color-gradient reading for Markdown notes and PDFs.",
    scripts: { build: "node scripts/build.cjs" },
    devDependencies: pkg.devDependencies
  };
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify(mirrorPkg, null, 2) + "\n"
  );
}

/** Assemble the mirror layout locally, without network access. */
function stageMirror(version) {
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });
  for (const name of fs.readdirSync(distDir)) {
    fs.copyFileSync(path.join(distDir, name), path.join(stageDir, name));
  }
  writeMirrorSources(stageDir, version);
  fs.writeFileSync(path.join(stageDir, ".gitattributes"), "* -text\n");
  console.log(`Staged mirror -> ${path.relative(root, stageDir)}`);
}

/**
 * Build in the staged mirror layout, exactly as the release workflow does, and
 * use that artifact for the local package too. The import paths are the ones
 * the mirror sees (`src/`, `vendor/`), not the monorepo's.
 */
function buildFromStage(version) {
  stageMirror(version);
  execFileSync(process.execPath, [path.join(stageDir, "scripts", "build.cjs")], {
    cwd: stageDir,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_PATH: path.join(pluginDir, "node_modules")
    }
  });
  fs.copyFileSync(path.join(stageDir, "main.js"), path.join(distDir, "main.js"));
}

function syncMirror(files, token, version) {
  fs.rmSync(mirrorDir, { recursive: true, force: true });
  const cleanUrl = `https://github.com/${OWNER}/${REPO}.git`;
  const authUrl = `https://x-access-token:${token}@github.com/${OWNER}/${REPO}.git`;

  let cloned = true;
  try {
    execFileSync("git", ["clone", "--depth", "1", authUrl, mirrorDir], {
      stdio: "ignore",
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" }
    });
  } catch {
    cloned = false;
  }

  if (cloned) {
    // Never leave the token behind in the temporary clone's config.
    execFileSync("git", ["remote", "set-url", "origin", cleanUrl], { cwd: mirrorDir });
  } else {
    fs.mkdirSync(mirrorDir, { recursive: true });
    execFileSync("git", ["init", "-b", "main"], { cwd: mirrorDir });
    execFileSync("git", ["remote", "add", "origin", cleanUrl], { cwd: mirrorDir });
  }

  for (const [name] of files) {
    // main.js is a build artifact: the workflow produces it from source, so it
    // is deliberately not committed here.
    if (name === "main.js") continue;
    fs.copyFileSync(path.join(distDir, name), path.join(mirrorDir, name));
  }
  writeMirrorSources(mirrorDir, version);

  // Obsidian reads these files verbatim; keep the mirror byte-for-byte rather
  // than letting a checkout rewrite line endings.
  fs.writeFileSync(path.join(mirrorDir, ".gitattributes"), "* -text\n");

  const status = execFileSync("git", ["status", "--porcelain"], { cwd: mirrorDir, encoding: "utf8" });
  if (!status.trim()) {
    console.log("Mirror already up to date");
    const sha = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: mirrorDir,
      encoding: "utf8"
    }).trim();
    return { pushed: false, sha };
  }

  execFileSync("git", ["add", "-A"], { cwd: mirrorDir });
  execFileSync(
    "git",
    ["-c", "user.name=Plawan", "-c", "user.email=itsplawan@users.noreply.github.com",
     "commit", "-m", `WaspLine Reader ${version}`],
    { cwd: mirrorDir, stdio: "inherit" }
  );
  execFileSync("git", ["push", authUrl, "HEAD:main"], {
    cwd: mirrorDir,
    stdio: "inherit",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" }
  });
  const sha = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: mirrorDir,
    encoding: "utf8"
  }).trim();
  return { pushed: true, sha };
}

/** Push (or move) the version tag; its push triggers the mirror workflow. */
function pushTag(sha, token, version) {
  const authUrl = `https://x-access-token:${token}@github.com/${OWNER}/${REPO}.git`;
  execFileSync("git", ["push", "--force", authUrl, `${sha}:refs/tags/${version}`], {
    cwd: mirrorDir,
    stdio: "inherit",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never" }
  });
}

/** Wait for the tag-triggered workflow run to finish successfully. */
async function waitForRun(token, sha, version) {
  const started = Date.now();
  let run = null;
  while (Date.now() - started < WAIT_MS) {
    // Re-fetch every time: a run found while queued never advances otherwise.
    const data = await api(
      token,
      "GET",
      `/repos/${OWNER}/${REPO}/actions/runs?per_page=30`
    );
    run = data.workflow_runs.find(
      (item) =>
        item.head_sha === sha &&
        (item.head_branch === version || item.event === "push")
    );
    if (run && run.status === "completed") {
      if (run.conclusion !== "success") {
        throw new Error(`Release workflow ${run.conclusion}: ${run.html_url}`);
      }
      return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 8000));
  }
  throw new Error(
    "Timed out waiting for the release workflow" +
      (run ? `: ${run.html_url}` : " (no run appeared; are Actions enabled?)")
  );
}

/** The workflow is the only publisher, so its assets must all be present. */
async function verifyRelease(token, version) {
  const release = await api(token, "GET", `/repos/${OWNER}/${REPO}/releases/tags/${version}`);
  const names = new Set(release.assets.map((asset) => asset.name));
  for (const [name] of ASSETS) {
    if (!names.has(name)) throw new Error(`Release ${version} is missing ${name}`);
  }
  return release;
}

/** Count the build-provenance attestations attached to the release assets. */
async function countAttestations(token, release) {
  let count = 0;
  for (const asset of release.assets) {
    if (!asset.digest) continue;
    try {
      const result = await api(
        token,
        "GET",
        `/repos/${OWNER}/${REPO}/attestations/${asset.digest}`
      );
      count += (result.attestations || []).length;
    } catch {
      // Older GitHub Enterprise / API versions may not expose this endpoint.
    }
  }
  return count;
}

async function main() {
  execFileSync(process.execPath, [path.join(__dirname, "package-obsidian.cjs")], {
    stdio: "inherit"
  });

  const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, "manifest.json"), "utf8"));
  const version = manifest.version;

  if (STAGE_ONLY) {
    buildFromStage(version);
    return;
  }

  buildFromStage(version);
  const count = fs.readdirSync(distDir).length;

  if (DRY_RUN) {
    console.log(`\nDry run: ${count} files in ${path.relative(root, distDir)}, no network calls.`);
    return;
  }

  const token = gitToken();
  await ensureRepo(token, "WaspLine Reader — color-gradient reading for Markdown notes and PDFs in Obsidian.");

  const files = fs.readdirSync(distDir).map((name) => [name, ""]);
  const { pushed, sha } = syncMirror(files, token, version);

  pushTag(sha, token, version);
  console.log(`Pushed ${version}; waiting for the mirror workflow to publish...`);

  const run = await waitForRun(token, sha, version);
  const release = await verifyRelease(token, version);
  const attested = await countAttestations(token, release);

  console.log(
    `\n${pushed ? "Pushed" : "Reused"} mirror ${OWNER}/${REPO} @ ${version}` +
      `\nWorkflow: ${run.html_url}` +
      `\nAttestations: ${attested}` +
      `\nInstall on a phone: BRAT -> Add beta plugin -> ${OWNER}/${REPO}` +
      `\nRelease: ${release.html_url}`
  );
  if (!attested) {
    console.log("Note: no attestations were visible through the API yet.");
  }
}

main().catch((error) => {
  console.error(`\nRelease failed: ${error.message}`);
  process.exit(1);
});
