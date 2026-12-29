/**
 * Testes da resolução adaptativa da prévia (W33a) — valores literais da ficha:
 * interação = 0,5 por eixo; repouso = 1,0 depois de 250 ms; teto 1920×1080.
 */

import { describe, expect, it } from 'vitest';

import {
  ESCALA_CHEIA,
  ESCALA_INTERACAO,
  HISTERESE_MS,
  PREVIA_MAX_ALTURA,
  PREVIA_MAX_LARGURA,
  escalaDaInteracao,
  geometriaDaEscala,
  geometriaDoPayload,
  ladoEscalado,
  tamanhoDaExibicao,
} from './resolucao.ts';

const BASE_TODAS = { largura: 1920, altura: 1080 };

describe('tamanhoDaExibicao', () => {
  it('usa a área do elemento × DPR quando cabe no teto', () => {
    expect(tamanhoDaExibicao(800, 600, 1.5)).toEqual({ largura: 1200, altura: 900 });
  });

  it('limita a 1920×1080 preservando a proporção', () => {
    expect(tamanhoDaExibicao(2560, 1440, 1)).toEqual({ largura: 1920, altura: 1080 });
    expect(tamanhoDaExibicao(1280, 720, 2)).toEqual({ largura: 1920, altura: 1080 });
    expect(tamanhoDaExibicao(2000, 1000, 1)).toEqual({ largura: 1920, altura: 960 });
    expect(PREVIA_MAX_LARGURA).toBe(1920);
    expect(PREVIA_MAX_ALTURA).toBe(1080);
  });

  it('trata DPR inválido como 1 e recusa elemento sem área', () => {
    expect(tamanhoDaExibicao(640, 480, 0)).toEqual({ largura: 640, altura: 480 });
    expect(tamanhoDaExibicao(640, 480, Number.NaN)).toEqual({ largura: 640, altura: 480 });
    expect(tamanhoDaExibicao(0, 480, 1)).toBeNull();
    expect(tamanhoDaExibicao(640, -1, 1)).toBeNull();
  });
});

describe('escalaDaInteracao', () => {
  it('interagindo fica em 0,5', () => {
    expect(escalaDaInteracao(true, 0)).toBe(0.5);
    expect(escalaDaInteracao(true, 10_000)).toBe(0.5);
    expect(ESCALA_INTERACAO).toBe(0.5);
  });

  it('parado volta a 1,0 exatamente após 250 ms', () => {
    expect(HISTERESE_MS).toBe(250);
    expect(escalaDaInteracao(false, 249)).toBe(0.5);
    expect(escalaDaInteracao(false, 250)).toBe(1);
    expect(escalaDaInteracao(false, 251)).toBe(1);
    expect(ESCALA_CHEIA).toBe(1);
  });
});

describe('geometria da escala', () => {
  it('metade arredonda para cima e nunca zera', () => {
    expect(ladoEscalado(1920, 0.5)).toBe(960);
    expect(ladoEscalado(1080, 0.5)).toBe(540);
    expect(ladoEscalado(1365, 0.5)).toBe(683);
    expect(ladoEscalado(1, 0.5)).toBe(1);
    expect(geometriaDaEscala({ largura: 1920, altura: 1080 }, 0.5)).toEqual({ largura: 960, altura: 540 });
    expect(geometriaDaEscala({ largura: 1920, altura: 1080 }, 1)).toEqual({ largura: 1920, altura: 1080 });
  });
});

describe('geometriaDoPayload (fallback WS)', () => {
  it('reconhece cheio e metade pela contagem de bytes', () => {
    for (let pct = 50; pct <= 100; pct += 1) {
      const lado = geometriaDaEscala(BASE_TODAS, pct / 100);
      expect(geometriaDoPayload(lado.largura * lado.altura * 4, BASE_TODAS)).toEqual(lado);
    }
    expect(geometriaDoPayload(1920 * 1080 * 4, { largura: 1920, altura: 1080 })).toEqual({ largura: 1920, altura: 1080 });
    expect(geometriaDoPayload(960 * 540 * 4, { largura: 1920, altura: 1080 })).toEqual({ largura: 960, altura: 540 });
  });

  it('recusa tamanhos fora das escalas conhecidas', () => {
    expect(geometriaDoPayload(1000, { largura: 1920, altura: 1080 })).toBeNull();
    expect(geometriaDoPayload(0, { largura: 1920, altura: 1080 })).toBeNull();
  });
});
