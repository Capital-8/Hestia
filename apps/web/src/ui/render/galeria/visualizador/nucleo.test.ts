/**
 * Núcleo do visualizador (W35c) com valores literais: zoom limitado, navegação circular,
 * comparação só entre imagens, escala de ajuste, pan centrado no cursor, teclas e sessão.
 */

import { describe, expect, it } from 'vitest';
import {
  acaoDaTecla,
  anteriorIndice,
  aplicarAcao,
  aplicarPassoZoom,
  criarSessao,
  deslocamentoNoZoom,
  escalaDeAjuste,
  indiceDeComparacao,
  limitarZoom,
  normalizarIndice,
  percentualDeZoom,
  proximoIndice,
  removerItemDaSessao,
  ZOOM_MAXIMO,
  ZOOM_MINIMO,
  type ItemVisualizador,
} from './nucleo.ts';

const ITENS: ItemVisualizador[] = [
  { nome: 'a.png', tipo: 'imagem', url: 'blob:a' },
  { nome: 'b-vertical.png', tipo: 'imagem', url: 'blob:b' },
  { nome: 'c.mp4', tipo: 'video', url: 'blob:c' },
];

describe('limitarZoom', () => {
  it('limita nas pontas com números literais', () => {
    expect(ZOOM_MINIMO).toBe(0.1);
    expect(ZOOM_MAXIMO).toBe(8);
    expect(limitarZoom(50)).toBe(8);
    expect(limitarZoom(0.01)).toBe(0.1);
    expect(limitarZoom(2)).toBe(2);
    expect(limitarZoom(Number.NaN)).toBe(1);
    expect(limitarZoom(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('aplica o passo de 25% e satura em 800% e 10%', () => {
    expect(aplicarPassoZoom(1, 1.25)).toBe(1.25);
    expect(aplicarPassoZoom(8, 1.25)).toBe(8);
    expect(aplicarPassoZoom(0.1, 0.8)).toBe(0.1);
    expect(aplicarPassoZoom(2, 1 / 1.25)).toBe(1.6);
  });
});

describe('navegação', () => {
  it('normaliza índice fora da faixa', () => {
    expect(normalizarIndice(9, 3)).toBe(2);
    expect(normalizarIndice(-2, 3)).toBe(0);
    expect(normalizarIndice(1.9, 3)).toBe(1);
    expect(normalizarIndice(0, 0)).toBe(0);
  });

  it('próximo e anterior dão a volta na lista', () => {
    expect(proximoIndice(0, 3)).toBe(1);
    expect(proximoIndice(2, 3)).toBe(0);
    expect(anteriorIndice(0, 3)).toBe(2);
    expect(anteriorIndice(1, 3)).toBe(0);
  });

  it('a comparação pula o vídeo e encontra a próxima imagem', () => {
    expect(indiceDeComparacao(ITENS, 0)).toBe(1);
    expect(indiceDeComparacao(ITENS, 1)).toBe(0);
    expect(indiceDeComparacao(ITENS, 2)).toBeNull();
    expect(indiceDeComparacao([ITENS[2]!], 0)).toBeNull();
  });
});

describe('escala e zoom centrado no cursor', () => {
  it('ajustar usa o menor fator entre largura e altura', () => {
    expect(escalaDeAjuste(4000, 2000, 1000, 800)).toBe(0.25);
    expect(escalaDeAjuste(1000, 2000, 1000, 800)).toBe(0.4);
    expect(escalaDeAjuste(0, 2000, 1000, 800)).toBe(1);
    expect(escalaDeAjuste(4000, 2000, 0, 800)).toBe(1);
  });

  it('percentual arredonda a escala efetiva', () => {
    expect(percentualDeZoom(0.256)).toBe(26);
    expect(percentualDeZoom(1)).toBe(100);
    expect(percentualDeZoom(Number.NaN)).toBe(0);
  });

  it('o ponto sob o cursor fica parado ao dobrar o zoom', () => {
    expect(deslocamentoNoZoom({ x: 0, y: 0 }, { x: 100, y: 0 }, 1, 2)).toEqual({ x: -100, y: 0 });
    expect(deslocamentoNoZoom({ x: 0, y: 0 }, { x: 100, y: 0 }, 1, 0.5)).toEqual({ x: 50, y: 0 });
    expect(deslocamentoNoZoom({ x: 20, y: -10 }, { x: 0, y: 0 }, 2, 4)).toEqual({ x: 40, y: -20 });
    expect(deslocamentoNoZoom({ x: 5, y: 5 }, { x: 0, y: 0 }, 0, 2)).toEqual({ x: 5, y: 5 });
  });
});

describe('teclas e sessão', () => {
  it('mapeia Esc, setas, F, 1, I, C, +/- e espaço', () => {
    expect(acaoDaTecla('Escape')).toBe('fechar');
    expect(acaoDaTecla('ArrowLeft')).toBe('anterior');
    expect(acaoDaTecla('ArrowRight')).toBe('proximo');
    expect(acaoDaTecla('f')).toBe('ajustar');
    expect(acaoDaTecla('1')).toBe('real');
    expect(acaoDaTecla('i')).toBe('informacoes');
    expect(acaoDaTecla('c')).toBe('comparar');
    expect(acaoDaTecla('+')).toBe('zoom-mais');
    expect(acaoDaTecla('-')).toBe('zoom-menos');
    expect(acaoDaTecla(' ')).toBe('reproduzir');
    expect(acaoDaTecla('x')).toBeNull();
  });

  it('abre no índice pedido e normaliza fora da faixa', () => {
    expect(criarSessao(ITENS, 1).indice).toBe(1);
    expect(criarSessao(ITENS, 9).indice).toBe(2);
    expect(criarSessao(ITENS, -4).indice).toBe(0);
    expect(criarSessao([], 0).aberto).toBe(false);
  });

  it('Esc fecha e as setas trocam o índice', () => {
    const aberta = criarSessao(ITENS, 0);
    expect(aplicarAcao(aberta, acaoDaTecla('Escape')!).aberto).toBe(false);
    expect(aplicarAcao(aberta, acaoDaTecla('ArrowRight')!).indice).toBe(1);
    expect(aplicarAcao(aberta, acaoDaTecla('ArrowLeft')!).indice).toBe(2);
    expect(aplicarAcao(aberta, 'proximo').indice).toBe(1);
    expect(aplicarAcao(aplicarAcao(aberta, 'proximo'), 'proximo').indice).toBe(2);
    expect(aplicarAcao(aplicarAcao(aplicarAcao(aberta, 'proximo'), 'proximo'), 'proximo').indice).toBe(0);
    expect(aplicarAcao(aberta, 'anterior').indice).toBe(2);
  });

  it('C alterna a comparação só quando existe outra imagem', () => {
    const aberta = criarSessao(ITENS, 0);
    expect(aplicarAcao(aberta, 'comparar').comparando).toBe(true);
    expect(aplicarAcao(aplicarAcao(aberta, 'comparar'), 'comparar').comparando).toBe(false);
    expect(aplicarAcao(criarSessao(ITENS, 2), 'comparar').comparando).toBe(false);
  });

  it('remover mantém o índice válido e fecha quando não sobra mídia', () => {
    const aberta = criarSessao(ITENS, 1);
    const semB = removerItemDaSessao(aberta, 1);
    expect(semB.itens.map((item) => item.nome)).toEqual(['a.png', 'c.mp4']);
    expect(semB.indice).toBe(1);
    expect(semB.aberto).toBe(true);
    const semTudo = removerItemDaSessao(criarSessao([ITENS[0]!], 0), 0);
    expect(semTudo.aberto).toBe(false);
    expect(semTudo.itens).toEqual([]);
  });
});
