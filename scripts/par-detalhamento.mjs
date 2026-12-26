/* global process, console */
// Compõe um par lado a lado (desenho do gerador x foto de referência), na mesma altura, em PNG.
//   node scripts/par-detalhamento.mjs <meu.png> <referencia.png> <saida.png> [rótulo-meu] [rótulo-ref]
// As imagens vão embutidas em base64 num SVG, convertido com o Chrome instalado (como tools/vitrine/svg-png.mjs).
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [meu, ref, saida, rotMeu = 'GERADOR', rotRef = 'REFERÊNCIA'] = process.argv.slice(2);
const dim = (f) => {
  const b = readFileSync(f);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), b64: b.toString('base64') };
};
const a = dim(meu);
const b = dim(ref);
const H = 900;
const wa = Math.round((a.w * H) / a.h);
const wb = Math.round((b.w * H) / b.h);
const BARRA = 44;
const W = wa + wb + 12;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + BARRA}">
<rect width="${W}" height="${H + BARRA}" fill="#fff"/>
<rect width="${wa}" height="${BARRA}" fill="#1f3a5f"/><text x="12" y="30" font-size="24" font-weight="bold" fill="#fff" font-family="Arial, sans-serif">${rotMeu}</text>
<rect x="${wa + 12}" width="${wb}" height="${BARRA}" fill="#15803d"/><text x="${wa + 24}" y="30" font-size="24" font-weight="bold" fill="#fff" font-family="Arial, sans-serif">${rotRef}</text>
<image x="0" y="${BARRA}" width="${wa}" height="${H}" href="data:image/png;base64,${a.b64}"/>
<image x="${wa + 12}" y="${BARRA}" width="${wb}" height="${H}" href="data:image/png;base64,${b.b64}"/>
</svg>`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-gpu'] });
try {
  const page = await browser.newPage({ viewport: { width: W, height: H + BARRA } });
  await page.setContent(`<!doctype html><html><body style="margin:0">${svg}</body></html>`);
  await page.locator('svg').first().screenshot({ path: saida });
  writeFileSync(saida.replace(/\.png$/, '.svg'), svg);
  console.log(saida);
} finally {
  await browser.close();
}
