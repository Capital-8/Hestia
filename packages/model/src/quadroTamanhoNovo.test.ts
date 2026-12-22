/** Quadro salvo sem L/A próprios adota a caixa atual, levando trilhos, barramentos e módulos. */
import { describe, expect, it } from 'vitest';
import {
  barramentosPadraoLegado,
  barramentosPadraoNovosDoQuadro,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  migrateProject,
  normalizarInteriorDosQuadros,
  trilhosDistribuidosDoQuadro,
  vistaDoInteriorQuadro,
  type Component,
  type ModuloQuadro,
  type Project,
} from './index.ts';

// [módulos, L e A antigos, fileiras e posições antigas, L e A novos, fileiras e posições novas]
const CASOS = [
  [12, 275, 210, 1, 12, 346, 286, 1, 12],
  [24, 330, 360, 2, 12, 346, 436, 2, 12],
  [36, 330, 460, 3, 12, 454, 436, 2, 18],
  [54, 380, 460, 3, 18, 454, 626, 3, 18],
] as const;

const modulo = (id: string, trilho: number, slot: number, polos = 1): ModuloQuadro =>
  ({ id, tipo: polos === 1 ? '1P' : '3P', polos, corrente: 16, trilho, slot }) as ModuloQuadro;

function abrir(din: number, extra: Partial<Component>, values: Component['values'] = {}): { p: Project; c: Component } {
  const p = createEmptyProject('quadro');
  p.componentFamilies = { [ID_QUADRO_ELETRICO]: structuredClone(FAMILIA_QUADRO_ELETRICO) };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: din, ...values }, ...extra,
  } as Component;
  const migrado = migrateProject(JSON.parse(JSON.stringify(p)));
  return { p: migrado, c: migrado.elements.qd as Component };
}

describe.each(CASOS)('quadro antigo de %i módulos', (din, L0, A0, n0, pos0, L, A, n, pos) => {
  const anterior = { L: L0, A: A0, modulosDIN: din, trilhos: n0, posicoesPorTrilho: pos0 };
  const trilhos = trilhosDistribuidosDoQuadro(anterior);
  // Último módulo (3 polos) no fim da última fileira: o quadro está cheio até a ponta.
  const modulos = [modulo('a', 1, 0), modulo('b', 1, 1), modulo('z', n0, pos0 - 3, 3)];

  it.each([
    ['padrão antigo', barramentosPadraoLegado(anterior, n0)],
    ['par na base', barramentosPadraoNovosDoQuadro({ L: L0, A: A0 })],
    ['sem lista', undefined],
  ])('adota a caixa atual com trilhos, barramentos (%s) e módulos', (_nome, barras) => {
    const { p, c } = abrir(din, { trilhosQuadro: trilhos, modulos, ...(barras ? { barramentosQuadro: barras } : {}) });
    const dim = dimensoesBasicasDoQuadro(p, c);
    expect([dim.L, dim.A, dim.trilhos, dim.posicoesPorTrilho]).toEqual([L, A, n, pos]);
    expect(c.values?.L).toBeUndefined();
    expect(c.trilhosQuadro).toEqual(trilhosDistribuidosDoQuadro(dim));
    expect(c.barramentosQuadro).toEqual(barramentosPadraoNovosDoQuadro(dim));
    const vista = vistaDoInteriorQuadro(p, c);
    expect(vista.modulos.map((m) => m.moduloId)).toEqual(['a', 'b', 'z']);
    for (const m of vista.modulos) {
      const t = c.trilhosQuadro![m.trilho - 1]!;
      expect(m.zCentroMm).toBeCloseTo(t.z, 6);
      expect(m.slot + m.larguraMm / 18).toBeLessThanOrEqual(t.comprimentoModulos);
    }
    expect(normalizarInteriorDosQuadros(p)).toBe(p);
  });

  it('com L/A do usuário, nada muda de lugar', () => {
    const barras = barramentosPadraoLegado(anterior, n0);
    const { c } = abrir(din, { trilhosQuadro: trilhos, modulos, barramentosQuadro: barras }, { L: L0, A: A0 });
    expect(c.trilhosQuadro).toEqual(trilhos);
    expect(c.barramentosQuadro).toEqual(barras);
    expect(c.modulos!.map((m) => [m.trilho, m.slot])).toEqual(modulos.map((m) => [m.trilho, m.slot]));
  });
});

describe('36 módulos: três fileiras de 12 viram duas de 18', () => {
  const anterior = { L: 330, A: 460, modulosDIN: 36, trilhos: 3, posicoesPorTrilho: 12 };
  const trilhos = trilhosDistribuidosDoQuadro(anterior);

  it('módulos mantêm a ordem e o pente acompanha', () => {
    const modulos = [modulo('a', 1, 0), modulo('b', 2, 4, 3), modulo('z', 3, 11)];
    const { c } = abrir(36, { trilhosQuadro: trilhos, modulos, pentesQuadro: [{ trilho: 2, inicio: 4, comprimento: 3 }] });
    // 12 + 4 = posição 16: os 3 polos não cabem no fim da primeira fileira e descem.
    expect(c.modulos!.map((m) => [m.id, m.trilho, m.slot])).toEqual([['a', 1, 0], ['b', 2, 0], ['z', 2, 17]]);
    expect(c.pentesQuadro).toEqual([{ trilho: 2, inicio: 0, comprimento: 3 }]);
  });

  it('trilho ajustado à mão é só recentralizado', () => {
    const custom = trilhos.map((t) => (t.id === 't2' ? { ...t, z: 240 } : t));
    const { p, c } = abrir(36, { trilhosQuadro: custom, modulos: [modulo('b', 3, 2)] });
    expect(c.trilhosQuadro!.map((t) => [t.z, t.recuoEsquerdo])).toEqual([[368, 119], [228, 119], [82, 119]]);
    expect(c.modulos![0]).toMatchObject({ trilho: 3, slot: 2 });
    expect(normalizarInteriorDosQuadros(p)).toBe(p);
  });
});
