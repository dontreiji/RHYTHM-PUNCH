import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const html = readFileSync('index.html', 'utf8');
const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
if (!match) throw new Error('Inline game module was not found in index.html');
const ids = new Set([...html.matchAll(/\\bid=["']([^"']+)["']/g)].map(match => match[1]));
const referenced = [...match[1].matchAll(/\\$\\(['"]([^'"]+)['"]\\)/g)].map(match => match[1]);
const missing = [...new Set(referenced.filter(id => !ids.has(id)))];
if (missing.length) throw new Error('Missing DOM element IDs: ' + missing.join(', '));
const temp = join(tmpdir(), 'rhythm-punch-inline-check.mjs');
writeFileSync(temp, match[1]);
try {
  for (const file of ['music-player.js', temp]) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (result.status !== 0) {
      process.stderr.write(result.stderr || result.stdout);
      process.exit(result.status || 1);
    }
    console.log('Syntax OK:', file);
  }
} finally { try { unlinkSync(temp); } catch {} }
