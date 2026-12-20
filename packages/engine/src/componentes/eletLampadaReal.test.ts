import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia } from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';
import { resolverComponente } from './instancia.ts';
import { ligacoesDoComponenteNoMundo } from './ligacoesEncaixe.ts';

/*
 * Lâmpada avulsa (ficha elet-lampada) no motor: todos os 17 tipos resolvem sem erro, malha sólida estanque com volume
 * positivo, caixa do tamanho nominal (origem no centro da base em z = 0, eixo +Z até A) e a ligação `soquete` na base.
 * Também confere que o material do bulbo e o material emissivo vêm da biblioteca única e mudam com os parâmetros.
 */

const ID = 'fam_lampada';
const familia = (): Familia => {
  const f = familiaDaBiblioteca(ID);
  if (!f) throw new Error(`família ausente: ${ID}`);
  return f;
};

const volume = (positions: number[], indices: number[]): number => {
  let v = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!;
    const bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return v;
};

describe('lâmpada avulsa: malha, origem e ligação soquete', () => {
  for (const tipo of familia().tipos) {
    it(`${tipo.id}: resolve, malha estanque, caixa em z = 0..A e ligação soquete na base`, () => {
      const f = familia();
      const r = resolverFamilia(f, { tipoId: tipo.id });
      expect(r.erros, `${ID}/${tipo.id}`).toEqual([]);
      const corpos = r.corpos ?? [];
      expect(corpos.length).toBeGreaterThan(0);
      const m = malhaDosCorpos(corpos, { semCortes: true });
      expect(m.erros, `${ID}/${tipo.id}`).toEqual([]);
      expect(m.solidas.indices.length).toBeGreaterThan(0);
      expect(Math.abs(volume(m.solidas.positions, m.solidas.indices)), `${ID}/${tipo.id}`).toBeGreaterThan(1e-9);
      const caixa = r.caixaCorpos;
      expect(caixa, `${ID}/${tipo.id}`).not.toBeNull();
      const L = Number(r.env['L']) / 1000;
      const A = Number(r.env['A']) / 1000;
      const P = Number(r.env['P']) / 1000;
      const tol = 2e-3;
      expect(caixa!.min[2], `${ID}/${tipo.id}: base z`).toBeGreaterThanOrEqual(-tol);
      expect(caixa!.max[2], `${ID}/${tipo.id}: topo z`).toBeLessThanOrEqual(A + tol);
      expect(caixa!.min[2], `${ID}/${tipo.id}: base junto de z=0`).toBeCloseTo(0, 2);
      expect(caixa!.max[2], `${ID}/${tipo.id}: topo em A`).toBeCloseTo(A, 2);
      expect(caixa!.min[0], `${ID}/${tipo.id}: min x`).toBeGreaterThanOrEqual(-L / 2 - tol);
      expect(caixa!.max[0], `${ID}/${tipo.id}: max x`).toBeLessThanOrEqual(L / 2 + tol);
      expect(caixa!.min[1], `${ID}/${tipo.id}: min y`).toBeGreaterThanOrEqual(-P / 2 - tol);
      expect(caixa!.max[1], `${ID}/${tipo.id}: max y`).toBeLessThanOrEqual(P / 2 + tol);
      const lig = (r.ligacoes ?? []).find((l) => l.id === 'soquete');
      expect(lig, `${ID}/${tipo.id}: soquete`).toBeDefined();
      expect(lig!.posicao).toEqual([0, 0, 0]);
      expect(lig!.direcao[2]).toBeCloseTo(-1, 9);
      expect(lig!.diametro).toBeGreaterThan(0);
    });
  }

  it('cor do vidro e temperatura trocam os materiais resolvidos do bulbo e da parte emissiva', () => {
    const f = familia();
    const base = resolverFamilia(f, { tipoId: 'a60_led' });
    expect(base.erros).toEqual([]);
    expect((base.corpos ?? []).find((c) => c.id === 'a60_bulbo')?.material).toBe('comp_lampada_vidro_leitoso');
    expect((base.corpos ?? []).find((c) => c.id === 'a60_nucleo_3000')?.material).toBe('comp_lampada_acesa_3000');
    const frio = resolverFamilia(f, { tipoId: 'a60_led', valores: { temperaturaCor: 6500, corVidro: 'comp_lampada_vidro_fosco' } });
    expect(frio.erros).toEqual([]);
    expect((frio.corpos ?? []).find((c) => c.id === 'a60_bulbo')?.material).toBe('comp_lampada_vidro_fosco');
    expect((frio.corpos ?? []).find((c) => c.id === 'a60_nucleo_6500')?.material).toBe('comp_lampada_acesa_6500');
    expect((frio.corpos ?? []).some((c) => c.id === 'a60_nucleo_3000')).toBe(false);
  });

  it('ligação no mundo: pé da lâmpada na posição do componente, apontando para −Z', () => {
    const f = familia();
    const p = createEmptyProject('lampada-soquete');
    p.componentFamilies = { [ID]: f };
    const c: Component = {
      id: 'l1', kind: 'component', familyId: ID, typeId: 'a60_led', levelId: 'lv_0', order: 1,
      x: 2, y: 3, z: 1.5, rotation: 0, mirrored: false, mark: '',
    };
    p.elements.l1 = c;
    const lig = ligacoesDoComponenteNoMundo(resolverComponente(p, c), c).find((l) => l.id === 'soquete');
    expect(lig?.posicaoMundo).toEqual([2, 3, 1.5]);
    expect(lig?.direcaoMundo[2]).toBeCloseTo(-1, 9);
  });
});
