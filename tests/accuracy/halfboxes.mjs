// tests/accuracy/halfboxes.mjs — score the browser scanner on a dataset labelled
// with one box per tile HALF and a pip-count class ("pip-7"), in COCO JSON — the
// Roboflow "Double twelve dominoes" export (CC BY 4.0), photos the scanner never
// trained on.
//
// The labels do not say which two halves make a tile, and a blank half carries no
// box at all, so this scores only what the labels fix: every labelled half is one
// unit of the denominator, whatever the scanner found. It does NOT claim "exact
// hands" — without tile pairing, one 10/12 tile read as 10/0 and 12/0 would pass.
// The photo-level number is the pip total, which is what a player turns in.
//   pnpm exec vite --port 5199 --strictPort   (in another shell)
//   node tests/accuracy/halfboxes.mjs <datasetDir> [out.json]
// datasetDir holds train/ valid/ test/, each with photos + _annotations.coco.json.
import fs from 'node:fs';
import path from 'node:path';
import { openScanner, inQuad, key } from './scan-page.mjs';

const DIR = process.argv[2];
const OUT = process.argv[3] || 'test-results/halfbox-errors.json';
if (!DIR) { console.error('usage: node tests/accuracy/halfboxes.mjs <datasetDir> [out.json]'); process.exit(1); }

const photos = []; // { id: 'split/file', file (abs), boxes:[{x,y,pips}] }
for (const split of fs.readdirSync(DIR)) {
  const ann = path.join(DIR, split, '_annotations.coco.json');
  if (!fs.existsSync(ann)) continue;
  const coco = JSON.parse(fs.readFileSync(ann, 'utf8'));
  const pips = Object.fromEntries(coco.categories.map((c) => [c.id, /^pip-(\d+)$/.exec(c.name)?.[1]]));
  // Keyed by split too: two splits may hold a photo of the same name.
  const byImage = new Map(coco.images.map((im) => [im.id, { id: `${split}/${im.file_name}`, file: path.join(DIR, split, im.file_name), boxes: [] }]));
  for (const a of coco.annotations) {
    if (pips[a.category_id] == null) continue;
    const [x, y, w, h] = a.bbox;
    byImage.get(a.image_id).boxes.push({ x: x + w / 2, y: y + h / 2, pips: +pips[a.category_id] });
  }
  photos.push(...byImage.values());
}

const files = new Map(photos.map((p) => [p.id, p.file]));
const scanner = await openScanner((id) => files.get(id));
const quad = (r) => (r.corners.length === 4 ? r.corners : [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => ({ x: r.bbox.x + i * r.bbox.width, y: r.bbox.y + j * r.bbox.height })));

const rows = [];
const halves = photos.reduce((s, p) => s + p.boxes.length, 0); // fixed by the labels
let right = 0, missedHalves = 0, extra = 0, exactTotals = 0, offBy = 0;
for (const ph of photos) {
  const { res } = await scanner.scan(ph.id);
  const quads = res.map(quad);
  const got = res.map(() => []);
  for (const b of ph.boxes) {
    const i = quads.findIndex((q) => inQuad(b, q));
    if (i < 0) { missedHalves++; rows.push({ photo: ph.id, kind: 'missed', truth: b.pips, at: [b.x, b.y] }); } else got[i].push(b.pips);
  }
  res.forEach((r, i) => {
    const p = [r.predicted.first, r.predicted.second];
    const base = { photo: ph.id, pred: p, corners: r.corners, conf: r.predicted.confidence, debug: r.debug };
    if (!got[i].length) { // no label under it: a real double blank reads 0/0, anything else is a phantom or a label gap
      if (p[0] || p[1]) extra++;
      rows.push({ ...base, kind: 'unlabelled' });
      return;
    }
    // Each labelled half is right if its count is one of the two read, each read value used once.
    const left = [...p];
    let ok = 0;
    for (const t of got[i]) { const j = left.indexOf(t); if (j >= 0) { left.splice(j, 1); ok++; } }
    right += ok;
    // Wrong also when a half the labels leave blank was read with pips, or the outline swallowed a neighbour.
    const clean = ok === got[i].length && got[i].length <= 2 && left.every((v) => v === 0);
    rows.push({ ...base, kind: clean ? 'ok' : 'wrong', truth: got[i], halvesRight: ok });
  });
  const truthTotal = ph.boxes.reduce((s, b) => s + b.pips, 0);
  const readTotal = res.reduce((s, r) => s + r.predicted.first + r.predicted.second, 0); // raw pips: no 40-for-0/0 rule here
  if (truthTotal === readTotal) exactTotals++; else offBy += Math.abs(truthTotal - readTotal);
  rows.push({ photo: ph.id, kind: 'photo', truthTotal, readTotal });
}
await scanner.close();
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(rows));
const wrong = rows.filter((r) => r.kind === 'wrong');
const n = photos.length;
console.log(`photos ${n}  labelled halves ${halves}  right ${(100 * right / halves).toFixed(2)}% (${right}/${halves})  missed ${missedHalves}`);
console.log(`wrong tiles ${wrong.length}  extra reads ${extra}  exact pip totals ${exactTotals}/${n}  mean |total error| on the rest ${(offBy / Math.max(1, n - exactTotals)).toFixed(1)}`);
for (const r of wrong) console.log(`  ${path.basename(r.photo).slice(0, 28)} truth ${r.truth.join('/')} read ${key(...r.pred)} conf ${r.conf.toFixed(2)}`);
