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
import { definirInstanciasComponentes } from './componentesLocais.ts';

function bboxTransformada(
  positions: readonly number[],
  m: readonly number[],
): [number, number, number, number, number, number] {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    const wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
    const wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
    const wz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wz < minZ) minZ = wz;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
    if (wz > maxZ) maxZ = wz;
  }
  return [minX, minY, minZ, maxX, maxY, maxZ];
}
const IDENTIDADE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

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

    // 1) Sem instâncias locais: igualdade bit a bit em TODAS as entidades.
    definirInstanciasComponentes(false);
    const bMundo = new ExtratorDeGeometria().extrair(base, []);
    expect([...bMundo.keys()].sort()).toEqual([...a.keys()].sort());
    expect([...a.keys()].filter((id) => JSON.stringify(a.get(id)) !== JSON.stringify(bMundo.get(id)))).toEqual([]);

    // 2) Com instâncias locais (Bloco 2): não-componentes bit a bit; componentes com mesmos grupos/índices e bbox <= 0,01 mm.
    definirInstanciasComponentes(true);
    const extInst = new ExtratorDeGeometria();
    const bInst = extInst.extrair(base, []);
    expect([...bInst.keys()].sort()).toEqual([...a.keys()].sort());
    for (const id of a.keys()) {
      const ma = a.get(id)!;
      const mb = bInst.get(id)!;
      const xf = extInst.ultimosTransforms.get(id);
      if (!xf) {
        expect(JSON.stringify(mb)).toBe(JSON.stringify(ma));
      } else {
        expect(mb.indexCount).toBe(ma.indexCount);
        const ga = ma.groups.map((g) => `${g.materialId}:${g.count}`).sort();
        const gb = mb.groups.map((g) => `${g.materialId}:${g.count}`).sort();
        expect(gb).toEqual(ga);
        const ba = bboxTransformada(ma.positions, IDENTIDADE);
        const bb = bboxTransformada(mb.positions, xf);
        for (let k = 0; k < 6; k++) {
          expect(Math.abs(bb[k]! - ba[k]!)).toBeLessThanOrEqual(1e-5);
        }
      }
    }
    extInst.limpar();
    completa.dispose();
  }, 300_000);
});
