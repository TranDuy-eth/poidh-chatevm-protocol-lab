import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const chrome = process.env.BUREAU_CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(existsSync) || 'chromium';

const pixels = [];
for (let x = -175; x <= 175; x += 7) {
  for (let y = -152; y <= 152; y += 7) {
    const angle = Math.atan2(y, x);
    const r = Math.hypot(x * .8, y);
    const wave = 13 * Math.cos(angle * 3 + r / 28);
    const edge = Math.min(...[43, 66, 90, 115].map(ring => Math.abs(r + wave - ring)));
    const grain = Math.abs(x * 29 + y * 73 + x * y) % 23;
    if (edge >= 8 + grain / 9 || grain >= 20) continue;
    const size = grain % 4 === 0 ? 6 : 4;
    const opacity = ((1 - edge / 14) * (.65 + grain / 54)).toFixed(2);
    pixels.push(`<rect x="${x}" y="${y}" width="${size}" height="${size}" opacity="${opacity}"/>`);
  }
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <pattern id="dots" width="18" height="18" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="#a5b674" opacity=".35"/>
    </pattern>
    <radialGradient id="glow">
      <stop stop-color="#353c21"/><stop offset="1" stop-color="#181b14"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="#151713"/>
  <path d="M54 54H1146V576H54Z" fill="none" stroke="#424936"/>
  <path d="M54 78V54H78 M1122 54H1146V78 M54 552V576H78 M1122 576H1146V552" fill="none" stroke="#ddf665" stroke-width="2"/>
  <g fill="#ddf665" font-family="Consolas, monospace" font-size="23" font-weight="bold" letter-spacing="2">
    <text x="82" y="117">◆ poidh Base Bounty #1601</text>
    <text x="82" y="522" font-size="19">ChatEVM (Ethereum L1 · 200K Params)</text>
    <text x="1114" y="522" text-anchor="end" font-size="19">poidh v3</text>
  </g>
  <g font-family="Arial, sans-serif" font-size="84" font-weight="800" letter-spacing="-5" fill="#f1f2e8">
    <text x="78" y="242">The <tspan fill="#ddf665">200K</tspan>-</text>
    <text x="78" y="342">Parameter</text>
    <text x="78" y="442">Bounty Bureau<tspan fill="#ddf665">.</tspan></text>
  </g>
  <rect x="747" y="154" width="367" height="292" fill="url(#glow)" stroke="#424936"/>
  <rect x="747" y="154" width="367" height="292" fill="url(#dots)"/>
  <path d="M767 300H1094M931 174V426" stroke="#87915a" opacity=".35"/>
  <g transform="translate(931 300)" fill="#ddf665">${pixels.join('')}</g>
</svg>`;

const dir = mkdtempSync(join(tmpdir(), 'bounty-bureau-og-'));
const source = join(dir, 'card.html');
const output = fileURLToPath(new URL('../og-bounty-1601.png', import.meta.url));
const staged = join(dir, 'og.png');
try {
  writeFileSync(source, `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#151713}</style>${svg}`);
  const result = spawnSync(chrome, [
    '--headless', '--disable-gpu', '--disable-crash-reporter', '--no-first-run', '--no-default-browser-check',
    ...(process.env.BUREAU_CHROME_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
    `--user-data-dir=${join(dir, 'profile')}`, '--hide-scrollbars', '--force-device-scale-factor=1',
    '--window-size=1200,630', `--screenshot=${staged}`, pathToFileURL(source).href,
  ], { timeout: 25_000, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0 || !existsSync(staged)) throw new Error(result.error?.message || result.stderr || 'Chrome did not render the card.');
  const png = readFileSync(staged);
  if (png.readUInt32BE(16) !== 1200 || png.readUInt32BE(20) !== 630) throw new Error('Unexpected OG dimensions.');
  writeFileSync(output, png);
  console.log('Wrote og-bounty-1601.png (1200 × 630).');
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}
