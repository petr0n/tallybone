// tests/accuracy/scan-page.mjs — the browser scanner, opened once, shared by the
// accuracy scripts. Runs scanner/index.js in a real Chromium page (same ONNX-WASM
// path as the app's upload flow). Needs a dev server:
//   pnpm exec vite --port 5199 --strictPort
// TILE_MODEL=/abs/tile.onnx scores a candidate tile model instead of the shipped one.
import { chromium } from '@playwright/test';

const BASE = process.env.BASE || 'http://localhost:5199';

// photoPath(basename) -> the file on disk; photos may live outside the Vite root.
export async function openScanner(photoPath) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text()); });
  await page.route('**/__photo/*', (route) => route.fulfill({ path: photoPath(decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop())) }));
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
  return {
    scan: (basename) => page.evaluate((u) => window.__scan(u), '/__photo/' + encodeURIComponent(basename)),
    close: () => browser.close(),
  };
}

export const centre = (cs) => ({ x: cs.reduce((s, p) => s + p.x, 0) / cs.length, y: cs.reduce((s, p) => s + p.y, 0) / cs.length });
export const inQuad = (pt, q) => { // point in convex quad, either winding
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const c = (b.x - a.x) * (pt.y - a.y) - (b.y - a.y) * (pt.x - a.x);
    if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); }
  }
  return true;
};
export const key = (a, b) => (a <= b ? `${a}-${b}` : `${b}-${a}`);
// Halves read right, 0–2, whichever way round the tile was read.
export const halvesRight = (p, t) => Math.max((p[0] === t[0]) + (p[1] === t[1]), (p[0] === t[1]) + (p[1] === t[0]));
