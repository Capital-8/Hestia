import { FAMILIA_ARMARIO, type FacePeca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDasPecas, type Malha } from './malha.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Ficha de texturas e materiais dos móveis (0.2.9): escala e rotação da textura por peça em metros reais, resolvidas na
 * peça e aplicadas à UV de caixa (sem distorcer). Valores literais, sem calcular pelo código testado.
 */

const base = (extra: Partial<PecaResolvida> = {}): PecaResolvida => ({
  id: 'p', nome: 'P', indice: 1, papel: 'painel', eixo: 'z', vazio: false, origem: [0, 0, 0], tamanho: [1, 0.5], espessura: 0.02,
  extensao: [1, 0.5, 0.02], contorno: null, material: 'comp_carvalho', fita: null, veio: null, grupo: null, chapa: null, usinagens: [], deAninhado: null,
  ...extra,
});

function faixaUvDaFace(m: Malha, face: FacePeca): { u: [number, number]; v: [number, number] } {
  const us: number[] = [];
  const vs: number[] = [];
  for (let t = 0; t < m.faceDoTriangulo!.length; t++) {
    if (m.faceDoTriangulo![t] !== face) continue;
    for (let k = 0; k < 3; k++) {
      const i = m.indices[t * 3 + k]!;
      us.push(m.uvs![i * 2]!);
      vs.push(m.uvs![i * 2 + 1]!);
    }
  }
  return { u: [Math.min(...us), Math.max(...us)], v: [Math.min(...vs), Math.max(...vs)] };
}

describe('escala e rotação da textura por peça', () => {
  it('a UV de caixa fica em metros no padrão e divide pela escala em metros reais', () => {
    const sem = faixaUvDaFace(malhaDasPecas([base()]).solidas, 'topo');
    expect(sem.u[0]).toBeCloseTo(0, 9);
    expect(sem.u[1]).toBeCloseTo(1, 9);
    expect(sem.v[0]).toBeCloseTo(0, 9);
    expect(sem.v[1]).toBeCloseTo(0.5, 9);

    const escalado = faixaUvDaFace(malhaDasPecas([base({ mapeamento: { escalaMetros: 0.5 } })]).solidas, 'topo');
    expect(escalado.u[0]).toBeCloseTo(0, 9);
    expect(escalado.u[1]).toBeCloseTo(2, 9);
    expect(escalado.v[0]).toBeCloseTo(0, 9);
    expect(escalado.v[1]).toBeCloseTo(1, 9);
  });

  it('rotação de 90° troca o veio (horizontal → vertical) sem alterar a proporção', () => {
    const girado = faixaUvDaFace(malhaDasPecas([base({ mapeamento: { escalaMetros: 0.5, rotacaoGraus: 90 } })]).solidas, 'topo');
    expect(girado.u[0]).toBeCloseTo(-1, 9);
    expect(girado.u[1]).toBeCloseTo(0, 9);
    expect(girado.v[0]).toBeCloseTo(0, 9);
    expect(girado.v[1]).toBeCloseTo(2, 9);
  });

  it('o resolvedor guarda escala/rotação válidas e descarta valores inválidos', () => {
    const f = structuredClone(FAMILIA_ARMARIO);
    f.pecas.find((p) => p.id === 'latE')!.mapeamento = { escalaMetros: 0.4, rotacaoGraus: 90 };
    const lat = resolverFamilia(f).pecas.find((p) => p.id === 'latE')!;
    expect(lat.mapeamento).toEqual({ escalaMetros: 0.4, rotacaoGraus: 90 });

    const invalida = structuredClone(FAMILIA_ARMARIO);
    invalida.pecas.find((p) => p.id === 'latE')!.mapeamento = { escalaMetros: -1, rotacaoGraus: Number.NaN };
    expect(resolverFamilia(invalida).pecas.find((p) => p.id === 'latE')?.mapeamento).toBeUndefined();
  });
});
