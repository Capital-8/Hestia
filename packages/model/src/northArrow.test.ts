import { describe, expect, it } from 'vitest';
import {
  indicaDaSetaNorte,
  northArrowFamiliesOf,
  northArrowFamilyFor,
  rotacaoEfetivaDaSeta,
  textoAnguloDaSeta,
  type NorthArrowFamily,
} from './annotationFamilies.ts';
import { createEmptyProject } from './defaults.ts';
import { ProjectStore } from './history.ts';
import { comandoNorteVerdadeiroGraus, localizacaoDe, norteVerdadeiroEmGraus } from './localizacao.ts';

const GRAU = Math.PI / 180;

function familia(indica?: NorthArrowFamily['indica']): NorthArrowFamily {
  return { id: 'na_teste', name: 'Teste', style: 'minimal', diameterMm: 9, showCardinals: false, color: '#16181c', ...(indica ? { indica } : {}) };
}

describe('seta norte: campos novos da família e compatibilidade', () => {
  it('indica e mostrarAngulo são opcionais; campo ausente vale verdadeiro', () => {
    const semCampos = familia();
    expect(semCampos.indica).toBeUndefined();
    expect(semCampos.mostrarAngulo).toBeUndefined();
    expect(indicaDaSetaNorte(semCampos)).toBe('verdadeiro');
    expect(indicaDaSetaNorte(undefined)).toBe('verdadeiro');
    expect(indicaDaSetaNorte(familia('projeto'))).toBe('projeto');
  });

  it('projeto antigo com família gravada sem indica continua abrindo e usa o norte verdadeiro', () => {
    const p = createEmptyProject();
    const antiga = familia();
    p.settings.northArrowFamilies = [antiga];
    p.localizacao = { origemE: 0, origemN: 0, cotaZero: 0, norteVerdadeiro: 30 * GRAU };
    const achada = northArrowFamilyFor(p.settings, 'na_teste');
    expect(northArrowFamiliesOf(p.settings)).toEqual([antiga]);
    expect(indicaDaSetaNorte(achada)).toBe('verdadeiro');
    expect(rotacaoEfetivaDaSeta(p, achada)).toBeCloseTo(30 * GRAU, 12);
  });

  it('indica=projeto aponta para o +y e indica=verdadeiro acompanha a Localização', () => {
    const p = { localizacao: { origemE: 0, origemN: 0, cotaZero: 0, norteVerdadeiro: -20 * GRAU } };
    expect(rotacaoEfetivaDaSeta(p, familia('projeto'))).toBe(0);
    expect(rotacaoEfetivaDaSeta(p, familia('verdadeiro'))).toBeCloseTo(-20 * GRAU, 12);
  });

  it('textoAnguloDaSeta escreve N com uma casa decimal e normaliza a volta completa', () => {
    expect(textoAnguloDaSeta(23.5)).toBe('N 23,5°');
    expect(textoAnguloDaSeta(-45)).toBe('N 315°');
    expect(textoAnguloDaSeta(0)).toBe('N 0°');
  });
});

describe('seta norte: girar grava a Localização em um passo de desfazer', () => {
  it('comandoNorteVerdadeiroGraus preserva o resto e o desfazer volta o norte anterior', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'setLocalizacao', localizacao: { origemE: 500000, origemN: 7000000, cotaZero: 760, norteVerdadeiro: 10 * GRAU, sistema: 'SIRGAS 2000 / UTM 23S' } });
    s.exec(comandoNorteVerdadeiroGraus(s.project, 23.5));
    expect(norteVerdadeiroEmGraus(s.project)).toBeCloseTo(23.5, 12);
    expect(localizacaoDe(s.project).origemE).toBe(500000);
    expect(localizacaoDe(s.project).sistema).toBe('SIRGAS 2000 / UTM 23S');
    s.undo();
    expect(norteVerdadeiroEmGraus(s.project)).toBeCloseTo(10, 12);
    expect(localizacaoDe(s.project).origemE).toBe(500000);
  });
});
