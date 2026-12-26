/**
 * Conferência de aceite da elétrica de um modelo (só leitura): lugar, ligação, fios e peça contra peça.
 *   npx vite-node tools/vitrine/eletrica-aceite.mts -- <modelo> [modelo-de-referência-dos-fios] [saida.json]
 * Pilares e vigas vêm de modelos/casa-vitrine-estrutural.hestia.json.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { migrateProject, type Project } from '../../packages/model/src/index.ts';
import { conferirEletrica, fiosPorPercurso, pecasDeConduto } from '../../packages/tools/src/conferirEletrica.ts';

const [modelo, referencia, saida] = process.argv.slice(2).filter((a) => !a.endsWith('.mts') && a !== '--');
if (!modelo) throw new Error('uso: npx vite-node tools/vitrine/eletrica-aceite.mts -- <modelo> [referencia] [saida.json]');
const ler = (f: string): Project => migrateProject(JSON.parse(readFileSync(f, 'utf8')));
const p = ler(modelo);
const falhas = conferirEletrica(p, ler('modelos/casa-vitrine-estrutural.hestia.json'));
const porMotivo: Record<string, number> = {};
for (const f of falhas) porMotivo[f.motivo] = (porMotivo[f.motivo] ?? 0) + 1;
let fios: string[] = [];
if (referencia) {
  const antes = fiosPorPercurso(ler(referencia));
  const depois = fiosPorPercurso(p);
  fios = [...new Set([...antes.keys(), ...depois.keys()])].filter((k) => JSON.stringify(antes.get(k)) !== JSON.stringify(depois.get(k)))
    .map((k) => `${k}: antes ${JSON.stringify(antes.get(k))} depois ${JSON.stringify(depois.get(k))}`);
}
console.log(JSON.stringify({ pecas: pecasDeConduto(p).length, porMotivo, percursosComFiosDiferentes: fios.length }, null, 1));
if (saida) writeFileSync(saida, JSON.stringify({ falhas, fios }, null, 1));
