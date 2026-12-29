import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import {
  estatisticasSimbolosConjunto,
  resolverComponente,
  simbolosDoComponenteNoConjunto,
  zerarEstatisticasSimbolosConjunto,
} from '@hestia/engine';
import { DESENHOS_ELETRICOS_PADRAO } from '@hestia/model';
import { nomeSimboloEletrico } from './i18n.ts';
import { componentsPlanOps } from './plan/planComponents.ts';
import { simbolosDePlanta } from './plan/planComponentsSimbolos.ts';
import { LIGHT } from './plan/types.ts';

/*
 * Ficha elet-fix-placa-modular: nomes dos cartões novos nos sete idiomas, desenhos 2D de papel (mesmo tamanho em 1:50 e
 * 1:100) e fluidez de 300 componentes na planta com a placa modular 2/3 e os interruptores duplo/triplo.
 */

const NOMES: Readonly<Record<string, Readonly<Record<'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl', string>>>> = {
  fam_interruptor_duplo: {
    pt: 'Interruptor duplo', en: 'Double switch', es: 'Interruptor doble', de: 'Doppelschalter',
    fr: 'Interrupteur double', it: 'Interruttore doppio', pl: 'Wyłącznik podwójny',
  },
  fam_interruptor_triplo: {
    pt: 'Interruptor triplo', en: 'Triple switch', es: 'Interruptor triple', de: 'Dreifachschalter',
    fr: 'Interrupteur triple', it: 'Interruttore triplo', pl: 'Wyłącznik potrójny',
  },
};

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};

describe('nomes dos cartões de interruptor nos sete idiomas (ficha elet-fix-placa-modular)', () => {
  for (const [id, esperados] of Object.entries(NOMES)) {
    it(`${id}: nome próprio em pt, en, es, de, fr, it e pl`, () => {
      for (const [lang, nome] of Object.entries(esperados)) {
        expect(nomeSimboloEletrico(lang as keyof typeof esperados, id, '')).toBe(nome);
        expect(nome.trim().length).toBeGreaterThan(0);
      }
      expect(DESENHOS_ELETRICOS_PADRAO[id]).toBeDefined();
      expect(DESENHOS_ELETRICOS_PADRAO[id]!.primitivos.length).toBeGreaterThan(0);
    });
  }
});

function projetoCom(f: Familia, tipoId: string | null = null): { p: Project; c: Component } {
  const p = createEmptyProject('placa-031-papel');
  p.componentFamilies = { [f.id]: f };
  const c: Component = {
    id: 'c1', kind: 'component', familyId: f.id, typeId: tipoId,
    levelId: p.levels[0]!.id, order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
  };
  p.elements[c.id] = c;
  return { p, c };
}

function caixaEmPapel(simb: ReturnType<typeof simbolosDePlanta>, escala: number): { largura: number; altura: number } {
  const pts = simb.strokes.flatMap((s) => s.pts);
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return { largura: ((Math.max(...xs) - Math.min(...xs)) * 1000) / escala, altura: ((Math.max(...ys) - Math.min(...ys)) * 1000) / escala };
}

describe('símbolos 2D de papel dos cartões novos: mesmo tamanho em 1:50 e 1:100', () => {
  for (const [id, larguraMm, alturaMm] of [
    ['fam_interruptor_duplo', 1.8, 2.6],
    ['fam_interruptor_triplo', 1.8, 2.6],
  ] as const) {
    it(`${id}: ${larguraMm} × ${alturaMm} mm de papel nas duas escalas`, () => {
      const { p, c } = projetoCom(familia(id));
      const conjunto = conjuntoPadraoDoPrograma();
      const s50 = simbolosDePlanta(p, c, '#111', 'medium', '#fff', 50, conjunto);
      const s100 = simbolosDePlanta(p, c, '#111', 'medium', '#fff', 100, conjunto);
      const em50 = caixaEmPapel(s50, 50);
      const em100 = caixaEmPapel(s100, 100);
      expect(em50.largura).toBeCloseTo(larguraMm, 3);
      expect(em50.altura).toBeCloseTo(alturaMm, 3);
      expect(em100.largura).toBeCloseTo(larguraMm, 3);
      expect(em100.altura).toBeCloseTo(alturaMm, 3);
      const simbolo = simbolosDoComponenteNoConjunto(p, c, conjunto, 100)!;
      expect(simbolo).toHaveLength(1);
      expect(simbolo[0]!.substituiGeometria).toBe(true);
    });
  }
});

function projetoGrande(): Project {
  const p = createEmptyProject('placa-031-fluidez-300');
  const ids = ['fam_interruptor_duplo', 'fam_interruptor_triplo', 'fam_placa_modular'];
  p.componentFamilies = {};
  for (const id of ids) p.componentFamilies[id] = familia(id);
  let order = 1;
  for (let i = 0; i < 300; i++) {
    const id = ids[i % ids.length]!;
    const tipoId = id === 'fam_placa_modular' ? (i % 2 === 0 ? 'm2' : 'm3') : null;
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: id, typeId: tipoId, levelId: 'lv_0', order: order++,
      x: 1 + (i % 25) * 0.2, y: 1 + Math.floor(i / 25) * 0.2, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  }
  return p;
}

const ops = (p: Project, conjunto = conjuntoPadraoDoPrograma()) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjunto });

describe('fluidez dos cartões novos e da placa modular 2/3: 300 peças na planta', () => {
  it('desenha cada símbolo uma vez, vem do cache por quadro e mover um não recalcula os outros', () => {
    const s = new ProjectStore(projetoGrande());
    const conjunto = conjuntoPadraoDoPrograma();
    zerarEstatisticasSimbolosConjunto();
    const t0 = performance.now();
    const inicial = ops(s.project, conjunto);
    const frio = performance.now() - t0;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(300);
    const primeira = estatisticasSimbolosConjunto();
    expect(primeira.calculos + primeira.acertos).toBe(300);
    expect(primeira.calculos).toBeLessThanOrEqual(3);
    expect(primeira.acertos).toBeGreaterThanOrEqual(297);

    zerarEstatisticasSimbolosConjunto();
    const t1 = performance.now();
    for (let i = 0; i < 20; i++) ops(s.project, conjunto);
    const quente = performance.now() - t1;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    const antes = s.project.elements.c0 as Component;
    const refs = new Map(Array.from({ length: 300 }, (_, i) => [`c${i}`, resolverComponente(s.project, s.project.elements[`c${i}`] as Component)]));
    zerarEstatisticasSimbolosConjunto();
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    ops(s.project, conjunto);
    const msMove = performance.now() - tMove;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });
    expect(s.project.elements.c0).not.toBe(antes);
    for (let i = 1; i < 300; i++) expect(resolverComponente(s.project, s.project.elements[`c${i}`] as Component)).toBe(refs.get(`c${i}`));

    // units-ok: tetos de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] 300 placa modular/interruptores novos: planta frio ${frio.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(frio).toBeLessThan(5000);
    expect(quente).toBeLessThan(800);
    expect(msMove).toBeLessThan(2000);
  }, 60_000);
});
