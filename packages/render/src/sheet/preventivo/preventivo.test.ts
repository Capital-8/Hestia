import { beforeEach, describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, DETALHES_PREVENTIVO, definicaoDoDetalhePreventivo, valoresDoDetalhePreventivo, type DetalhePreventivoId, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import { casaDeTresComodos, comComponentes, componenteDeTeste } from '@hestia/engine';
import { buildSheetDrawList, viewportPartsCached } from '../build.ts';
import { sheetCacheStats } from '../partsCache.ts';
import { desenhoDoDetalhe, detalhePreventivoContentMm } from './detalhes.ts';
import { nomeDoDetalhePreventivo, rotuloDoParametroPreventivo, tp, type ChaveTextoPreventivo } from './textos.ts';
import { EN, ES } from './textosIdiomas.ts';
import { DE, FR } from './textosIdiomas2.ts';
import { IT, PL } from './textosIdiomas3.ts';
import { planoEmergenciaPartsOf } from './planoEmergencia.ts';

/*
 * Detalhes construtivos e plano de emergência do preventivo: desenho próprio, valores editáveis, sete idiomas e fluidez
 * (mover não recalcula; editar um valor recalcula só aquela vista; projeto grande com centenas de componentes).
 */

const LANGS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
const IDS = DETALHES_PREVENTIVO.map((d) => d.id);
const view = (detalhe: DetalhePreventivoId, valores?: Record<string, number>) => ({ kind: 'detalhePreventivo' as const, detalhe, ...(valores ? { valores } : {}) });

describe('textos nos sete idiomas', () => {
  const dicionarios = { en: EN, es: ES, de: DE, fr: FR, it: IT, pl: PL };
  const chaves = Object.keys(EN) as ChaveTextoPreventivo[];
  const marcadores = (s: string): string => (s.match(/\{\w+\}/g) ?? []).sort().join(',');

  it('todo idioma tem todas as chaves, sem texto vazio e com os mesmos {marcadores} do português', () => {
    for (const lang of LANGS) {
      for (const k of chaves) {
        const texto = tp(lang, k, undefined);
        expect(texto.length, `${lang}.${k}`).toBeGreaterThan(0);
        expect(marcadores(texto), `${lang}.${k}`).toBe(marcadores(tp('pt', k)));
      }
    }
    for (const [lang, d] of Object.entries(dicionarios)) expect(Object.keys(d).sort(), lang).toEqual([...chaves].sort());
  });

  it('o nome do detalhe e o rótulo de cada parâmetro existem em todos os idiomas e mudam com o idioma', () => {
    for (const def of DETALHES_PREVENTIVO) {
      for (const lang of LANGS) {
        expect(nomeDoDetalhePreventivo(lang, def.id).length).toBeGreaterThan(5);
        for (const q of def.parametros) expect(rotuloDoParametroPreventivo(lang, q.id)).not.toMatch(/^par_/);
      }
      expect(nomeDoDetalhePreventivo('en', def.id)).not.toBe(nomeDoDetalhePreventivo('pt', def.id));
    }
  });

  it('o desenho muda de idioma sem mudar a geometria', () => {
    for (const id of IDS) {
      const pt = desenhoDoDetalhe(view(id), definicaoDoDetalhePreventivo(id).escala, 'pt', ',');
      const de = desenhoDoDetalhe(view(id), definicaoDoDetalhePreventivo(id).escala, 'de', ',');
      expect(de.out.paths.length).toBe(pt.out.paths.length);
      expect(de.out.texts.map((t) => t.text)).not.toEqual(pt.out.texts.map((t) => t.text));
    }
  });
});

describe('detalhes construtivos: desenho, cotas e valores', () => {
  const p = casaDeTresComodos().project;

  it('cada detalhe tem desenho próprio com traços, cotas e notas, e cabe na caixa do conteúdo', () => {
    for (const id of IDS) {
      const escala = definicaoDoDetalhePreventivo(id).escala;
      const d = desenhoDoDetalhe(view(id), escala, 'pt', ',');
      expect(d.out.paths.length, id).toBeGreaterThan(20);
      expect(d.out.texts.length, id).toBeGreaterThan(5);
      const caixa = detalhePreventivoContentMm(p, view(id), escala);
      expect(caixa.w).toBeGreaterThan(40);
      expect(caixa.h).toBeGreaterThan(40);
      expect(caixa.w, id).toBeLessThan(400); // cabe numa A3 (410 mm úteis)
      expect(caixa.h, id).toBeLessThan(277);
    }
  });

  it('a cota acompanha o valor editado e o valor fora da faixa é limitado', () => {
    const base = desenhoDoDetalhe(view('acionador-central'), 20, 'pt', ',').out.texts.map((t) => t.text).join('|');
    const alto = desenhoDoDetalhe(view('acionador-central', { acionadorAltura: 1300 }), 20, 'pt', ',').out.texts.map((t) => t.text).join('|');
    expect(alto).not.toBe(base);
    const absurdo = desenhoDoDetalhe(view('acionador-central', { acionadorAltura: 99999 }), 20, 'pt', ',').out.texts.map((t) => t.text).join('|');
    const maximo = desenhoDoDetalhe(view('acionador-central', { acionadorAltura: 1350 }), 20, 'pt', ',').out.texts.map((t) => t.text).join('|');
    expect(absurdo).toBe(maximo);
    expect(valoresDoDetalhePreventivo('acionador-central', { acionadorAltura: 99999, inexistente: 5 }).acionadorAltura).toBe(1350);
  });

  it('a altura do bloco de emergência sobre a porta aparece na cota (valor editável)', () => {
    const t = desenhoDoDetalhe(view('placas-altura', { luminariaAltura: 2400 }), 25, 'pt', ',').out.texts.map((x) => x.text).join('|');
    expect(t).toMatch(/2,40|2\.40|2400/);
  });

  it('é determinístico: o mesmo pedido gera o mesmo desenho', () => {
    for (const id of IDS) {
      const a = JSON.stringify(desenhoDoDetalhe(view(id), 20, 'pt', ',').out);
      const b = JSON.stringify(desenhoDoDetalhe(view(id), 20, 'pt', ',').out);
      expect(a).toBe(b);
    }
  });
});

function folha(viewports: SheetViewport[]): Sheet {
  return { id: 'sh_prev', number: 'P-01', name: 'Preventivo', size: 'A0', orientation: 'landscape', margin: 10, titleBlock: { project: 'T', client: '', author: '', date: '', revision: '0' }, viewports };
}

function vpDetalhe(i: number, id: DetalhePreventivoId, valores?: Record<string, number>): SheetViewport {
  const escala = definicaoDoDetalhePreventivo(id).escala;
  const c = detalhePreventivoContentMm(casaDeTresComodos().project, view(id, valores), escala);
  return { id: `vd_${i}`, view: view(id, valores), at: { x: 20 + (i % 3) * 390, y: 20 + Math.floor(i / 3) * 280 }, size: c, scale: escala };
}

describe('detalhes na prancha: cache e fluidez', () => {
  beforeEach(() => sheetCacheStats.clear());

  /** Casa com 600 componentes (extintores, acionadores, placas): o "projeto grande" da regra de fluidez. */
  let memo: { p: Project; sheet: Sheet } | null = null;
  const projetoGrande = (): { p: Project; sheet: Sheet } => (memo ??= montaProjetoGrande());
  function montaProjetoGrande(): { p: Project; sheet: Sheet } {
    const s = casaDeTresComodos({ familias: ['fam_inc_extintor_pqs', 'fam_inc_acionador_manual', 'fam_inc_voce_aqui', 'fam_inc_ponto_encontro'].map((id) => BIBLIOTECA_MEP.find((f) => f.id === id)!) });
    const itens = Array.from({ length: 600 }, (_, i) => componenteDeTeste(`c${i}`, i % 3 === 0 ? 'fam_inc_extintor_pqs' : i % 3 === 1 ? 'fam_inc_acionador_manual' : 'fam_inc_voce_aqui', 1 + (i % 30) * 0.3, 1 + Math.floor(i / 30) * 0.3));
    comComponentes(s, itens);
    const viewports = [...IDS.map((id, i) => vpDetalhe(i, id)), { id: 'vp_plano', view: { kind: 'planoEmergencia' as const, levelId: 'lv_0' }, at: { x: 420, y: 580 }, size: { w: 330, h: 200 }, scale: 50 }];
    s.exec({ type: 'addSheet', sheet: folha(viewports) });
    return { p: s.project, sheet: folha(viewports) };
  }

  it('mover uma vista não recalcula nada: o desenho só é transladado', () => {
    const { p } = projetoGrande();
    buildSheetDrawList(p, 'sh_prev', 'pt');
    const antes = sheetCacheStats.parts();
    expect(antes.misses).toBe(8);
    const sheet = p.sheets![0]!;
    const movida = { ...sheet, viewports: sheet.viewports.map((v) => (v.id === 'vd_2' || v.id === 'vp_plano' ? { ...v, at: { x: v.at.x + 33, y: v.at.y - 12 } } : v)) };
    const p2: Project = { ...p, sheets: [movida] };
    const lista = buildSheetDrawList(p2, 'sh_prev', 'pt')!;
    const depois = sheetCacheStats.parts();
    expect(depois.misses).toBe(antes.misses); // zero recálculo
    expect(depois.hits).toBeGreaterThanOrEqual(antes.hits + 8);
    expect(lista.groups.length).toBeGreaterThan(8);
  });

  it('editar um valor de um detalhe recalcula só aquela vista (as outras 7 ficam no cache)', () => {
    const { p } = projetoGrande();
    buildSheetDrawList(p, 'sh_prev', 'pt');
    const antes = sheetCacheStats.parts().misses;
    const sheet = p.sheets![0]!;
    const editada = { ...sheet, viewports: sheet.viewports.map((v) => (v.id === 'vd_4' ? { ...v, view: view('registro-recalque', { tampaLargura: 600 }) } : v)) };
    buildSheetDrawList({ ...p, sheets: [editada] }, 'sh_prev', 'pt');
    expect(sheetCacheStats.parts().misses - antes).toBe(1);
  });

  it('editar o modelo não recalcula os detalhes (desenho puro), só o plano de emergência', () => {
    const { p } = projetoGrande();
    buildSheetDrawList(p, 'sh_prev', 'pt');
    const antes = sheetCacheStats.parts().misses;
    // outra versão do modelo: o componente c0 muda de lugar
    const c0 = p.elements.c0!;
    const p2: Project = { ...p, elements: { ...p.elements, c0: { ...c0, x: 3.3 } as never } };
    buildSheetDrawList(p2, 'sh_prev', 'pt');
    expect(sheetCacheStats.parts().misses - antes).toBe(1); // só o plano
  });

  it('teto de tempo folgado: a prancha de preventivo num projeto de 600 componentes sai rápido', () => {
    const { p } = projetoGrande();
    const t0 = performance.now();
    buildSheetDrawList(p, 'sh_prev', 'pt');
    const frio = performance.now() - t0;
    const t1 = performance.now();
    buildSheetDrawList(p, 'sh_prev', 'pt');
    const quente = performance.now() - t1;
    console.log(`[fluidez] prancha preventivo 600 componentes: frio ${frio.toFixed(0)} ms, quente ${quente.toFixed(1)} ms`);
    expect(frio).toBeLessThan(8000);
    expect(quente).toBeLessThan(300);
  });
});

describe('plano de emergência', () => {
  beforeEach(() => sheetCacheStats.clear());

  function casa(): { p: Project; vp: SheetViewport } {
    const s = casaDeTresComodos({ portaDivisoriaY: 2, portaLesteX: 7.5, familias: ['fam_inc_extintor_pqs', 'fam_inc_hidrante_abrigo', 'fam_inc_hidrante_recalque', 'fam_inc_acionador_manual', 'fam_inc_voce_aqui', 'fam_inc_ponto_encontro'].map((id) => BIBLIOTECA_MEP.find((f) => f.id === id)!) });
    s.exec({ type: 'addOpening', opening: { id: 'saida', kind: 'door', typeId: 'ot_p90', hostId: 'ext_3', offset: 4, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
    comComponentes(s, [
      componenteDeTeste('e1', 'fam_inc_extintor_pqs', 1, 7.4),
      componenteDeTeste('h1', 'fam_inc_hidrante_abrigo', 6.5, 0.4),
      componenteDeTeste('a1', 'fam_inc_acionador_manual', 4.7, 2.3),
      componenteDeTeste('r1', 'fam_inc_hidrante_recalque', 11.5, 2),
      componenteDeTeste('va', 'fam_inc_voce_aqui', 2.5, 4),
      componenteDeTeste('vb', 'fam_inc_voce_aqui', 9, 6),
      componenteDeTeste('pe', 'fam_inc_ponto_encontro', 12, 6),
    ]);
    s.exec({ type: 'addRotaFuga', rota: { id: 'rf1', nivelId: 'lv_0', nome: 'Rota 1', pontos: [[2500, 4000], [4000, 2000], [6000, 2000], [6000, 100]], saidaId: 'saida' } });
    const vp: SheetViewport = { id: 'vp1', view: { kind: 'planoEmergencia', levelId: 'lv_0' }, at: { x: 20, y: 60 }, size: { w: 330, h: 200 }, scale: 50 };
    s.exec({ type: 'addSheet', sheet: folha([vp]) });
    return { p: s.project, vp };
  }
  const textos = (p: Project, vp: SheetViewport, lang: 'pt' | 'en' = 'pt'): string[] => planoEmergenciaPartsOf(p, vp, lang).texts.map((t) => t.text);

  it('mostra "você está aqui", ponto de encontro, legenda própria e o caminho tracejado', () => {
    const { p, vp } = casa();
    const t = textos(p, vp);
    expect(t).toContain('VOCÊ ESTÁ AQUI');
    expect(t).toContain('PONTO DE ENCONTRO');
    expect(t).toContain('LEGENDA');
    expect(t.some((x) => x.startsWith('Extintor'))).toBe(true);
    const partes = planoEmergenciaPartsOf(p, vp, 'pt');
    expect(partes.paths.some((s) => s.dashMm !== undefined)).toBe(true);
  });

  it('a legenda só lista o que existe e os textos saem no idioma pedido', () => {
    const { p, vp } = casa();
    const sem = { ...p, elements: Object.fromEntries(Object.entries(p.elements).filter(([id]) => id !== 'r1')) } as Project;
    expect(textos(p, vp).some((x) => x.startsWith('Registro de recalque'))).toBe(true);
    expect(textos(sem, vp).some((x) => x.startsWith('Registro de recalque'))).toBe(false);
    expect(textos(p, vp, 'en')).toContain('YOU ARE HERE');
  });

  it('aquiId escolhe qual "você está aqui" aparece (a outra placa some)', () => {
    const { p, vp } = casa();
    const todas = textos(p, vp).filter((x) => x === 'VOCÊ ESTÁ AQUI').length;
    const uma = textos(p, { ...vp, view: { kind: 'planoEmergencia', levelId: 'lv_0', aquiId: 'va' } }).filter((x) => x === 'VOCÊ ESTÁ AQUI').length;
    expect(todas).toBe(2);
    expect(uma).toBe(1);
  });

  it('mover o plano na prancha é só translação; editar um componente recalcula só ele', () => {
    const { p, vp } = casa();
    viewportPartsCached(p, vp, 'pt');
    const m0 = sheetCacheStats.parts().misses;
    const r = viewportPartsCached(p, { ...vp, at: { x: 90, y: 100 } }, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(m0);
    expect(r.shift).toEqual({ x: 70, y: 40 });
    const e1 = p.elements.e1!;
    viewportPartsCached({ ...p, elements: { ...p.elements, e1: { ...e1, x: 2 } as never } }, vp, 'pt');
    expect(sheetCacheStats.parts().misses).toBe(m0 + 1);
  });
});
