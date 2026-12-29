// Regenera as folhas de instalações a partir de um modelo (sem as posições gravadas) e grava cada uma em PDF.
// Uso (da raiz do worktree): npx vite-node packages/tools/src/folhasInstalacoesPdf.mts -- <modelo.json> <pasta-saida> [prefixo] [idioma]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { migrateProject, projectSheets } from '../../model/src/index.ts';
import { buildSheetDrawList } from '../../render/src/index.ts';
import { exportSheetsPdf } from '../../io/src/index.ts';
import type { Lang } from '../../render/src/i18n.ts';
import { pdfSheetOf } from '../../../apps/web/src/editor/sheetImages.ts';
import { regerarFolhasDeInstalacoes } from '../../../apps/web/src/editor/sheetInsert.ts';

const [modelo, saida, prefixo = '', idioma = 'pt'] = process.argv.slice(2).filter((a) => a !== '--' && !a.endsWith('.mts'));
if (!modelo || !saida) {
  console.error('uso: npx vite-node packages/tools/src/folhasInstalacoesPdf.mts -- <modelo.json> <pasta-saida> [prefixo] [idioma]');
  process.exit(2);
}
mkdirSync(saida, { recursive: true });
const lang = idioma as Lang;
const base = migrateProject(JSON.parse(readFileSync(modelo, 'utf8')));
const p = regerarFolhasDeInstalacoes({ ...base, sheets: [] }, { ...(prefixo ? { prefixo } : {}), lang });
for (const s of projectSheets(p)) {
  const d = buildSheetDrawList(p, s.id, lang);
  if (!d) {
    console.log(s.number, s.name, 'SEM DESENHO');
    continue;
  }
  writeFileSync(`${saida}/${s.number}.pdf`, exportSheetsPdf([pdfSheetOf(d)], p.name, lang));
  console.log(s.number, s.name, 'ok');
}
