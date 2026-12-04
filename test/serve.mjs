import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "fixtures");
const port = Number(process.env.PORT || 8765);

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);

  // PDF served without a .pdf extension (exercises the content-type fallback).
  if (url.pathname === "/inline-pdf") {
    const data = fs.readFileSync(path.join(root, "sample.pdf"));
    res.writeHead(200, {
      "content-type": "application/pdf",
      "content-disposition": "inline",
      "cache-control": "no-store",
    });
    res.end(data);
    return;
  }

  // PDF served as an attachment (should not be auto-opened by default).
  if (url.pathname === "/attachment.pdf") {
    const data = fs.readFileSync(path.join(root, "sample.pdf"));
    res.writeHead(200, {
      "content-type": "application/pdf",
      "content-disposition": "attachment; filename=sample.pdf",
      "cache-control": "no-store",
    });
    res.end(data);
    return;
  }

  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/article.html";
  const file = path.join(root, rel.replace(/^\/+/, ""));
  if (!file.startsWith(root)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "content-type": types[path.extname(file)] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(data);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Serving ${root} at http://127.0.0.1:${port}/`);
});