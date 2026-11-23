/** W9: instâncias do mesmo bloco só levam os arrays na primeira entidade. */
import { describe, expect, it } from 'vitest';
import type { SceneEntity, SceneMesh } from '@hestia/plugin-api';
import { compartilharMalhasRepetidas } from './malhasCompartilhadas.ts';

const malha = (hash: string): SceneMesh => ({
  vertexCount: 3,
  indexCount: 3,
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
  indices: [0, 1, 2],
  groups: [{ start: 0, count: 3, materialId: 'm' }],
  hash,
});
const entidade = (id: string, mesh: SceneMesh | null): SceneEntity => ({ id, kind: 'furniture', transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], mesh, visible: true });

describe('compartilharMalhasRepetidas', () => {
  it('só a primeira entidade de cada hash leva os arrays; as outras vão com o hash e shared', () => {
    const a = malha('blake3:aa');
    const entidades = [entidade('e1', a), entidade('e2', a), entidade('e3', malha('blake3:bb')), entidade('e4', a), entidade('e5', null)];
    const out = compartilharMalhasRepetidas(entidades);
    expect(out[0]!.mesh).toBe(a);
    expect(out[1]!.mesh).toEqual({ vertexCount: 3, indexCount: 3, positions: [], indices: [], groups: [{ start: 0, count: 3, materialId: 'm' }], hash: 'blake3:aa', shared: true });
    expect(out[2]!.mesh!.positions).toHaveLength(9);
    expect(out[3]!.mesh!.shared).toBe(true);
    expect(out[4]!.mesh).toBeNull();
    // a entrada não é alterada
    expect(entidades[1]!.mesh).toBe(a);
  });
  it('sem repetição devolve a mesma lista', () => {
    const entidades = [entidade('e1', malha('blake3:aa')), entidade('e2', malha('blake3:bb'))];
    expect(compartilharMalhasRepetidas(entidades)).toBe(entidades);
  });
});
