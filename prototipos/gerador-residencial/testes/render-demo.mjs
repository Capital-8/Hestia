import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { planta, elevacao } from '../src/render/svg.js';

const aqui = dirname(fileURLToPath(import.meta.url));
const arq = process.argv[2] || join(aqui, '../contratos/exemplos/layout.casa-pequena.json');
const layout = JSON.parse(readFileSync(arq, 'utf8'));
const out = join(aqui, 'out');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, '.gitignore'), '*\n');
writeFileSync(join(out, 'planta.svg'), planta(layout, 0));
for (const f of ['N', 'S', 'L', 'O']) writeFileSync(join(out, `elevacao-${f}.svg`), elevacao(layout, f));
console.log('SVGs em', out);
