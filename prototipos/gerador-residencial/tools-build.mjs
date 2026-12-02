// Empacota app/main.js + app/index.html em dist/hestia-gerador.html (arquivo único).
// Uso: node tools-build.mjs   (requer `esbuild` instalado: npm i -D esbuild)
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const raiz = path.dirname(fileURLToPath(import.meta.url));
const r = await build({
  entryPoints: [path.join(raiz, 'app/main.js')], bundle: true, write: false, format: 'iife',
  minify: true, target: 'es2020', loader: { '.json': 'json' }, legalComments: 'none',
});
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync(path.join(raiz, 'app/index.html'), 'utf8');
mkdirSync(path.join(raiz, 'dist'), { recursive: true });
const saida = path.join(raiz, 'dist/hestia-gerador.html');
writeFileSync(saida, html + `\n<script>${js}</script>\n`);
console.log('ok', saida, (html.length + js.length) / 1024 | 0, 'KB');
