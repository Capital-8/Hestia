import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migrateProject, projectSheets, type Project } from '@hestia/model';
import { armaduraDetailPartsOf } from '@hestia/render';

/** Nenhuma folha da casa-vitrine pode apontar para um detalhe de armadura que deixou de existir. */
const AVISO = 'Detalhe de armadura inexistente';

describe('pranchas da casa-vitrine: nenhuma vista de detalhe órfã', () => {
  for (const [arquivo, minimo] of [['casa-vitrine', 0], ['casa-vitrine-estrutural', 100]] as const) {
    it(arquivo, { timeout: 60_000 }, () => {
      const bruto = JSON.parse(readFileSync(new URL(`../../../../modelos/${arquivo}.hestia.json`, import.meta.url), 'utf8')) as { project?: Project };
      const p = migrateProject(bruto.project ?? bruto) as Project;
      const orfas: string[] = [];
      let vistas = 0;
      for (const folha of projectSheets(p)) {
        for (const vp of folha.viewports) {
          if (vp.view.kind !== 'armaduraDetail') continue;
          vistas += 1;
          if (armaduraDetailPartsOf(p, vp, 'pt').texts.some((t) => t.text === AVISO)) orfas.push(`${folha.number} ${JSON.stringify(vp.view)}`);
        }
      }
      expect(vistas).toBeGreaterThanOrEqual(minimo);
      expect(orfas).toEqual([]);
    });
  }
});
