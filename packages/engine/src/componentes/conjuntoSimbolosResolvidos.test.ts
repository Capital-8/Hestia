import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP } from '@hestia/model';
import type { Component, ConjuntoSimbolos, DesenhoSimbolo, Project } from '@hestia/model';
import {
  caixaDoSimbolo, copiarDesenhoDaFamilia, desenhoParaSimboloResolvido, fatorDoConjunto, simboloAtivoParaLegenda,
  simboloDeLegendaDaFamilia, simbolosDoComponenteNoConjunto, simbolosDoConjunto,
} from './conjuntoSimbolosResolvidos.ts';

const desenho = (): DesenhoSimbolo => ({
  id: 'desenho_fam_x', nome: 'X', vistas: ['planta'], plano: 'xy',
  primitivos: [
    { tipo: 'linha', de: [-25, 0], ate: [25, 0] },
    { tipo: 'arco', centro: [0, 0], raio: 10, deGraus: 0, ateGraus: 90 },
    { tipo: 'texto', posicao: [0, 0], texto: 'T', altura: 2 },
  ],
});

const conjunto = (extra: Partial<ConjuntoSimbolos> = {}): ConjuntoSimbolos => ({
  id: 'c1', nome: 'C1', origem: 'escritorio', escala: 'modelo', desenhos: { fam_x: desenho() }, ...extra,
});

const FAMILIA_TOMADA_2P_T = BIBLIOTECA_MEP.find((f) => f.id === 'fam_tomada_2p_t')!;
const familiaP = (): Pick<Project, 'componentFamilies'> => ({ componentFamilies: { [FAMILIA_TOMADA_2P_T.id]: FAMILIA_TOMADA_2P_T } });

describe('resolução do desenho do conjunto', () => {
  it('modo modelo converte milímetro literal em metro, sem escala da vista', () => {
    const s = desenhoParaSimboloResolvido(desenho(), 1);
    expect(s.primitivos[0]).toEqual({ tipo: 'linha', de: [-0.025, 0], ate: [0.025, 0] });
    expect(s.primitivos[1]).toEqual({ tipo: 'arco', centro: [0, 0], raio: 0.01, inicioRad: 0, fimRad: Math.PI / 2 });
    expect(s.primitivos[2]).toEqual({ tipo: 'texto', posicao: [0, 0], texto: 'T', altura: 0.002 });
    expect(s.detalhe).toBeNull();
    expect(s.substituiGeometria).toBe(false);
  });

  it('modo papel multiplica pela escala 1:N da vista e devolve o mesmo tamanho no papel', () => {
    expect(fatorDoConjunto(conjunto({ escala: 'modelo' }), 50)).toBe(1);
    expect(fatorDoConjunto(conjunto({ escala: 'papel' }), 50)).toBe(50);
    expect(fatorDoConjunto(conjunto({ escala: 'papel' }), undefined)).toBe(1);
    const s = desenhoParaSimboloResolvido(desenho(), 50);
    expect(s.primitivos[0]).toEqual({ tipo: 'linha', de: [-1.25, 0], ate: [1.25, 0] });
    expect(s.primitivos[2]).toMatchObject({ tipo: 'texto', altura: 0.1 });
  });

  it('a família sem desenho no conjunto devolve null para o render usar o símbolo da família', () => {
    const p = { conjuntosSimbolos: [conjunto({ desenhos: { fam_x: desenho() } })] };
    expect(simbolosDoConjunto(p, 'fam_y', conjunto())).toBeNull();
    expect(simbolosDoConjunto(p, 'fam_x', conjunto())).toHaveLength(1);
  });

  it('a cadeia de fallback do conjunto vale para o componente', () => {
    const base = conjunto({ id: 'base', desenhos: { fam_x: desenho() } });
    const filho = conjunto({ id: 'filho', fallbackId: 'base', desenhos: {} });
    const p = { conjuntosSimbolos: [base, filho] } as Pick<Project, 'conjuntosSimbolos'>;
    const c = { familyId: 'fam_x' } as Component;
    expect(simbolosDoComponenteNoConjunto(p as Project, c, filho)).toHaveLength(1);
    expect(simbolosDoComponenteNoConjunto(p as Project, { familyId: 'fam_y' } as Component, filho)).toBeNull();
  });
});

describe('cópia do símbolo da família e legenda', () => {
  it('copia o símbolo da família para o editor com primitivos aceitos', () => {
    const copia = copiarDesenhoDaFamilia(FAMILIA_TOMADA_2P_T);
    expect(copia).not.toBeNull();
    if (!copia) return;
    expect(copia.primitivos.length).toBeGreaterThan(0);
    for (const p of copia.primitivos) {
      expect(['linha', 'arco', 'texto']).toContain(p.tipo);
    }
    expect(copia.vistas.length).toBeGreaterThan(0);
    expect(copia.plano).toBe('xy');
  });

  it('sem símbolo na família, a cópia é null', () => {
    const semSimbolo = { ...FAMILIA_TOMADA_2P_T, simbolos: [] };
    expect(copiarDesenhoDaFamilia(semSimbolo)).toBeNull();
  });

  it('a legenda usa o desenho do conjunto quando existe e o da família quando não existe', () => {
    const p = { ...familiaP(), conjuntosSimbolos: [conjunto()] } as Project;
    const doConjunto = simboloAtivoParaLegenda(p, 'fam_x', conjunto());
    expect(doConjunto?.id).toBe('desenho_fam_x');
    const daFamilia = simboloAtivoParaLegenda(p, FAMILIA_TOMADA_2P_T.id, conjunto());
    expect(daFamilia).not.toBeNull();
    expect(daFamilia?.id).not.toBe('desenho_fam_x');
    expect(simboloDeLegendaDaFamilia(familiaP(), 'nao_existe')).toBeNull();
  });

  it('a caixa do símbolo é a união dos pontos e círculos', () => {
    const s = desenhoParaSimboloResolvido(desenho(), 1);
    expect(caixaDoSimbolo(s)).toEqual({ minX: -0.025, minY: -0.01, maxX: 0.025, maxY: 0.01 });
  });
});
