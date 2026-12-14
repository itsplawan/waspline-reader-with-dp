// A small, realistic two-page PDF used for documentation screenshots of the
// WaspLine PDF view. Plain Helvetica, no embedded fonts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, "fixtures");
fs.mkdirSync(outDir, { recursive: true });

const escapePdf = (s) =>
  s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

const pages = [
  [
    "Reading long documents with colour",
    "",
    "Most interfaces give every sentence the same weight. A page of text is one",
    "field of grey, and the eye has to find its own way through it. Colour can",
    "give the eye a rhythm instead: a line begins bright, fades into the body",
    "colour, and the next line leans the other way.",
    "",
    "That small alternation does two useful things. It makes the start of a line",
    "easy to find without a ruler, and it breaks a wall of text into something",
    "that reads more like speech. The effect is strongest on dense reference",
    "material, where attention tends to slide off the page.",
    "",
    "A gradient also survives reflow. On a phone the same paragraph occupies",
    "twice as many rows, but each row still begins with its own colour, so the",
    "rhythm scales with the screen instead of fighting it."
  ],
  [
    "Keeping the colours still",
    "",
    "A gradient is only helpful if it stays put. If the colours change while you",
    "scroll, the page feels alive in the wrong way, and the eye keeps re-reading",
    "the same lines to check what moved.",
    "",
    "So the colour is anchored to the document, not the viewport. Each line keeps",
    "the colour it started with, whether it is at the top of the screen or the",
    "bottom, and the same document always looks the same.",
    "",
    "The result is quiet. The text is still black on white, or white on black;",
    "the colour only marks where each line begins and which way it runs. After a",
    "few minutes it stops looking like an effect and starts looking like the way",
    "the page is supposed to be.",
    "",
    "That is the whole idea: not decoration, but a reading aid that disappears",
    "once you stop noticing it."
  ]
];

const objects = [];
objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
const kids = [];
let next = 3;
const fontObj = pages.length * 2 + 3;

for (const lines of pages) {
  const content = [];
  content.push("BT");
  content.push("/F1 12 Tf");
  content.push("0 0 0 rg");
  content.push("72 720 Td");
  for (const line of lines) {
    content.push(`(${escapePdf(line)}) Tj`);
    content.push("0 -20 Td");
  }
  content.push("ET");
  const stream = content.join("\n");

  const pageObj = next++;
  const contentObj = next++;
  objects[pageObj] =
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
    `/Resources << /Font << /F1 ${fontObj} 0 R >> >> /Contents ${contentObj} 0 R >>`;
  objects[contentObj] =
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  kids.push(`${pageObj} 0 R`);
}

objects[2] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;
objects[fontObj] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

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

const file = path.join(outDir, "reading.pdf");
fs.writeFileSync(file, Buffer.from(pdf, "latin1"));
console.log(`Wrote ${file} (${Buffer.byteLength(pdf, "latin1")} bytes)`);
