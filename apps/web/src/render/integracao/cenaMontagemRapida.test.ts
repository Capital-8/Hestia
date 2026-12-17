/**
 * Atalhos da montagem do nível (cache por componente, fusão de faixas por conteúdo, sem arestas) não podem mudar a cena:
 * os sólidos dos componentes de um projeto com cache quente são iguais aos de um projeto clonado (cache frio), e a extração
 * com `semArestas` dá as mesmas malhas que a montagem completa da vista.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrateProject, type Project } from '@hestia/model';
import { resolveLevelTs } from '@hestia/engine';
import { ModelScene } from '@hestia/render';
import { buildComponentSolids } from '../../../../../packages/render/src/model3d/componentSolids.ts';
import { CacheExtracaoCena } from '../../plugins/cacheExtracaoCena.ts';
import { contextoDeExtracao, extractElementMeshes } from '../../plugins/sceneExport.ts';
import { ExtratorDeGeometria } from './geometriaCena.ts';

const RAIZ = resolve(__dirname, '../../../../..');
let base: Project;

beforeAll(() => {
  base = migrateProject(JSON.parse(readFileSync(resolve(RAIZ, 'modelos/casa-vitrine.hestia.json'), 'utf8')));
});

describe('montagem rápida do nível igual à de sempre', () => {
  it('sólidos dos componentes: cache quente igual ao frio (projeto clonado)', () => {
    for (const lv of base.levels) {
      const quente1 = buildComponentSolids(base, lv.id);
      const quente2 = buildComponentSolids(base, lv.id);
      const frio = buildComponentSolids(structuredClone(base), lv.id);
      expect(JSON.stringify(quente2)).toBe(JSON.stringify(quente1));
      expect(JSON.stringify(frio)).toBe(JSON.stringify(quente1));
    }
  }, 120_000);

  it('extração sem arestas dá as mesmas malhas da montagem completa da vista', () => {
    const niveis = base.levels.map((l) => resolveLevelTs(base, l.id));
    const completa = new ModelScene({ moveis: { sincrono: true } });
    completa.update(base, niveis, { edges: true, shadows: true, dark: false });
    const { materialPrincipal, materiaisValidos } = contextoDeExtracao(base);
    const a = extractElementMeshes(completa.scene, (id) => materialPrincipal.get(id) ?? null, materiaisValidos, new CacheExtracaoCena());
    const b = new ExtratorDeGeometria().extrair(base, []);
    expect([...b.keys()].sort()).toEqual([...a.keys()].sort());
    const difs = [...a.keys()].filter((id) => JSON.stringify(a.get(id)) !== JSON.stringify(b.get(id)));
    expect(difs).toEqual([]);
    completa.dispose();
  }, 300_000);
});
