#!/usr/bin/env node
// Publish the Obsidian plugin to the BRAT / community-plugin mirror repo.
//
//   node scripts/release-obsidian.cjs             # build, sync mirror, cut release
//   node scripts/release-obsidian.cjs --dry-run   # build and package only
//   node scripts/release-obsidian.cjs --stage     # build and stage the mirror layout locally
//
// Obsidian and BRAT read manifest.json, main.js and styles.css from the mirror's
// release assets, so the mirror is generated from this repo on every publish and
// is never edited by hand. The build inlines extension/js/waspline.js, which is
// what keeps the plugin's core identical to the browser extension.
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

const OWNER = process.env.WASPLINE_OWNER || "itsplawan";
const REPO = process.env.WASPLINE_MIRROR_REPO || "waspline-obsidian";
const API = "https://api.github.com";
const DRY_RUN = process.argv.includes("--dry-run");
const STAGE_ONLY = process.argv.includes("--stage");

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
  const res = await fetch(route.startsWith("http") ? route : API + route, {
    method,
    headers: {
      Authorization: `token ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "waspline-release",
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const message = data && data.message ? data.message : text;
    throw new Error(`${method} ${route} -> ${res.status} ${message}`);
  }
  return data;
}

/** The changelog section for this version, without the heading line. */
function releaseNotes(version) {
  const changelog = fs.readFileSync(path.join(pluginDir, "CHANGELOG.md"), "utf8");
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((l) => new RegExp(`^##\\s+${version.replace(/\./g, "\\.")}\\s*$`).test(l));
  if (start < 0) return `WaspLine Reader ${version}`;
  const body = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    body.push(lines[i]);
  }
  return body.join("\n").trim() || `WaspLine Reader ${version}`;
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

/** Add the source tree, vendored dependencies and build script to a mirror. */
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

  // The build script is real source, not generated: the same file runs here
  // and in the monorepo.
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.copyFileSync(
    path.join(pluginDir, "scripts", "build.cjs"),
    path.join(dir, "scripts", "build.cjs")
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
    fs.copyFileSync(path.join(distDir, name), path.join(mirrorDir, name));
  }
  writeMirrorSources(mirrorDir, version);

  // Obsidian reads these files verbatim; keep the mirror byte-for-byte rather
  // than letting a checkout rewrite line endings.
  fs.writeFileSync(path.join(mirrorDir, ".gitattributes"), "* -text\n");

  const status = execFileSync("git", ["status", "--porcelain"], { cwd: mirrorDir, encoding: "utf8" });
  if (!status.trim()) {
    console.log("Mirror already up to date");
    return false;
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
  return true;
}

async function uploadAssets(token, releaseId, version) {
  const assets = await api(token, "GET", `/repos/${OWNER}/${REPO}/releases/${releaseId}/assets`);
  for (const asset of assets) {
    await api(token, "DELETE", `/repos/${OWNER}/${REPO}/releases/assets/${asset.id}`);
  }

  for (const [name, type] of ASSETS) {
    const body = fs.readFileSync(path.join(distDir, name));
    const url =
      `https://uploads.github.com/repos/${OWNER}/${REPO}/releases/${releaseId}/assets` +
      `?name=${encodeURIComponent(name)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `token ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": type,
        "User-Agent": "waspline-release"
      },
      body
    });
    if (!res.ok) {
      throw new Error(`Upload ${name} -> ${res.status} ${await res.text()}`);
    }
    console.log(`  uploaded ${name}`);
  }
  void version;
}

async function cutRelease(token, version, body) {
  const tag = version;
  let release = null;
  try {
    release = await api(token, "GET", `/repos/${OWNER}/${REPO}/releases/tags/${tag}`);
    await api(token, "PATCH", `/repos/${OWNER}/${REPO}/releases/${release.id}`, {
      name: version,
      body,
      draft: false,
      prerelease: false
    });
    console.log(`Updated release ${tag}`);
  } catch (error) {
    if (!/-> 404 /.test(error.message)) throw error;
    release = await api(token, "POST", `/repos/${OWNER}/${REPO}/releases`, {
      tag_name: tag,
      target_commitish: "main",
      name: version,
      body,
      draft: false,
      prerelease: false
    });
    console.log(`Created release ${tag}`);
  }
  await uploadAssets(token, release.id, version);
  return release;
}

async function main() {
  execFileSync(process.execPath, [path.join(__dirname, "package-obsidian.cjs")], {
    stdio: "inherit"
  });

  const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, "manifest.json"), "utf8"));
  const version = manifest.version;
  const count = fs.readdirSync(distDir).length;

  if (DRY_RUN) {
    console.log(`\nDry run: ${count} files in ${path.relative(root, distDir)}, no network calls.`);
    return;
  }

  if (STAGE_ONLY) {
    stageMirror(version);
    return;
  }

  const token = gitToken();
  await ensureRepo(token, "WaspLine Reader — color-gradient reading for Markdown notes and PDFs in Obsidian.");

  const files = fs.readdirSync(distDir).map((name) => [name, ""]);
  const pushed = syncMirror(files, token, version);

  const release = await cutRelease(token, version, releaseNotes(version));

  console.log(
    `\n${pushed ? "Pushed" : "Reused"} mirror ${OWNER}/${REPO} @ ${version}` +
      `\nInstall on a phone: BRAT -> Add beta plugin -> ${OWNER}/${REPO}` +
      `\nRelease: ${release.html_url}`
  );
}

main().catch((error) => {
  console.error(`\nRelease failed: ${error.message}`);
  process.exit(1);
});
