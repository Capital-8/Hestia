import {
  applyCommand as aplicar,
  createEmptyProject,
  FAMILIA_ARMARIO,
  type Command,
  type Component,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { buildComponentSolids, MATERIAIS_DE_COMPONENTE } from './componentSolids.ts';
import { geometriaDoLote } from './lotesMalha3d.ts';

/*
 * 0.2.9: material por face chega ao render. A malha exportada leva UV de caixa e um grupo de material por face; a cor
 * padrão (sem faces) continua idêntica à de antes.
 */

const ap = (p: Project, c: Command): Project => { const q = structuredClone(p); aplicar(q, c); return q; };

function projetoComFaces(): Project {
  const familia = structuredClone(FAMILIA_ARMARIO);
  const lat = familia.pecas.find((p) => p.id === 'latE')!;
  lat.faces = {
    esq: { material: 'comp_nogueira' },
    dir: { material: 'comp_sage' },
    topo: { material: 'comp_freijo', giro: 90 },
  };
  const p = ap(createEmptyProject('t'), { type: 'upsertFamily', family: familia });
  const c: Component = {
    id: 'c1', kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: p.levels[0]!.id,
    order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
  };
  const q = structuredClone(p);
  q.elements[c.id] = c;
  return q;
}

describe('material por face na malha exportada ao render', () => {
  it('gera lotes com o id do material da face e UV de caixa por vértice', () => {
    const p = projetoComFaces();
    const lotes = buildComponentSolids(p, p.levels[0]!.id);
    const ids = lotes.map((l) => l.materialId);
    expect(ids).toContain('comp_nogueira');
    expect(ids).toContain('comp_sage');
    expect(ids).toContain('comp_freijo');
    for (const lote of lotes) {
      expect(lote.uvs, lote.materialId).toBeDefined();
      expect(lote.uvs!, lote.materialId).toHaveLength((lote.positions.length / 3) * 2);
      expect(lote.uvs!.every((v) => Number.isFinite(v)), lote.materialId).toBe(true);
    }
  });

  it('a geometria do lote leva o atributo uv para o exportador de cena', () => {
    const p = projetoComFaces();
    const lote = buildComponentSolids(p, p.levels[0]!.id).find((l) => l.materialId === 'comp_nogueira')!;
    const g = geometriaDoLote(lote);
    expect(g.getAttribute('uv')?.count).toBe(g.getAttribute('position')?.count ?? -1);
    g.dispose();
  });

  it('sem faces o resultado continua com os mesmos materiais de antes', () => {
    const familia = structuredClone(FAMILIA_ARMARIO);
    const p0 = ap(createEmptyProject('t'), { type: 'upsertFamily', family: familia });
    const c: Component = {
      id: 'c1', kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: p0.levels[0]!.id,
      order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
    };
    const p = structuredClone(p0);
    p.elements[c.id] = c;
    const ids = buildComponentSolids(p, p.levels[0]!.id).map((l) => l.materialId);
    expect(ids).toEqual(['comp_corpo', 'comp_fundo', 'comp_porta', 'comp_rodape', 'comp_tampo']);
    expect(MATERIAIS_DE_COMPONENTE.comp_nogueira).toBeDefined();
  });
});
