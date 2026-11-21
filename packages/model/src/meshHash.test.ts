import { describe, expect, it } from 'vitest';
import { meshHashOf } from './meshHash.ts';

/**
 * Vetor do contrato (`CONTRATO-CENA §5.1`), o mesmo de `render-core/tests/hash.rs`
 * (`TRIANGLE_HASH`): triângulo sem normais/UVs, um grupo de material `m_concreto`.
 */
const TRIANGULO = {
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
  indices: [0, 1, 2],
  groups: [{ start: 0, count: 3, materialId: 'm_concreto' }],
};
const TRIANGLE_HASH = 'blake3:5990ca1833d1e2e027785809a6830ce0203724a17f7467443640b83c698eafec';

describe('meshHashOf (HSM1 + BLAKE3)', () => {
  it('bate com o oráculo do render-core', () => {
    expect(meshHashOf(TRIANGULO)).toBe(TRIANGLE_HASH);
  });

  it('um único f32 alterado muda o hash', () => {
    const outro = { ...TRIANGULO, positions: [0, 0, 0, 1, 0, 0.000001, 0, 1, 0] };
    expect(meshHashOf(outro)).not.toBe(TRIANGLE_HASH);
  });

  it('material, normais e UVs entram no hash', () => {
    const comMaterial = { ...TRIANGULO, groups: [{ start: 0, count: 3, materialId: 'outro' }] };
    expect(meshHashOf(comMaterial)).not.toBe(TRIANGLE_HASH);
    const comNormais = { ...TRIANGULO, normals: [0, 0, 1, 0, 0, 1, 0, 0, 1] };
    expect(meshHashOf(comNormais)).not.toBe(TRIANGLE_HASH);
    const comUvs = { ...TRIANGULO, uvs: [0, 0, 1, 0, 0, 1] };
    expect(meshHashOf(comUvs)).not.toBe(TRIANGLE_HASH);
  });

  it('material ausente é o mesmo que string vazia (regra do Rust)', () => {
    const semMaterial = { ...TRIANGULO, groups: [{ start: 0, count: 3, materialId: null }] };
    const vazio = { ...TRIANGULO, groups: [{ start: 0, count: 3, materialId: '' }] };
    expect(meshHashOf(semMaterial)).toBe(meshHashOf(vazio));
  });

  it('formato do fio: prefixo blake3 e 64 hex', () => {
    expect(meshHashOf(TRIANGULO)).toMatch(/^blake3:[0-9a-f]{64}$/);
  });
});
