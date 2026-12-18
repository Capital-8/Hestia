import { applyCommand as aplicar, BIBLIOTECA_MEP, criarConjuntoSimbolos, createEmptyProject, type Component, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import { conjuntoSimbolosAtivo, legendaDaVista } from '@hestia/model';
import { simboloAtivoParaLegenda } from '@hestia/engine';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildSheetLayers } from './build.ts';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';
import { sheetCacheStats } from './partsCache.ts';
import { desenharSimboloNaCaixa } from './simboloNaLegenda.ts';
import { emptyParts } from './types.ts';

const TOMADA = 'fam_tomada_2p_t';
const PLAFON = 'fam_luminaria_plafon_redondo';

function projetoCom(ids: string[], lang: 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl' = 'pt'): Project {
  const p = createEmptyProject(lang);
  for (const id of ids) {
    const f = BIBLIOTECA_MEP.find((x) => x.id === id);
    if (!f) throw new Error(`família ausente: ${id}`);
    aplicar(p, { type: 'upsertFamily', family: structuredClone(f) });
  }
  return p;
}

let ordem = 0;
function componente(p: Project, id: string, familyId: string, values?: Component['values'], levelId = p.levels[0]!.id): Component {
  const c: Component = {
    id, kind: 'component', familyId, typeId: null, levelId, order: ++ordem,
    x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: id, ...(values ? { values } : {}),
  };
  p.elements[id] = c;
  return c;
}

function viewport(p: Project, view: Parameters<typeof mepSheetSizeMm>[1]): SheetViewport {
  return { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view)!, scale: 100 };
}

describe('legenda elétrica: variantes e símbolo do conjunto ativo', () => {
  it('uma linha por variante usada (baixa, média, alta) com nome da variante e altura', () => {
    const p = projetoCom([TOMADA]);
    componente(p, 'b', TOMADA, { hInst: 300 });
    componente(p, 'm', TOMADA, { hInst: 1200 });
    componente(p, 'a', TOMADA, { hInst: 2000 });
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const vp = viewport(p, view);
    const parts = mepSheetPartsOf(p, vp, view, 'pt');
    const textos = parts.texts.map((t) => t.text);
    expect(textos).toContain('Tomada baixa (0,30 m)');
    expect(textos).toContain('Tomada média (1,20 m)');
    expect(textos).toContain('Tomada alta (2,00 m)');
    // Média e alta são preenchidas; baixa é vazia: o símbolo da variante certa vai para a caixa.
    expect(parts.fills).toHaveLength(2);
    expect(mepSheetSizeMm(p, view)!.h).toBeGreaterThan(mepSheetSizeMm(projetoCom([TOMADA]), view)!.h);
  });

  it('usa o desenho da variante do conjunto ativo, inclusive overriding de uma só variante', () => {
    const p = projetoCom([TOMADA]);
    componente(p, 'b', TOMADA, { hInst: 300 });
    componente(p, 'm', TOMADA, { hInst: 1200 });
    componente(p, 'a', TOMADA, { hInst: 2000 });
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const vp = viewport(p, view);
    const padrao = mepSheetPartsOf(p, vp, view, 'pt');
    expect(padrao.fills).toHaveLength(2);
    const conjunto = {
      ...criarConjuntoSimbolos('c1', 'Escritório', 'papel'),
      desenhos: {
        'fam_tomada_2p_t#media': {
          id: 'desenho_tomada_media', nome: 'Tomada média', vistas: ['planta' as const], plano: 'xy' as const,
          primitivos: [{ tipo: 'linha' as const, de: [-5, 0] as [number, number], ate: [5, 0] as [number, number] }],
        },
      },
    };
    p.conjuntosSimbolos = [conjunto];
    p.settings.conjuntoSimbolosId = conjunto.id;
    const comConjunto = mepSheetPartsOf(p, vp, view, 'pt');
    // A média passou a ser uma linha sem preenchimento; a alta continua cheia.
    expect(comConjunto.fills).toHaveLength(1);
    expect(JSON.stringify(comConjunto.paths)).not.toBe(JSON.stringify(padrao.paths));
    expect(comConjunto.texts.map((t) => t.text)).toContain('Tomada média (1,20 m)');
  });

  it('símbolo em tamanho de papel dentro da caixa, sem cortar (inclusive preenchimento)', () => {
    const p = projetoCom([TOMADA]);
    componente(p, 'm', TOMADA, { hInst: 1200 });
    const conjunto = conjuntoSimbolosAtivo(p);
    const caixa = { x: 10, y: 20, w: 15, h: 5.4 };
    for (const variante of ['baixa', 'media', 'alta'] as const) {
      const simbolo = simboloAtivoParaLegenda(p, TOMADA, conjunto, variante);
      expect(simbolo, variante).not.toBeNull();
      if (!simbolo) continue;
      const out = emptyParts();
      desenharSimboloNaCaixa(out, simbolo, caixa, '#16181c');
      expect(out.paths.length).toBeGreaterThan(0);
      for (const path of out.paths) {
        for (const pt of path.pts) {
          expect(pt.x).toBeGreaterThanOrEqual(caixa.x + 0.8 - 1e-9);
          expect(pt.x).toBeLessThanOrEqual(caixa.x + caixa.w - 0.8 + 1e-9);
          expect(pt.y).toBeGreaterThanOrEqual(caixa.y + 0.8 - 1e-9);
          expect(pt.y).toBeLessThanOrEqual(caixa.y + caixa.h - 0.8 + 1e-9);
        }
      }
      for (const fill of out.fills) {
        for (const polygon of fill.polygons) {
          for (const ring of polygon) {
            for (const pt of ring) {
              expect(pt.x).toBeGreaterThanOrEqual(caixa.x + 0.8 - 1e-9);
              expect(pt.x).toBeLessThanOrEqual(caixa.x + caixa.w - 0.8 + 1e-9);
              expect(pt.y).toBeGreaterThanOrEqual(caixa.y + 0.8 - 1e-9);
              expect(pt.y).toBeLessThanOrEqual(caixa.y + caixa.h - 0.8 + 1e-9);
            }
          }
        }
      }
      if (variante === 'baixa') expect(out.fills).toHaveLength(0);
      else expect(out.fills).toHaveLength(1);
    }
  });

  it('traduz os nomes dos desenhos nos sete idiomas', () => {
    const esperado: Record<'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl', string> = {
      pt: 'Tomada baixa (0,30 m)',
      en: 'Low outlet (0,30 m)',
      es: 'Toma baja (0,30 m)',
      de: 'Niedrige Steckdose (0,30 m)',
      fr: 'Prise basse (0,30 m)',
      it: 'Presa bassa (0,30 m)',
      pl: 'Gniazdo niskie (0,30 m)',
    };
    for (const lang of Object.keys(esperado) as Array<keyof typeof esperado>) {
      const p = projetoCom([TOMADA, PLAFON], lang);
      componente(p, 'b', TOMADA, { hInst: 300 });
      componente(p, 'l', PLAFON);
      const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
      const vp = viewport(p, view);
      const textos = mepSheetPartsOf(p, vp, view, lang).texts.map((t) => t.text);
      expect(textos, lang).toContain(esperado[lang]);
      const plafon = {
        pt: 'Plafon redondo', en: 'Round ceiling light', es: 'Plafón redondo', de: 'Runde Deckenleuchte',
        fr: 'Plafonnier rond', it: 'Plafoniera tonda', pl: 'Okrągła lampa sufitowa',
      } as const;
      expect(textos, lang).toContain(plafon[lang]);
    }
  });
});

describe('fluidez da legenda elétrica com 500 pontos', () => {
  beforeEach(() => {
    sheetCacheStats.clear();
  });

  it('montar a prancha uma vez e redesenhar/mover não recalcula a legenda', () => {
    const p = projetoCom([TOMADA]);
    const alturas = [300, 1200, 2000];
    for (let i = 0; i < 500; i++) componente(p, `t${i}`, TOMADA, { hInst: alturas[i % 3]! });
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const vp = viewport(p, view);
    const sheet: Sheet = {
      id: 'sh1', number: 'E-01', name: 'Elétrica', size: 'A3', orientation: 'landscape', margin: 10,
      titleBlock: { project: 'Projeto', client: '', author: '', date: '', revision: 'R0' },
      viewports: [vp],
    };
    p.sheets = [sheet];
    const t0 = performance.now();
    const l1 = buildSheetLayers(p, 'sh1', 'pt')!;
    const frio = performance.now() - t0;
    expect(sheetCacheStats.parts().misses).toBe(1);
    expect(l1.layers[0]!.parts.texts.map((t) => t.text)).toContain('Tomada alta (2,00 m)');
    // Chamar a legenda direto também devolve o cálculo guardado (3 linhas para 500 pontos).
    const itens = legendaDaVista(p, 'lv_0');
    expect(itens).toHaveLength(3);
    const t1 = performance.now();
    for (let i = 0; i < 20; i++) buildSheetLayers(p, 'sh1', 'pt');
    const quente = performance.now() - t1;
    expect(sheetCacheStats.parts().hits).toBeGreaterThanOrEqual(20);
    const movida = { ...sheet, viewports: [{ ...vp, at: { x: 50, y: 40 } }] };
    const p2: Project = { ...p, sheets: [movida] };
    buildSheetLayers(p2, 'sh1', 'pt');
    expect(sheetCacheStats.parts().misses).toBe(1);
    console.log(`[fluidez] prancha com legenda de 500 pontos: frio ${frio.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms`);
    expect(frio).toBeLessThan(5000);
    expect(quente).toBeLessThan(300);
  }, 60_000);
});
