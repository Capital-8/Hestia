import { Box3, Group } from 'three';
import { describe, expect, it } from 'vitest';
import { liberarAuxiliarLuz, montarAuxiliarLuz, segmentosDoAuxiliar, type DadosAuxiliarLuz } from './auxiliarLuz.ts';

/** Caixa do grupo depois de atualizar as matrizes (metros). */
function caixa(grupo: Group): Box3 {
  grupo.updateMatrixWorld(true);
  return new Box3().setFromObject(grupo);
}

const spot = (): DadosAuxiliarLuz => ({
  tipo: 'spot',
  posicao: [0, 0, 0],
  direcao: { x: 0, y: 0, z: -1 },
  alcanceM: 2,
  conesGraus: { interno: 15, externo: 30 },
});

describe('auxiliar 3D da fonte de luz', () => {
  it('spot 15°/30° com alcance 2 m: cone externo de raio tan(15°)·2 = 0,535898 m', () => {
    const grupo = montarAuxiliarLuz(spot());
    const b = caixa(grupo);
    // Feixe para −Z: o ápice fica em z = 0 e a base em z = −2.
    expect(b.min.z).toBeCloseTo(-2, 6);
    expect(b.max.z).toBeCloseTo(0, 6);
    expect(b.max.x).toBeCloseTo(0.5358983849, 6);
    expect(b.min.x).toBeCloseTo(-0.5358983849, 6);
    liberarAuxiliarLuz(grupo);
  });

  it('gera 48 segmentos de anel + 4 geratrizes em cada cone (externo e interno)', () => {
    const { externos, internos } = segmentosDoAuxiliar(spot());
    expect(externos).toHaveLength(52);
    expect(internos).toHaveLength(52);
  });

  it('área retangular 600 × 300 mm fica no plano da fonte', () => {
    const grupo = montarAuxiliarLuz({
      tipo: 'area',
      posicao: [0.5, 0.25, 1],
      direcao: { x: 0, y: 0, z: -1 },
      alcanceM: 1.5,
      forma: 'retangulo',
      tamanhoMm: { largura: 600, altura: 300 },
    });
    const b = caixa(grupo);
    expect(b.min.x).toBeCloseTo(0.2, 6);
    expect(b.max.x).toBeCloseTo(0.8, 6);
    expect(b.min.y).toBeCloseTo(0.1, 6);
    expect(b.max.y).toBeCloseTo(0.4, 6);
    // O eixo do auxiliar desce 1,5 m a partir da altura 1 m; a cruz da origem sobe 30 mm.
    expect(b.min.z).toBeCloseTo(-0.5, 6);
    expect(b.max.z).toBeCloseTo(1.03, 6);
    liberarAuxiliarLuz(grupo);
  });

  it('pontual com raio de 40 mm mostra a esfera do raio', () => {
    const grupo = montarAuxiliarLuz({
      tipo: 'pontual',
      posicao: [0, 0, 0],
      direcao: { x: 0, y: 0, z: -1 },
      alcanceM: 1,
      forma: 'esfera',
      tamanhoMm: { largura: 80, raio: 40 },
    });
    const b = caixa(grupo);
    expect(b.max.x).toBeCloseTo(0.04, 6);
    expect(b.min.x).toBeCloseTo(-0.04, 6);
    liberarAuxiliarLuz(grupo);
  });

  it('posição e direção são aplicadas e a montagem é determinística', () => {
    const dados: DadosAuxiliarLuz = { ...spot(), posicao: [1, 2, 3], direcao: { x: 0, y: 1, z: 0 } };
    const a = montarAuxiliarLuz(dados);
    const b = montarAuxiliarLuz(dados);
    const ca = caixa(a);
    const cb = caixa(b);
    expect(ca.min.toArray()).toEqual(cb.min.toArray());
    expect(ca.max.toArray()).toEqual(cb.max.toArray());
    expect(a.position.toArray()).toEqual([1, 2, 3]);
    // Eixo +Y: a base do cone fica 2 m à frente da posição y = 2, com a mesma abertura em X e Z.
    expect(ca.max.y).toBeCloseTo(4, 6);
    expect(ca.min.y).toBeCloseTo(2, 6);
    expect(ca.max.x).toBeCloseTo(1.5358983849, 6);
    liberarAuxiliarLuz(a);
    liberarAuxiliarLuz(b);
  });
});
