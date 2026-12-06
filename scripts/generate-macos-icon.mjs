import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

// Render each size from public/mark.svg's 256-unit viewBox with Inkscape.
// The tile occupies 824 px of the 1024 px macOS canvas.
const root = new URL('../', import.meta.url);
const markSize = 256;
const margin = markSize * 100 / 824;
const area = [-margin, -margin, markSize + margin, markSize + margin].join(':');

function chunk(type, data) {
  const header = Buffer.alloc(8);
  header.write(type, 0, 4, 'ascii');
  header.writeUInt32BE(header.length + data.length, 4);
  return Buffer.concat([header, data]);
}

const representations = [
  [16, ['icp4']], [32, ['icp5', 'ic11']], [64, ['icp6', 'ic12']], [128, ['ic07']],
  [256, ['ic08', 'ic13']], [512, ['ic09', 'ic14']], [1024, ['ic10']],
];
const entries = [];
for (const [size, types] of representations) {
  const args = [
    'public/mark.svg', `--export-area=${area}`, `--export-width=${size}`, `--export-height=${size}`,
    '--export-type=png', '--export-filename=-',
  ];
  const pixels = execFileSync('inkscape', args, { cwd: root });
  for (const type of types) entries.push(chunk(type, pixels));
  if (size === 1024) writeFileSync(new URL('desktop/Anycord-mac.png', root), pixels);
}
writeFileSync(new URL('desktop/Anycord.icns', root), chunk('icns', Buffer.concat(entries)));
