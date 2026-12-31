// Serve MediaPipe's runtime from this site, so the camera page needs no third-party host.
// Only the body and hand trackers' files: the package's mask tracker is not used here.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
const from = 'node_modules/@mediapipe/tasks-vision/wasm';
rmSync('public/wasm', { recursive: true, force: true });
mkdirSync('public/wasm', { recursive: true });
for (const f of readdirSync(from)) if (f.startsWith('vision_wasm_')) cpSync(`${from}/${f}`, `public/wasm/${f}`);
