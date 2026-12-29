import { describe, expect, it } from 'vitest';
import { hatchFamilies, materialEfetivo, materials, superficiePadraoDoMaterial } from './index.ts';

const angulo = (cos: number, sin: number): number => {
  const g = (Math.atan2(sin, cos) * 180) / Math.PI;
  return Math.round(((g % 360) + 360) % 360);
};

describe('padrões de piso vistos em planta', () => {
  it('cerâmica em grade: juntas ortogonais a 0°/90°, no tamanho da peça, sem malha a 45°/135°', () => {
    const m = materials('pt').find((x) => x.id === 'mat_ceramica')!;
    const r = superficiePadraoDoMaterial(m);
    expect(r).toEqual({ padrao: 'tileGrid', tamanho: { larguraM: 0.6, alturaM: 0.6 } });
    const fams = hatchFamilies(r.padrao, r.tamanho);
    expect(fams).toHaveLength(2);
    expect(fams.map((f) => angulo(f.cos, f.sin)).sort((a, b) => a - b)).toEqual([0, 90]);
    for (const f of fams) {
      expect(f.spacing).toBeCloseTo(0.6, 9);
      expect(f.period).toBe(0);
    }
  });

  it('porcelanato: grade ortogonal nas juntas do tamanho da peça, não tracejado diagonal de pedra', () => {
    const porId = new Map(materials('pt').map((m) => [m.id, m]));
    const r = superficiePadraoDoMaterial(porId.get('mat_porcelanato')!);
    expect(r.padrao).toBe('tileGrid');
    expect(r.padrao).not.toBe('stone');
    expect(r.tamanho).toEqual({ larguraM: 0.6, alturaM: 0.6 });
    const fams = hatchFamilies(r.padrao, r.tamanho);
    expect(fams.map((f) => angulo(f.cos, f.sin)).sort((a, b) => a - b)).toEqual([0, 90]);
    for (const f of fams) {
      expect(f.spacing).toBeCloseTo(0.6, 9);
      expect(f.period).toBe(0);
    }
    for (const id of ['mat_porcelanato_fachada', 'mat_ceramica_revestimento']) {
      expect(superficiePadraoDoMaterial(porId.get(id)!).padrao, id).toBe('tileGrid');
    }
  });

  it('deck e réguas de madeira: juntas de topo desencontradas por meia régua entre fiadas', () => {
    const m = materials('pt').find((x) => x.id === 'mat_madeira')!;
    const r = superficiePadraoDoMaterial(m);
    expect(r).toEqual({ padrao: 'planks', tamanho: { larguraM: 0.15, alturaM: 1.2 } });
    const fams = hatchFamilies(r.padrao, r.tamanho);
    expect(fams).toHaveLength(3);
    const horiz = fams.filter((f) => Math.abs(f.sin) < 1e-9);
    const vert = fams.filter((f) => Math.abs(f.cos) < 1e-9 && Math.abs(f.sin - 1) < 1e-9);
    expect(horiz).toHaveLength(1);
    expect(vert).toHaveLength(2);
    expect(horiz[0]!.spacing).toBeCloseTo(0.15, 9);
    expect(horiz[0]!.period).toBe(0);
    for (const f of vert) {
      expect(f.spacing).toBeCloseTo(1.2, 9);
      expect(f.period).toBeCloseTo(0.3, 9);
      expect(f.dashes).toHaveLength(2);
      expect(Math.abs(f.dashes[0]!)).toBeCloseTo(0.15, 9);
      expect(Math.abs(f.dashes[1]!)).toBeCloseTo(0.15, 9);
    }
    // As duas fiadas de juntas de topo diferem meia régua (0,6 m) na posição normal e uma largura (0,15 m) na fase.
    const a = vert[0]!;
    const b = vert[1]!;
    expect(Math.abs(a.s0 - b.s0)).toBeCloseTo(0.6, 9);
    expect(Math.abs(a.u0 - b.u0)).toBeCloseTo(0.15, 9);
    for (const id of ['mat_piso_madeira', 'mat_madeira_fachada', 'mat_cumaru', 'mat_piso_vinilico']) {
      const mat = materials('pt').find((x) => x.id === id)!;
      expect(superficiePadraoDoMaterial(mat).padrao, id).toBe('planks');
    }
  });

  it('material cortado não muda: fibrocimento e a hachura cruzada continuam a 45°/135°', () => {
    const m = materials('pt').find((x) => x.id === 'mat_fibrocimento')!;
    expect(materialEfetivo(m).corte.primeiroPlano.padrao).toBe('cross');
    const fams = hatchFamilies('cross');
    expect(fams).toHaveLength(2);
    expect(fams.map((f) => angulo(f.cos, f.sin)).sort((a, b) => a - b)).toEqual([45, 135]);
    expect(fams[0]!.spacing).toBeCloseTo(10 / 11, 4);
    expect(fams[0]!.dashes).toEqual([]);
  });
});
