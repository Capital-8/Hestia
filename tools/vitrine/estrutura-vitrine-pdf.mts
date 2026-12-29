/**
 * Exporta cada prancha do modelo estrutural em PDF (mesmo caminho do app) e mede o tempo de montar o desenho de cada uma.
 *   npx vite-node tools/vitrine/estrutura-vitrine-pdf.mts -- [pasta-saida] [prefixo-do-numero]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { migrateProject, projectSheets } from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { pdfSheetOf } from '../../apps/web/src/editor/sheetImages.ts';

const args = process.argv.slice(2).filter((a) => a !== '--');
const saida = args[0] ?? `${process.env.HOME}/hestia-tools/estrutura-030/vitrine/pdf`;
const prefixo = args[1] ?? 'E-';
mkdirSync(saida, { recursive: true });
const p = migrateProject(JSON.parse(readFileSync(`${process.cwd()}/modelos/casa-vitrine-estrutural.hestia.json`, 'utf8')));
const linhas: string[] = [];
for (const s of projectSheets(p).filter((x) => x.number.startsWith(prefixo))) {
  const t0 = performance.now();
  const d1 = buildSheetDrawList(p, s.id, 'pt');
  const t1 = performance.now();
  const d2 = buildSheetDrawList(p, s.id, 'pt');
  const t2 = performance.now();
  if (!d1 || !d2) continue;
  writeFileSync(`${saida}/${s.number}.pdf`, exportSheetsPdf([pdfSheetOf(d1)], p.name));
  linhas.push(`${s.number}\t1ª ${(t1 - t0).toFixed(0)} ms\t2ª ${(t2 - t1).toFixed(0)} ms\t${s.viewports.length} vistas`);
}
console.log(linhas.join('\n'));
