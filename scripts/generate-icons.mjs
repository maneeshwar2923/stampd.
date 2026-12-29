/**
 * Generates multi-size Windows icon.ico, PNG app icons, favicons, and a visual preview sheet
 * from resources/icon.svg using Sharp (zero external image dependencies).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const svgPath = path.resolve('resources/icon.svg');
const svgBuf = await fs.readFile(svgPath);

// Generate standard PNG icons
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const pngBySize = new Map();
for (const size of sizes) {
  const buf = await sharp(svgBuf, { density: Math.max(72, Math.round((72 * size) / 128)) })
    .resize(size, size)
    .png()
    .toBuffer();
  pngBySize.set(size, buf);
}

await fs.writeFile(path.resolve('resources/icon.png'), pngBySize.get(512));
await fs.writeFile(path.resolve('resources/icon-1024.png'), pngBySize.get(1024));
await fs.mkdir(path.resolve('public'), { recursive: true });
await fs.writeFile(path.resolve('public/favicon-32.png'), pngBySize.get(32));

// Build multi-resolution Windows ICO (PNG-compressed entries supported by Windows Vista+)
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type 1 = ICO
header.writeUInt16LE(icoSizes.length, 4);

const dirEntries = [];
const imageBuffers = [];
let offset = 6 + icoSizes.length * 16;

for (const s of icoSizes) {
  const img = pngBySize.get(s);
  const entry = Buffer.alloc(16);
  entry.writeUInt8(s >= 256 ? 0 : s, 0); // width (0 = 256)
  entry.writeUInt8(s >= 256 ? 0 : s, 1); // height (0 = 256)
  entry.writeUInt8(0, 2); // palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(img.length, 8);
  entry.writeUInt32LE(offset, 12);
  dirEntries.push(entry);
  imageBuffers.push(img);
  offset += img.length;
}

const icoBuf = Buffer.concat([header, ...dirEntries, ...imageBuffers]);
await fs.writeFile(path.resolve('resources/icon.ico'), icoBuf);

// Render a crisp brand preview sheet for user verification
const sheetSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="460" viewBox="0 0 960 460">
  <rect width="960" height="460" fill="#101315"/>
  <!-- Left panel: Lukit Black workspace -->
  <rect x="24" y="24" width="444" height="412" rx="14" fill="#16191B" stroke="#2D353E"/>
  <text x="48" y="60" font-family="Montserrat, Arial, sans-serif" font-size="12" font-weight="600" fill="#748294" letter-spacing="1.4">DARK WORKSPACE</text>
  <rect x="330" y="42" width="110" height="22" rx="11" fill="#0055FF"/>
  <text x="385" y="57" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-size="10" font-weight="700" fill="#EEF4FD" letter-spacing="0.6">#0055FF</text>
  <text x="48" y="384" font-family="Clash Display, Montserrat, Arial, sans-serif" font-size="40" font-weight="600" fill="#EEF4FD" letter-spacing="-0.6">stampd<tspan fill="#FF6430">.</tspan></text>
  <text x="48" y="412" font-family="Montserrat, Arial, sans-serif" font-size="11" fill="#A8B5C6">Black #16191B · Blue #0055FF · Orange #FF6430 · Gray #EEF4FD</text>

  <!-- Right panel: Lukit Gray / light context -->
  <rect x="492" y="24" width="444" height="412" rx="14" fill="#EEF4FD" stroke="#CED9EA"/>
  <text x="516" y="60" font-family="Montserrat, Arial, sans-serif" font-size="12" font-weight="600" fill="#526072" letter-spacing="1.4">LIGHT / TASKBAR CONTEXT</text>
  <text x="516" y="384" font-family="Clash Display, Montserrat, Arial, sans-serif" font-size="40" font-weight="600" fill="#16191B" letter-spacing="-0.6">stampd<tspan fill="#FF6430">.</tspan></text>
  <text x="516" y="412" font-family="Montserrat, Arial, sans-serif" font-size="11" fill="#526072">Clash Display + Montserrat · 256 · 64 · 32 · 16 px</text>
</svg>`;

const previewBuf = await sharp(Buffer.from(sheetSvg, 'utf8'))
  .composite([
    { input: pngBySize.get(256), left: 48, top: 82 },
    { input: pngBySize.get(64), left: 326, top: 130 },
    { input: pngBySize.get(32), left: 326, top: 214 },
    { input: pngBySize.get(16), left: 326, top: 266 },
    { input: pngBySize.get(256), left: 516, top: 82 },
    { input: pngBySize.get(64), left: 794, top: 130 },
    { input: pngBySize.get(32), left: 794, top: 214 },
    { input: pngBySize.get(16), left: 794, top: 266 },
  ])
  .png()
  .toBuffer();

await fs.mkdir(path.resolve('test-results'), { recursive: true });
await fs.writeFile(path.resolve('test-results/stampd-logo-preview.png'), previewBuf);
console.log('Generated resources/icon.ico, resources/icon.png, public/favicon-32.png, and test-results/stampd-logo-preview.png');
