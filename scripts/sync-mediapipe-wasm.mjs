import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const sourceDir = path.join(projectRoot, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const targetDir = path.join(projectRoot, 'public', 'mediapipe', 'wasm');

if (!fs.existsSync(sourceDir)) {
  console.warn('[sync-mediapipe-wasm] Source directory not found:', sourceDir);
  process.exit(0);
}

fs.mkdirSync(targetDir, { recursive: true });

const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
let copied = 0;

for (const entry of entries) {
  if (!entry.isFile()) continue;
  const src = path.join(sourceDir, entry.name);
  const dst = path.join(targetDir, entry.name);
  fs.copyFileSync(src, dst);
  copied += 1;
}

console.log(`[sync-mediapipe-wasm] Synced ${copied} local MediaPipe WASM asset(s) to public/mediapipe/wasm`);
