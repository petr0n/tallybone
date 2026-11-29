// tests/accuracy/errors.mjs — per-tile error report for the browser scanner.
// Runs every labeled photo through scanner/index.js in a real Chromium page
// (same ONNX-WASM path as the app's upload flow), matches each read to its
// ground-truth tile BY POSITION, and writes one JSON record per tile.
//   pnpm exec vite --port 5199 --strictPort   (in another shell)
//   node tests/accuracy/errors.mjs [labels.json] [photosDir] [out.json]
// TILE_MODEL=/abs/tile.onnx scores a candidate tile model instead of the shipped one.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const LABELS = process.argv[2] || 'tests/fixtures/labeled/labels.json';
const PHOTOS = process.argv[3] || 'tests/fixtures/labeled/photos';
const OUT = process.argv[4] || 'test-results/scan-errors.json';
const BASE = process.env.BASE || 'http://localhost:5199';

const labels = JSON.parse(fs.readFileSync(LABELS, 'utf8'));
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text()); });
// Photos are handed to the page directly, so they can live outside the Vite root.
await page.route('**/__photo/*', (route) => route.fulfill({ path: path.join(PHOTOS, path.basename(new URL(route.request().url()).pathname)) }));
const TILE_MODEL = process.env.TILE_MODEL;
if (TILE_MODEL) await page.route('**/__model/tile.onnx', (route) => route.fulfill({ path: TILE_MODEL }));
await page.goto(BASE + '/');
await page.evaluate(async (tileModelUrl) => {
  const s = await import('/scanner/index.js');
  await s.init({ tileModelUrl, pipModelUrl: '/models/pip.onnx' });
  window.__scan = async (url) => {
    const bmp = await createImageBitmap(await (await fetch(url)).blob());
    const factory = (w, h) => { const canvas = new OffscreenCanvas(w, h); return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }) }; };
    const { ctx } = factory(bmp.width, bmp.height);
    ctx.drawImage(bmp, 0, 0);
    const res = await s.scanImage(ctx.getImageData(0, 0, bmp.width, bmp.height), factory);
    return { w: bmp.width, h: bmp.height, res };
  };
}, TILE_MODEL ? '/__model/tile.onnx' : '/models/tile.onnx');

const centre = (cs) => ({ x: cs.reduce((s, p) => s + p.x, 0) / cs.length, y: cs.reduce((s, p) => s + p.y, 0) / cs.length });
const inQuad = (pt, q) => { // point in convex quad, either winding
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const c = (b.x - a.x) * (pt.y - a.y) - (b.y - a.y) * (pt.x - a.x);
    if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); }
  }
  return true;
};
const key = (a, b) => (a <= b ? `${a}-${b}` : `${b}-${a}`);

const rows = [];
let halves = 0, right = 0, photos = 0, exactHands = 0, missed = 0, extra = 0;
for (const rec of labels) {
  const rel = path.join(PHOTOS, `${rec.imageId}.jpg`);
  if (!fs.existsSync(rel)) continue;
  photos++;
  const { w, res } = await page.evaluate((u) => window.__scan(u), '/__photo/' + path.basename(rel));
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
    const ok = Math.max((p[0] === truth[0]) + (p[1] === truth[1]), (p[0] === truth[1]) + (p[1] === truth[0]));
    right += ok;
    if (ok < 2) handOk = false;
    rows.push({ photo: rec.imageId, tile: t.tileId, truth, pred: p, kind: key(...p) === key(...truth) ? 'ok' : 'wrong', halvesRight: ok, corners: r.corners, gtCorners: q, conf: r.predicted.confidence, debug: r.debug });
  }
  res.forEach((r, j) => { if (!used.has(j)) { extra++; handOk = false; rows.push({ photo: rec.imageId, kind: 'extra', pred: [r.predicted.first, r.predicted.second], corners: r.corners, conf: r.predicted.confidence, debug: r.debug }); } });
  if (handOk) exactHands++;
}
await browser.close();
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(rows));
const wrong = rows.filter((r) => r.kind === 'wrong');
console.log(`photos ${photos}  tiles ${halves / 2}  per-half ${(100 * right / halves).toFixed(2)}% (${right}/${halves})`);
console.log(`wrong tiles ${wrong.length}  missed ${missed}  extra ${extra}  exact hands ${exactHands}/${photos}`);
// How well does the 'Please check' chip point at the misreads? (main.js CONFIDENCE_OK)
const CHECK = 0.8, seen = rows.filter((r) => r.kind === 'ok' || r.kind === 'wrong');
console.log(`flagged for review: ${wrong.filter((r) => r.conf < CHECK).length}/${wrong.length} misreads, ${seen.filter((r) => r.kind === 'ok' && r.conf < CHECK).length}/${seen.length - wrong.length} correct reads`);
for (const r of wrong) console.log(`  ${r.photo} ${r.tile} truth ${r.truth.join('/')} read ${r.pred.join('/')} conf ${r.conf.toFixed(2)}`);
