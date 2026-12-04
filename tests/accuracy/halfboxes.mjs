// tests/accuracy/halfboxes.mjs — score the browser scanner on a dataset labelled
// with one box per tile HALF and a pip-count class ("pip-7"), in COCO JSON — the
// Roboflow "Double twelve dominoes" export (CC BY 4.0), photos the scanner never
// trained on. Blank halves carry no box, so a tile's truth is its boxes padded
// with 0; a tile with no boxes at all (a double blank, or a phantom) is "unlabelled".
//   pnpm exec vite --port 5199 --strictPort   (in another shell)
//   node tests/accuracy/halfboxes.mjs <datasetDir> [out.json]
// datasetDir holds train/ valid/ test/, each with photos + _annotations.coco.json.
import fs from 'node:fs';
import path from 'node:path';
import { openScanner, centre, inQuad, key, halvesRight } from './scan-page.mjs';

const DIR = process.argv[2];
const OUT = process.argv[3] || 'test-results/halfbox-errors.json';
if (!DIR) { console.error('usage: node tests/accuracy/halfboxes.mjs <datasetDir> [out.json]'); process.exit(1); }

const photos = []; // { file (abs), boxes:[{x,y,pips}] }
for (const split of fs.readdirSync(DIR)) {
  const ann = path.join(DIR, split, '_annotations.coco.json');
  if (!fs.existsSync(ann)) continue;
  const coco = JSON.parse(fs.readFileSync(ann, 'utf8'));
  const pips = Object.fromEntries(coco.categories.map((c) => [c.id, /^pip-(\d+)$/.exec(c.name)?.[1]]));
  const byImage = new Map(coco.images.map((im) => [im.id, { file: path.join(DIR, split, im.file_name), boxes: [] }]));
  for (const a of coco.annotations) {
    if (pips[a.category_id] == null) continue;
    const [x, y, w, h] = a.bbox;
    byImage.get(a.image_id).boxes.push({ x: x + w / 2, y: y + h / 2, pips: +pips[a.category_id] });
  }
  photos.push(...byImage.values());
}

const files = new Map(photos.map((p) => [path.basename(p.file), p.file]));
const scanner = await openScanner((name) => files.get(name));
const quad = (r) => (r.corners.length === 4 ? r.corners : [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => ({ x: r.bbox.x + i * r.bbox.width, y: r.bbox.y + j * r.bbox.height })));

const rows = [];
let halves = 0, right = 0, missedHalves = 0, unlabelled = 0, exactHands = 0, exactTotals = 0, offBy = 0;
for (const ph of photos) {
  const name = path.basename(ph.file);
  const { res } = await scanner.scan(name);
  const quads = res.map(quad);
  const got = res.map(() => []);
  let handOk = true;
  for (const b of ph.boxes) {
    const i = quads.findIndex((q) => inQuad(b, q));
    if (i < 0) { missedHalves++; halves++; handOk = false; rows.push({ photo: name, kind: 'missed', truth: b.pips, at: [b.x, b.y] }); } else got[i].push(b.pips);
  }
  res.forEach((r, i) => {
    const p = [r.predicted.first, r.predicted.second];
    const base = { photo: name, pred: p, corners: r.corners, conf: r.predicted.confidence, debug: r.debug };
    if (!got[i].length) { // no boxes: a real double blank reads 0/0, anything else is a phantom or a mislabel
      unlabelled++;
      if (p[0] || p[1]) handOk = false;
      rows.push({ ...base, kind: 'unlabelled' });
      return;
    }
    const truth = [got[i][0], got[i][1] ?? 0];
    const ok = got[i].length > 2 ? 0 : halvesRight(p, truth); // >2 boxes in one outline = the outline swallowed a neighbour
    halves += 2; right += ok;
    if (ok < 2) handOk = false;
    rows.push({ ...base, kind: ok === 2 ? 'ok' : 'wrong', truth: got[i], halvesRight: ok });
  });
  const truthTotal = ph.boxes.reduce((s, b) => s + b.pips, 0);
  const readTotal = res.reduce((s, r) => s + r.predicted.first + r.predicted.second, 0); // raw pips: no 40-for-0/0 rule here
  if (handOk) exactHands++;
  if (truthTotal === readTotal) exactTotals++; else offBy += Math.abs(truthTotal - readTotal);
  rows.push({ photo: name, kind: 'photo', truthTotal, readTotal, handOk });
}
await scanner.close();
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(rows));
const wrong = rows.filter((r) => r.kind === 'wrong');
const n = photos.length;
console.log(`photos ${n}  labelled halves ${photos.reduce((s, p) => s + p.boxes.length, 0)}`);
console.log(`per-half ${(100 * right / halves).toFixed(2)}% (${right}/${halves})  wrong tiles ${wrong.length}  missed halves ${missedHalves}  unlabelled reads ${unlabelled} (${rows.filter((r) => r.kind === 'unlabelled' && (r.pred[0] || r.pred[1])).length} non-blank)`);
console.log(`exact hands ${exactHands}/${n}  exact totals ${exactTotals}/${n}  mean |total error| on the rest ${(offBy / Math.max(1, n - exactTotals)).toFixed(1)}`);
for (const r of wrong) console.log(`  ${r.photo.slice(0, 28)} truth ${key(r.truth[0], r.truth[1] ?? 0)}${r.truth.length > 2 ? ` (+${r.truth.length - 2} more boxes)` : ''} read ${key(...r.pred)} conf ${r.conf.toFixed(2)}`);
