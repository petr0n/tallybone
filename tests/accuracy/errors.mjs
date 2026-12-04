// tests/accuracy/errors.mjs — per-tile error report for the browser scanner.
// Runs every labeled photo through scanner/index.js in a real Chromium page
// (same ONNX-WASM path as the app's upload flow), matches each read to its
// ground-truth tile BY POSITION, and writes one JSON record per tile.
//   pnpm exec vite --port 5199 --strictPort   (in another shell)
//   node tests/accuracy/errors.mjs [labels.json] [photosDir] [out.json]
// TILE_MODEL=/abs/tile.onnx scores a candidate tile model (see scan-page.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { openScanner, centre, inQuad, key, halvesRight } from './scan-page.mjs';

const LABELS = process.argv[2] || 'tests/fixtures/labeled/labels.json';
const PHOTOS = process.argv[3] || 'tests/fixtures/labeled/photos';
const OUT = process.argv[4] || 'test-results/scan-errors.json';

const labels = JSON.parse(fs.readFileSync(LABELS, 'utf8'));
const scanner = await openScanner((name) => path.join(PHOTOS, name));

const rows = [];
let halves = 0, right = 0, photos = 0, exactHands = 0, missed = 0, extra = 0;
for (const rec of labels) {
  const rel = path.join(PHOTOS, `${rec.imageId}.jpg`);
  if (!fs.existsSync(rel)) continue;
  photos++;
  const { w, res } = await scanner.scan(path.basename(rel));
  const k = w / rec.imageWidth;   // labels are in the labelled image's pixel space
  const used = new Set();
  let handOk = true;
  for (const t of rec.tiles) {
    const q = t.corners.map((p) => ({ x: p.x * k, y: p.y * k }));
    const i = res.findIndex((r, j) => !used.has(j) && inQuad(centre(r.corners.length === 4 ? r.corners : [{ x: r.bbox.x + r.bbox.width / 2, y: r.bbox.y + r.bbox.height / 2 }]), q));
    const truth = [t.identity.first, t.identity.second];
    halves += 2;
    if (i < 0) { missed++; handOk = false; rows.push({ photo: rec.imageId, tile: t.tileId, truth, kind: 'missed', gtCorners: q }); continue; }
    used.add(i);
    const r = res[i], p = [r.predicted.first, r.predicted.second];
    const ok = halvesRight(p, truth);
    right += ok;
    if (ok < 2) handOk = false;
    rows.push({ photo: rec.imageId, tile: t.tileId, truth, pred: p, kind: key(...p) === key(...truth) ? 'ok' : 'wrong', halvesRight: ok, corners: r.corners, gtCorners: q, conf: r.predicted.confidence, debug: r.debug });
  }
  res.forEach((r, j) => { if (!used.has(j)) { extra++; handOk = false; rows.push({ photo: rec.imageId, kind: 'extra', pred: [r.predicted.first, r.predicted.second], corners: r.corners, conf: r.predicted.confidence, debug: r.debug }); } });
  if (handOk) exactHands++;
}
await scanner.close();
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(rows));
const wrong = rows.filter((r) => r.kind === 'wrong');
console.log(`photos ${photos}  tiles ${halves / 2}  per-half ${(100 * right / halves).toFixed(2)}% (${right}/${halves})`);
console.log(`wrong tiles ${wrong.length}  missed ${missed}  extra ${extra}  exact hands ${exactHands}/${photos}`);
// How well does the 'Please check' chip point at the misreads? (main.js CONFIDENCE_OK)
const CHECK = 0.8, seen = rows.filter((r) => r.kind === 'ok' || r.kind === 'wrong');
console.log(`flagged for review: ${wrong.filter((r) => r.conf < CHECK).length}/${wrong.length} misreads, ${seen.filter((r) => r.kind === 'ok' && r.conf < CHECK).length}/${seen.length - wrong.length} correct reads`);
for (const r of wrong) console.log(`  ${r.photo} ${r.tile} truth ${r.truth.join('/')} read ${r.pred.join('/')} conf ${r.conf.toFixed(2)}`);
