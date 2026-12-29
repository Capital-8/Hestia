import { describe, expect, it } from 'vitest';
import { DESENHOS_ELETRICOS_PADRAO } from './conjuntoEletricoPadrao.ts';
import { normalizarDesenho, varianteDeTipo } from './conjuntosSimbolos.ts';
import type { DesenhoSimbolo, PrimitivoDesenhoSimbolo } from './conjuntosSimbolos.ts';

const esperado: Array<{ chave: string; largura: number; altura: number; ancora: 'centro' | 'fundo-centro' }> = [
  { chave: 'fam_caixa_4x2', largura: 3, altura: 1.5, ancora: 'centro' },
  { chave: 'fam_luz_spot_embutir', largura: 3, altura: 3, ancora: 'centro' },
  { chave: 'fam_luz_plafon', largura: 8, altura: 8, ancora: 'centro' },
  { chave: 'fam_luz_piso', largura: 7, altura: 7, ancora: 'centro' },
  { chave: 'fam_ponto_dados', largura: 2.72, altura: 3.24, ancora: 'fundo-centro' },
  { chave: 'fam_ponto_telefone', largura: 2.8, altura: 3.2, ancora: 'fundo-centro' },
  { chave: 'fam_inc_extintor_pqs', largura: 4.6, altura: 4.6, ancora: 'centro' },
  { chave: 'fam_inc_extintor_co2', largura: 4.6, altura: 4.6, ancora: 'centro' },
  { chave: 'fam_inc_extintor_agua', largura: 4.6, altura: 4.6, ancora: 'centro' },
  { chave: 'fam_inc_hidrante_abrigo', largura: 12, altura: 3.4, ancora: 'centro' },
  { chave: 'fam_inc_hidrante_mangotinho', largura: 10, altura: 5, ancora: 'centro' },
  { chave: 'fam_inc_hidrante_recalque', largura: 8, altura: 6, ancora: 'centro' },
  { chave: 'fam_inc_detector_fumaca', largura: 3.2, altura: 3.2, ancora: 'centro' },
  { chave: 'fam_inc_detector_temperatura', largura: 3.2, altura: 3.2, ancora: 'centro' },
  { chave: 'fam_inc_acionador_manual', largura: 2.8, altura: 2.8, ancora: 'centro' },
  { chave: 'fam_inc_avisador_sonoro', largura: 2.8, altura: 2, ancora: 'centro' },
  { chave: 'fam_inc_central_alarme', largura: 6, altura: 2, ancora: 'centro' },
  { chave: 'fam_inc_bloco_emergencia', largura: 6, altura: 2, ancora: 'centro' },
  { chave: 'fam_inc_suporte_extintor', largura: 6, altura: 5, ancora: 'centro' },
  { chave: 'fam_inc_suporte_extintor#parede', largura: 6, altura: 5, ancora: 'centro' },
  { chave: 'fam_inc_suporte_extintor#piso', largura: 6, altura: 7, ancora: 'centro' },
];

type P = [number, number];

function pontosDoPrimitivo(p: PrimitivoDesenhoSimbolo): P[] {
  switch (p.tipo) {
    case 'linha': return [p.de, p.ate];
    case 'arco': return [[p.centro[0] - p.raio, p.centro[1] - p.raio], [p.centro[0] + p.raio, p.centro[1] + p.raio]];
    case 'texto': return [p.posicao];
    case 'preenchimento': return p.pontos;
    case 'elipse': return [[p.centro[0] - p.raioX, p.centro[1] - p.raioY], [p.centro[0] + p.raioX, p.centro[1] + p.raioY]];
    case 'poligono': return p.pontos;
    case 'hachura': return p.pontos;
    default: return [];
  }
}

function caixaEmPapel(d: DesenhoSimbolo): { largura: number; altura: number } {
  const pts = d.primitivos.flatMap(pontosDoPrimitivo);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { largura: Math.max(...xs) - Math.min(...xs), altura: Math.max(...ys) - Math.min(...ys) };
}

describe('desenhos de papel dos símbolos elétricos e do preventivo', () => {
  for (const item of esperado) {
    it(`${item.chave}: tamanho literal em mm de papel (${item.largura} × ${item.altura}) e âncora`, () => {
      const d = DESENHOS_ELETRICOS_PADRAO[item.chave];
      expect(d, item.chave).toBeDefined();
      expect(d!.vistas).toEqual(['planta']);
      expect(d!.plano).toBe('xy');
      expect(d!.substituiGeometria).toBe(true);
      expect(d!.ancora).toBe(item.ancora);
      const caixa = caixaEmPapel(d!);
      expect(caixa.largura).toBeCloseTo(item.largura, 6);
      expect(caixa.altura).toBeCloseTo(item.altura, 6);
      expect(normalizarDesenho(d, item.chave)).toEqual(d);
    });
  }

  it('contorno com borda e sem preenchimento sobrevive à normalização e à exportação', () => {
    const d: DesenhoSimbolo = {
      id: 'desenho_x', nome: 'X', vistas: ['planta'], plano: 'xy', ancora: 'centro',
      primitivos: [
        { tipo: 'preenchimento', pontos: [[-1, -1], [1, -1], [1, 1], [-1, 1]], borda: true, preenchimento: false },
        { tipo: 'texto', posicao: [0, 0], texto: 'X', altura: 1.8 },
      ],
    };
    expect(normalizarDesenho(d, 'fam_x')).toEqual(d);
    // O preenchimento cheio antigo continua com o mesmo objeto normalizado (sem os campos novos).
    expect(normalizarDesenho({ ...d, primitivos: [{ tipo: 'preenchimento', pontos: [[0, 0], [1, 0], [0, 1]] }] }, 'fam_x')?.primitivos)
      .toEqual([{ tipo: 'preenchimento', pontos: [[0, 0], [1, 0], [0, 1]] }]);
  });

  it('variantes de tipo: suporte de extintor separa parede e piso sem mudar os interruptores', () => {
    expect(varianteDeTipo('fam_inc_suporte_extintor', 'parede')).toBe('parede');
    expect(varianteDeTipo('fam_inc_suporte_extintor', 'piso')).toBe('piso');
    expect(varianteDeTipo('fam_interruptor_simples', 'duplo')).toBe('duplo');
    expect(varianteDeTipo('fam_interruptor_paralelo', 'intermediario')).toBe('intermediario');
  });
});
