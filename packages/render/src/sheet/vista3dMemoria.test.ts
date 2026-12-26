import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, FAMILIA_ARMARIO, applyCommand, type Component, type Project, type SheetViewport } from '@hestia/model';
import { estatisticasVista3d, vista3dParts, zerarEstatisticasVista3d } from './vista3d.ts';

const vp = (): SheetViewport => ({
  id: 'v3',
  view: { kind: '3d' },
  at: { x: 20, y: 20 },
  size: { w: 180, h: 120 },
  scale: 100,
});

function projetoDuplicado(): Project {
  const p = createEmptyProject('memoria-vista3d');
  applyCommand(p, { type: 'upsertFamily', family: structuredClone(FAMILIA_ARMARIO) });
  const levelId = p.levels[0]!.id;
  for (const id of ['a', 'b']) {
    const c: Component = {
      id, kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId,
      order: id === 'a' ? 1 : 2, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id,
    };
    p.elements[id] = c;
  }
  return p;
}

describe('vista 3D vetorial em memória: arestas sem strings, buffers pré-dimensionados e cache de uma cena', () => {
  beforeEach(() => zerarEstatisticasVista3d());

  it('deduplica as arestas com tabela numérica, gera caminhos e reaproveita só a última cena', () => {
    const p = projetoDuplicado();
    const t0 = performance.now();
    const partes = vista3dParts(p, vp());
    const ms = performance.now() - t0;
    expect(partes.paths.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(5000);

    const s = estatisticasVista3d();
    expect(s.construcoes).toBe(1);
    expect(s.triangulos).toBeGreaterThan(0);
    // Duas instâncias no mesmo lugar: as arestas repetidas saem na deduplicação.
    expect(s.arestasEntrada).toBeGreaterThan(s.arestasSaida);
    // Buffers exatos em Float32Array/Uint32Array (9 posições e 3 índices de 4 bytes por triângulo; 6 floats por aresta).
    expect(s.bytesTriangulos).toBe(s.triangulos * 36);
    expect(s.bytesIndices).toBe(s.triangulos * 12);
    expect(s.bytesArestas).toBe(s.arestasSaida * 24);

    // Mesma referência de projeto não remonta a cena.
    vista3dParts(p, vp());
    expect(estatisticasVista3d().construcoes).toBe(1);

    // O cache vale pelo conteúdo: outro objeto de projeto com a mesma geometria não remonta.
    vista3dParts(projetoDuplicado(), vp());
    expect(estatisticasVista3d().construcoes).toBe(1);

    // Geometria nova substitui a cena anterior (uma só retida): pedir a antiga noutro tamanho volta a montar.
    const q = projetoDuplicado();
    q.elements.b = { ...(q.elements.b as Component), x: 3 };
    vista3dParts(q, vp());
    expect(estatisticasVista3d().construcoes).toBe(2);
    vista3dParts(p, { ...vp(), size: { w: 160, h: 100 } });
    expect(estatisticasVista3d().construcoes).toBe(3);
  }, 30_000);
});
