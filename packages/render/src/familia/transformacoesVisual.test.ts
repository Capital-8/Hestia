import type { PecaResolvida } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { assinaturaGeometriaPeca } from './visualizadorPecas.ts';

/*
 * Deformadores e cópias de matriz/espelho mudam a malha sem mudar origem/tamanho. A assinatura do visualizador precisa
 * incluí-los, senão o 3D reaproveita a malha antiga ao mexer num parâmetro de deformação ou na distância da matriz.
 */

const peca = (extra: Partial<PecaResolvida> = {}): PecaResolvida => ({
  id: 'base',
  nome: 'Base',
  indice: 1,
  papel: 'estrutural',
  eixo: 'z',
  vazio: false,
  origem: [0, 0, 0],
  tamanho: [0.5, 0.7],
  espessura: 0.018,
  extensao: [0.5, 0.7, 0.018],
  contorno: null,
  material: 'mdf',
  fita: null,
  veio: null,
  grupo: null,
  chapa: null,
  usinagens: [],
  deAninhado: null,
  ...extra,
} as unknown as PecaResolvida);

describe('assinatura da geometria com transformações', () => {
  it('deformador novo ou alterado muda a assinatura', () => {
    const base = assinaturaGeometriaPeca(peca());
    const curvada = peca({ deformar: [{ tipo: 'curvar', eixo: 'z', para: 'x', angulo: Math.PI / 6 }] });
    const maisCurva = peca({ deformar: [{ tipo: 'curvar', eixo: 'z', para: 'x', angulo: Math.PI / 3 }] });
    expect(assinaturaGeometriaPeca(curvada)).not.toBe(base);
    expect(assinaturaGeometriaPeca(maisCurva)).not.toBe(assinaturaGeometriaPeca(curvada));
  });

  it('cópia de matriz ou espelho muda a assinatura mesmo com as mesmas medidas', () => {
    const base = assinaturaGeometriaPeca(peca());
    const copia = peca({ transformacao: { matriz: [1, 0, 0, 0.1, 0, 1, 0, 0, 0, 0, 1, 0], espelha: false } });
    const espelho = peca({ transformacao: { matriz: [-1, 0, 0, 0.5, 0, 1, 0, 0, 0, 0, 1, 0], espelha: true } });
    expect(assinaturaGeometriaPeca(copia)).not.toBe(base);
    expect(assinaturaGeometriaPeca(espelho)).not.toBe(assinaturaGeometriaPeca(copia));
  });
});
