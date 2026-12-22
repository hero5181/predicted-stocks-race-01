// Sandbox entrypoint for predicted-stocks-race-01.
// The make.fun grader runs this offline; it only copies the bind receipt
// PREDICTED.json from the repository root to /output/PREDICTED.json.
// Live paper trading happens outside the sandbox in bot.mjs.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';

const candidates = ['/bot/PREDICTED.json', 'PREDICTED.json', './PREDICTED.json'];
const source = candidates.find((p) => existsSync(p));
if (!source) throw new Error('PREDICTED.json not found beside the entrypoint');
mkdirSync('/output', { recursive: true });
copyFileSync(source, '/output/PREDICTED.json');
console.log(`copied ${source} to /output/PREDICTED.json`);
