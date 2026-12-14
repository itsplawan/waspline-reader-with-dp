// Multi-page text PDF used to exercise lazy page extraction and the per-page
// gradient rhythm in the WaspLine PDF view.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, "fixtures");
fs.mkdirSync(outDir, { recursive: true });

const PAGES = 6;
const escapePdf = (s) =>
  s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

const body = [
  "WaspLine multi-page test",
  "",
  "Page one starts the rhythm. Every extracted line is painted on its own,",
  "with the colour swapping every two lines and the side flipping each line.",
  "",
  "A second paragraph checks that vertical gaps become paragraph breaks,",
  "so the reader does not glue unrelated blocks of text together.",
];

const objects = [];
objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
const kids = [];
let next = 3;

for (let page = 1; page <= PAGES; page++) {
  const content = [];
  content.push("BT");
  content.push("/F1 12 Tf");
  content.push("0 0 0 rg");
  content.push("72 720 Td");
  const lines = [
    `Page ${page} of ${PAGES}`,
    "",
    ...body.slice(2),
    "",
    ...body.slice(2).map((l) => `${l} (page ${page})`)
  ];
  for (const line of lines) {
    content.push(`(${escapePdf(line)}) Tj`);
    content.push("0 -18 Td");
  }
  content.push("ET");
  const stream = content.join("\n");

  const pageObj = next++;
  const contentObj = next++;
  objects[pageObj] =
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
    `/Resources << /Font << /F1 ${PAGES * 2 + 3} 0 R >> >> /Contents ${contentObj} 0 R >>`;
  objects[contentObj] =
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  kids.push(`${pageObj} 0 R`);
}

objects[2] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${PAGES} >>`;
objects[PAGES * 2 + 3] =
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

let pdf = "%PDF-1.4\n";
const offsets = [0];
const max = objects.length - 1;
for (let i = 1; i <= max; i++) {
  offsets[i] = Buffer.byteLength(pdf, "latin1");
  pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
}
const xrefOffset = Buffer.byteLength(pdf, "latin1");
pdf += `xref\n0 ${max + 1}\n`;
pdf += "0000000000 65535 f \n";
for (let i = 1; i <= max; i++) {
  pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
}
pdf += `trailer\n<< /Size ${max + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

const file = path.join(outDir, "pages.pdf");
fs.writeFileSync(file, Buffer.from(pdf, "latin1"));
console.log(`Wrote ${file} (${Buffer.byteLength(pdf, "latin1")} bytes)`);
