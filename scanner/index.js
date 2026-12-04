// scanner/index.js
// Public scanner API (CLAUDE.md architecture note): init() loads/caches the
// ONNX models, scanImage() runs the full two-stage pipeline. No DOM, no
// storage -- both are the caller's responsibility.
import { unletterboxPoint, letterboxImage } from './preprocess.js';
import { decodeDetections } from './decode.js';
import { nms, dedupConfidentDuplicates } from './nms.js';
import { computeRectifyTransform, warpPerspective, barSplit, warpGray, findBars, RECT_W, RECT_H, PAD_FRAC } from './geometry.js';

// Exact production thresholds -- verified 2026-07-23 against train/predict.py.
const TILE_IMGSZ = 640, TILE_CONF = 0.50, TILE_NMS_IOU = 0.75;
const PIP_IMGSZ = 384, PIP_CONF = 0.85, PIP_NMS_IOU = 0.7;
// Which pip candidates count. Measured on 140 real photos (741 tiles):
//  - The detector scores low-contrast pips (orange/yellow on white) at 0.5-0.85,
//    perfectly placed. Every candidate that a lower threshold wrongly let in sat
//    at the crop's rim: a neighbouring tile's pip poking into the padding.
//  - So: well inside the tile a pip needs only PIP_CONF_INSIDE; within
//    PIP_EDGE_PX of the tile's edge it needs the full PIP_CONF; and a centre
//    more than PIP_OUTSIDE_PX beyond the edge is not this tile's pip at all.
// The result is flat across INSIDE 0.4-0.6 and EDGE 4-8px on both photo sets.
const PIP_CONF_INSIDE = 0.5, PIP_EDGE_PX = 6, PIP_OUTSIDE_PX = 2;
const PIP_CAND_CONF = 0.2;
// A face-up tile always shows its divider bar. Real tiles measured >= 0.77 on
// barEvidence(); face-down tiles, boxes and a notebook measured <= 0.49.
const BAR_MIN = 0.6;
// No trace of a bar at all, and only a few pips: background the tile model took
// for a tile. A woven diamond-pattern cloth produced 31 of these in 146 outside
// photos (bar <= 0.18, at most 4 "pips"); real tiles whose bar was only partly
// found measured >= 0.33 across all three photo sets.
const BAR_NONE = 0.25, PHANTOM_MAX_PIPS = 4;

// Is this candidate one of the tile's pips? (rectified-crop coordinates)
export function countsAsPip(c) {
  const pad = PAD_FRAC * RECT_W;
  const d = Math.min(c.x - pad, RECT_W - pad - c.x, c.y - pad, RECT_H - pad - c.y);
  if (d < -PIP_OUTSIDE_PX) return false;
  return c.score >= (d >= PIP_EDGE_PX ? PIP_CONF_INSIDE : PIP_CONF);
}

let tileSession = null, pipSession = null;

export async function init({ tileModelUrl, pipModelUrl }) {
  // Explicitly force the WASM+SIMD, single-threaded path §8 requires (the
  // deliberate baseline: multithreaded WASM needs SharedArrayBuffer, which
  // needs COOP/COEP response headers GitHub Pages can't set). Without this,
  // ort.env.wasm.numThreads defaults to 0 (auto-detect), which tries to
  // multithread via SharedArrayBuffer and silently falls back when it's
  // unavailable -- a real measured 2026-07-23 perf finding (~110ms/inference
  // on a Galaxy S25+, ~2.5x the plan's ~40ms anchor) traced to this default
  // never having been overridden, not to the surrounding JS (which measured
  // at 15-25ms/step, not the bottleneck).
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
  const opts = { executionProviders: ['wasm'] };
  tileSession = await ort.InferenceSession.create(tileModelUrl, opts);
  pipSession = await ort.InferenceSession.create(pipModelUrl, opts);
}

function imageDataToTensor(imageData) {
  const { data, width, height } = imageData;
  const chw = new Float32Array(3 * width * height);
  for (let i = 0; i < width * height; i++) {
    chw[i] = data[i * 4] / 255;                         // R
    chw[width * height + i] = data[i * 4 + 1] / 255;     // G
    chw[2 * width * height + i] = data[i * 4 + 2] / 255; // B
  }
  return new ort.Tensor('float32', chw, [1, 3, height, width]);
}

function unletterboxBox([x0, y0, x1, y1], params) {
  const p0 = unletterboxPoint(x0, y0, params);
  const p1 = unletterboxPoint(x1, y1, params);
  return { x: p0.x, y: p0.y, width: p1.x - p0.x, height: p1.y - p0.y };
}

async function detectTiles(imageData, canvasFactory) {
  const { imageData: letterboxed, params } = letterboxImage(imageData, TILE_IMGSZ, canvasFactory);
  const tensor = imageDataToTensor(letterboxed);
  const outputs = await tileSession.run({ images: tensor });
  const data = outputs.output0.data;
  const numAnchors = outputs.output0.dims[2];
  let dets = decodeDetections(data, 17, numAnchors, TILE_CONF, 4);
  dets = nms(dets, TILE_NMS_IOU);
  dets = dedupConfidentDuplicates(dets);
  // map box + keypoints from letterboxed space back to original image space
  return dets.map(d => ({
    bbox: unletterboxBox(d.box, params),
    corners: d.keypoints.map(k => unletterboxPoint(k.x, k.y, params)),
    confidence: d.score,
  }));
}

// How much of a divider bar is there at `splitRow`? A face-up tile always has
// one (the 0/0 included); a face-down tile, a box, a notebook does not.
// For each column across the middle of the tile, look for a dark run of
// bar-like thickness near the split. Column-wise so a slightly tilted bar
// (imprecise corners) still counts. Returns the fraction of columns with one.
export function barEvidence(grayRows, splitRow) {
  const h = grayRows.length, w = grayRows[0].length;
  const all = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) all.push(grayRows[y][x]);
  all.sort((a, b) => a - b);
  const body = all[Math.floor(all.length * 0.85)];
  const dark = body * 0.55;
  const y0 = Math.max(0, splitRow - 14), y1 = Math.min(h - 1, splitRow + 14);
  const x0 = Math.floor(w * 0.15), x1 = Math.ceil(w * 0.85);
  let hit = 0;
  for (let x = x0; x < x1; x++) {
    let run = 0, ok = false;
    for (let y = y0; y <= y1 + 1; y++) {
      if (y <= y1 && grayRows[y][x] < dark) run++;
      else { if (run >= 3 && run <= 18) ok = true; run = 0; }
    }
    if (ok) hit++;
  }
  return { frac: hit / (x1 - x0), body };
}

// A wider look around the detection for the divider bar, in rectified pixels
// (where the bar is expected dead centre, horizontal).
//
// What it is for: a bar that is tilted, off to one side, or missing means the
// pose model's quad is wrong -- rotated, or stretched over two touching tiles --
// which is now the main cause of a misread. Measured on 735 real tiles, the
// test below caught 10 of the 18 misreads and only 4 of 717 correct reads.
// REBUILDING the quad from the bar was tried three ways (2026-11) and did not
// help: bar length is a different share of the width from set to set, and a
// rectangle rebuilt in this plane throws away the perspective the model saw.
// So the bar only raises a flag; Review asks the player.
const BAR_MAX_TILT_DEG = 15, BAR_MAX_OFFSET_PX = 20;
export function quadLooksOff(bars) {
  if (!bars.length) return true;
  const off = (b) => Math.hypot(b.cx - RECT_W / 2, b.cy - RECT_H / 2);
  const b = bars.reduce((m, x) => (off(x) < off(m) ? x : m));
  return Math.abs(b.angle) * 180 / Math.PI > BAR_MAX_TILT_DEG || Math.abs(b.cx - RECT_W / 2) > BAR_MAX_OFFSET_PX;
}
const CTX_MARGIN = 44;
function locateBars(imageData, H) {
  const w = RECT_W + 2 * CTX_MARGIN, h = RECT_H + 2 * CTX_MARGIN;
  const gray = warpGray(imageData, H, w, h, -CTX_MARGIN, -CTX_MARGIN);
  return findBars(gray, w, h, RECT_W * (1 - 2 * PAD_FRAC))
    .map((b) => ({ ...b, cx: b.cx - CTX_MARGIN, cy: b.cy - CTX_MARGIN }));
}

async function countPips(tileImageData, corners, canvasFactory) {
  const { H, layout } = computeRectifyTransform(corners);
  const bars = locateBars(tileImageData, H);
  const rectified = warpPerspective(tileImageData, H);

  const grayRows = [];
  for (let y = 0; y < RECT_H; y++) {
    const row = new Array(RECT_W);
    for (let x = 0; x < RECT_W; x++) {
      const i = (y * RECT_W + x) * 4;
      row[x] = 0.299 * rectified.data[i] + 0.587 * rectified.data[i + 1] + 0.114 * rectified.data[i + 2];
    }
    grayRows.push(row);
  }
  const { splitRow, tier } = barSplit(grayRows);
  const bar = barEvidence(grayRows, splitRow);

  const { imageData: letterboxed, params } = letterboxImage(rectified, PIP_IMGSZ, canvasFactory);
  const tensor = imageDataToTensor(letterboxed);
  const outputs = await pipSession.run({ images: tensor });
  const data = outputs.output0.data;
  const numAnchors = outputs.output0.dims[2];
  // Decoded well below the counting threshold: greedy NMS takes the highest
  // scores first, so the confident set is unchanged, and the weaker candidates
  // are kept as evidence (`cands`, rectified-crop coords).
  const cands = nms(decodeDetections(data, 5, numAnchors, PIP_CAND_CONF, 0), PIP_NMS_IOU).map((d) => {
    const c = unletterboxPoint((d.box[0] + d.box[2]) / 2, (d.box[1] + d.box[3]) / 2, params);
    return { x: c.x, y: c.y, r: (d.box[2] - d.box[0] + d.box[3] - d.box[1]) / 4 / params.scale, score: d.score };
  });

  let first = 0, second = 0, firstConfSum = 0, secondConfSum = 0;
  for (const d of cands) {
    if (!countsAsPip(d)) continue;
    if (d.y < splitRow) { first++; firstConfSum += d.score; }
    else { second++; secondConfSum += d.score; }
  }
  const firstConfidence = first ? firstConfSum / first : 0.9;
  const secondConfidence = second ? secondConfSum / second : 0.9;
  return {
    first: Math.min(first, 12), second: Math.min(second, 12),
    firstConfidence, secondConfidence,
    confidence: Math.min(firstConfidence, secondConfidence),
    layout, cands, splitRow, tier, bar, bars,
  };
}

// imageData: {data: Uint8ClampedArray (RGBA), width, height} for the full
// source photo. canvasFactory: (w,h) => {canvas, ctx}, injected (Task 9
// supplies an OffscreenCanvas-backed one).
export async function scanImage(imageData, canvasFactory) {
  const tiles = await detectTiles(imageData, canvasFactory);
  const results = [];
  for (const tile of tiles) {
    let predicted = { first: 0, second: 0, confidence: tile.confidence };
    let debug = null;
    if (tile.corners.length === 4) {
      const pip = await countPips(imageData, tile.corners, canvasFactory);
      predicted = {
        first: pip.first, second: pip.second,
        firstConfidence: pip.firstConfidence, secondConfidence: pip.secondConfidence,
        confidence: tile.confidence * pip.confidence,
      };
      debug = { cands: pip.cands, splitRow: pip.splitRow, tier: pip.tier, bar: pip.bar, bars: pip.bars, tileConf: tile.confidence };
      if (pip.bar.frac < BAR_MIN) {
        // No divider bar. With next to no pips it is not a face-up tile -- and a
        // phantom 0/0 would cost the player 40 points. With pips, the corners
        // are probably off: keep the read but make Review ask about it.
        if (pip.first + pip.second <= 1) continue;
        if (pip.bar.frac < BAR_NONE && pip.first + pip.second <= PHANTOM_MAX_PIPS) continue;
        predicted.confidence = Math.min(predicted.confidence, 0.5);
      }
      if (quadLooksOff(pip.bars)) predicted.confidence = Math.min(predicted.confidence, 0.5);
    }
    results.push({ bbox: tile.bbox, corners: tile.corners, predicted, debug });
  }
  return results;
}
