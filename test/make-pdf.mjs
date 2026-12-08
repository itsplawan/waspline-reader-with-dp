import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, "fixtures");
fs.mkdirSync(outDir, { recursive: true });

const lines = [
  "WaspLine PDF Reader test document",
  "",
  "This is a simple one-page PDF used to verify that the reader",
  "loads the document, renders the page canvas, builds the PDF.js",
  "text layer, and applies the WaspLine color gradient.",
  "",
  "The quick brown fox jumps over the lazy dog. The quick brown",
  "fox jumps over the lazy dog. The quick brown fox jumps over",
  "the lazy dog. The quick brown fox jumps over the lazy dog.",
  "",
  "A second paragraph makes line grouping and paragraph detection",
  "easier to inspect. It should wrap across several lines when",
  "the text view is active.",
  "",
  "Scanned pages would have no text layer; this page does.",
];

function escapePdf(s) {
  return s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

const content = [];
// Dark title banner: verifies that the textless canvas keeps page graphics
// while the gradient text layer replaces the white title glyphs.
content.push("0.08 0.08 0.08 rg");
content.push("60 744 492 40 re f");
content.push("BT");
content.push("/F1 20 Tf");
content.push("1 1 1 rg");
content.push("72 756 Td");
content.push(`(${escapePdf(lines[0])}) Tj`);
content.push("ET");

content.push("BT");
content.push("/F1 13 Tf");
content.push("0 0 0 rg");
content.push("72 710 Td");
for (let i = 1; i < lines.length; i++) {
  content.push(`(${escapePdf(lines[i])}) Tj`);
  content.push("0 -18 Td");
}
content.push("ET");
const stream = content.join("\n");

const objects = [];
objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
objects[2] = "<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
objects[3] =
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>";
objects[4] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
objects[5] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

let pdf = "%PDF-1.4\n";
const offsets = [0];
for (let i = 1; i < objects.length; i++) {
  offsets[i] = Buffer.byteLength(pdf, "latin1");
  pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
}
const xrefOffset = Buffer.byteLength(pdf, "latin1");
pdf += `xref\n0 ${objects.length}\n`;
pdf += "0000000000 65535 f \n";
for (let i = 1; i < objects.length; i++) {
  pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
}
pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

const file = path.join(outDir, "sample.pdf");
fs.writeFileSync(file, Buffer.from(pdf, "latin1"));
console.log(`Wrote ${file} (${Buffer.byteLength(pdf, "latin1")} bytes)`);