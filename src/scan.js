// Thin wrapper around scanner/index.js: points init() at the app's static
// model assets.
import { init } from '../scanner/index.js';
export { scanImage } from '../scanner/index.js';

export async function initScanner() {
  // BASE_URL (Vite env, always trailing-slash) rather than a hardcoded
  // absolute path -- GitHub Pages serves this app from a /<repo>/ subpath,
  // not root, so an absolute '/models/...' URL 404s there.
  const base = import.meta.env.BASE_URL;
  await init({
    tileModelUrl: `${base}models/tile.onnx`,
    pipModelUrl: `${base}models/pip.onnx`,
  });
}
