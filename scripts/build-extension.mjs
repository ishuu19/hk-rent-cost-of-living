// Packages extension/ into out/hk-home-finder-extension.zip with your server, collect key and bypass secret filled in.
// Usage: node --env-file=.env scripts/build-extension.mjs
import fs from 'node:fs';
import { execSync } from 'node:child_process';
const dir = 'out/extension';
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync('extension')) fs.copyFileSync(`extension/${f}`, `${dir}/${f}`);
const d = fs.readFileSync(`${dir}/defaults.js`, 'utf8')
  .replace('__SERVER__', process.env.APP_URL || 'https://hk-home-finder-ishuu19s-projects.vercel.app')
  .replace('__INGEST_KEY__', process.env.INGEST_KEY || '').replace('__BYPASS__', process.env.VERCEL_BYPASS || '');
fs.writeFileSync(`${dir}/defaults.js`, d);
fs.rmSync('out/hk-home-finder-extension.zip', { force: true });
execSync('cd out/extension && zip -qr ../hk-home-finder-extension.zip .');
console.log('built out/hk-home-finder-extension.zip');
