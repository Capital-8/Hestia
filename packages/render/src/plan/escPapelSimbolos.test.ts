import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  legendaDaVista,
  linhasQuantitativoPreventivo,
  type Component,
  type ConjuntoSimbolos,
  type Familia,
  type Project,
} from '@hestia/model';
import {
  estatisticasSimbolosConjunto,
  quantitativosEletricosDoProjeto,
  resolverComponente,
  simbolosDoComponenteNoConjunto,
  simboloAtivoParaLegenda,
  zerarEstatisticasSimbolosConjunto,
} from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { LIGHT } from './types.ts';
import { mepSheetPartsOf, mepSheetSizeMm } from '../sheet/mepTables.ts';

interface Item {
  chave: string;
  familiaId: string;
  tipoId: string | null;
  larguraMm: number;
  alturaMm: number;
  env: Record<string, number>;
}

const ITENS: Item[] = [
  { chave: 'fam_caixa_4x2', familiaId: 'fam_caixa_4x2', tipoId: null, larguraMm: 3, alturaMm: 1.5, env: { L: 50, A: 100, P: 50 } },
  { chave: 'fam_luz_spot_embutir', familiaId: 'fam_luz_spot_embutir', tipoId: null, larguraMm: 3, alturaMm: 3, env: { L: 90, A: 85, P: 90 } },
  { chave: 'fam_luz_plafon', familiaId: 'fam_luz_plafon', tipoId: null, larguraMm: 8, alturaMm: 8, env: { L: 400, A: 80, P: 400 } },
  { chave: 'fam_luz_piso', familiaId: 'fam_luz_piso', tipoId: null, larguraMm: 7, alturaMm: 7, env: { L: 350, A: 1780, P: 350 } },
  { chave: 'fam_ponto_dados', familiaId: 'fam_ponto_dados', tipoId: null, larguraMm: 2.72, alturaMm: 3.24, env: { L: 80, A: 80, P: 50 } },
  { chave: 'fam_ponto_telefone', familiaId: 'fam_ponto_telefone', tipoId: null, larguraMm: 2.8, alturaMm: 3.2, env: { L: 80, A: 80, P: 50 } },
  { chave: 'fam_inc_detector_fumaca', familiaId: 'fam_inc_detector_fumaca', tipoId: null, larguraMm: 3.2, alturaMm: 3.2, env: { L: 100, A: 45, P: 100 } },
  { chave: 'fam_inc_detector_temperatura', familiaId: 'fam_inc_detector_temperatura', tipoId: null, larguraMm: 3.2, alturaMm: 3.2, env: { L: 100, A: 45, P: 100 } },
  { chave: 'fam_inc_acionador_manual', familiaId: 'fam_inc_acionador_manual', tipoId: null, larguraMm: 2.8, alturaMm: 2.8, env: { L: 90, A: 90, P: 50 } },
  { chave: 'fam_inc_avisador_sonoro', familiaId: 'fam_inc_avisador_sonoro', tipoId: null, larguraMm: 2.8, alturaMm: 2, env: { L: 100, A: 100, P: 60 } },
  { chave: 'fam_inc_central_alarme', familiaId: 'fam_inc_central_alarme', tipoId: null, larguraMm: 6, alturaMm: 2, env: { L: 300, A: 400, P: 100 } },
  { chave: 'fam_inc_bloco_emergencia', familiaId: 'fam_inc_bloco_emergencia', tipoId: null, larguraMm: 6, alturaMm: 2, env: { L: 275, A: 260, P: 70 } },
  { chave: 'fam_inc_suporte_extintor#parede', familiaId: 'fam_inc_suporte_extintor', tipoId: 'parede', larguraMm: 6, alturaMm: 5, env: { L: 300, A: 200, P: 250 } },
  { chave: 'fam_inc_suporte_extintor#piso', familiaId: 'fam_inc_suporte_extintor', tipoId: 'piso', larguraMm: 6, alturaMm: 7, env: { L: 300, A: 200, P: 350 } },
];

function familiaDe(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

let ordem = 0;
function projetoCom(item: Item): { p: Project; c: Component } {
  const p = createEmptyProject('esc-papel');
  const f = familiaDe(item.familiaId);
  p.componentFamilies = { [f.id]: f };
  const c: Component = {
    id: 'c1', kind: 'component', familyId: item.familiaId, typeId: item.tipoId,
    levelId: p.levels[0]!.id, order: ++ordem, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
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

describe('símbolos 2D de papel: mesmo tamanho em 1:50 e 1:100', () => {
  for (const item of ITENS) {
    it(`${item.chave}: ${item.larguraMm} × ${item.alturaMm} mm de papel nas duas escalas`, () => {
      const { p, c } = projetoCom(item);
      const conjunto = conjuntoPadraoDoPrograma();
      const em50 = caixaEmPapel(simbolosDePlanta(p, c, '#111', 'medium', '#fff', 50, conjunto), 50);
      const em100 = caixaEmPapel(simbolosDePlanta(p, c, '#111', 'medium', '#fff', 100, conjunto), 100);
      expect(em50.largura).toBeCloseTo(item.larguraMm, 3);
      expect(em50.altura).toBeCloseTo(item.alturaMm, 3);
      expect(em100.largura).toBeCloseTo(item.larguraMm, 3);
      expect(em100.altura).toBeCloseTo(item.alturaMm, 3);
      expect(em50.largura).toBeCloseTo(em100.largura, 6);
      expect(em50.altura).toBeCloseTo(em100.altura, 6);
      // O símbolo resolveu pelo desenho do conjunto e substitui a geometria automática.
      const simbolo = simbolosDoComponenteNoConjunto(p, c, conjunto, 100)!;
      expect(simbolo).toHaveLength(1);
      expect(simbolo[0]!.substituiGeometria).toBe(true);
    });
  }
});

describe('3D e quantitativos não mudam com o desenho de papel', () => {
  it('dimensões reais das famílias continuam as mesmas', () => {
    for (const item of ITENS) {
      const { p, c } = projetoCom(item);
      const res = resolverComponente(p, c);
      for (const [nome, valor] of Object.entries(item.env)) expect(res.env[nome], `${item.chave}.${nome}`).toBe(valor);
      expect(res.pecas.length + (res.corpos?.length ?? 0), item.chave).toBeGreaterThan(0);
    }
  });

  it('quantitativos elétricos e do preventivo contam as mesmas peças', () => {
    const eletrico = createEmptyProject('qtd-eletrica');
    const eletricos = ITENS.filter((i) => !i.familiaId.startsWith('fam_inc_'));
    for (const item of eletricos) {
      const f = familiaDe(item.familiaId);
      eletrico.componentFamilies = { ...(eletrico.componentFamilies ?? {}), [f.id]: f };
      eletrico.elements[`c${Object.keys(eletrico.elements).length}`] = {
        id: `c${Object.keys(eletrico.elements).length}`, kind: 'component', familyId: item.familiaId, typeId: item.tipoId,
        levelId: eletrico.levels[0]!.id, order: ordem++, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c',
      };
    }
    const q = quantitativosEletricosDoProjeto(eletrico);
    expect(q.pontos).toEqual({ tomadas: 0, interruptores: 0, luminarias: 3, outros: 0 });
    expect(q.caixas.map((l) => [l.familiaId, l.quantidade])).toEqual([['fam_caixa_4x2', 1]]);
    expect(q.outros.map((l) => [l.familiaId, l.quantidade]).sort()).toEqual([['fam_ponto_dados', 1], ['fam_ponto_telefone', 1]]);

    const preventivo = createEmptyProject('qtd-preventivo');
    for (const item of ITENS.filter((i) => i.familiaId.startsWith('fam_inc_'))) {
      const f = familiaDe(item.familiaId);
      preventivo.componentFamilies = { ...(preventivo.componentFamilies ?? {}), [f.id]: f };
      const id = `p${Object.keys(preventivo.elements).length}`;
      preventivo.elements[id] = {
        id, kind: 'component', familyId: item.familiaId, typeId: item.tipoId,
        levelId: preventivo.levels[0]!.id, order: ordem++, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id,
      };
    }
    const linhas = linhasQuantitativoPreventivo(preventivo).filter((l) => l.unidade === 'un');
    const contagem = Object.fromEntries(linhas.map((l) => [`${l.familiaId}#${l.tipoId}`, l.quantidade]));
    expect(contagem).toEqual({
      'fam_inc_detector_fumaca#dn20': 1,
      'fam_inc_detector_temperatura#dn20': 1,
      'fam_inc_acionador_manual#dn20': 1,
      'fam_inc_avisador_sonoro#dn20': 1,
      'fam_inc_central_alarme#dn20': 1,
      'fam_inc_bloco_emergencia#dn20': 1,
      'fam_inc_suporte_extintor#parede': 1,
      'fam_inc_suporte_extintor#piso': 1,
    });
  });
});

describe('legenda elétrica acompanha o desenho de papel', () => {
  it('todas as famílias novas resolvem o símbolo do conjunto padrão na legenda', () => {
    const p = createEmptyProject('legenda');
    const conjunto = conjuntoPadraoDoPrograma();
    for (const item of ITENS) {
      const f = familiaDe(item.familiaId);
      p.componentFamilies = { ...(p.componentFamilies ?? {}), [f.id]: f };
      const id = `l${Object.keys(p.elements).length}`;
      p.elements[id] = {
        id, kind: 'component', familyId: item.familiaId, typeId: item.tipoId,
        levelId: p.levels[0]!.id, order: ordem++, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id,
      };
    }
    const chaves = new Set(legendaDaVista(p, 'lv_0').map((i) => i.chave ?? i.familiaId));
    for (const chave of ['fam_caixa_4x2', 'fam_ponto_dados', 'fam_ponto_telefone', 'fam_luz_spot_embutir', 'fam_luz_plafon', 'fam_luz_piso']) {
      expect(chaves.has(chave), chave).toBe(true);
    }
    for (const item of ITENS) {
      const simbolo = simboloAtivoParaLegenda(p, item.familiaId, conjunto);
      expect(simbolo, item.familiaId).not.toBeNull();
      expect(simbolo!.primitivos.length, item.familiaId).toBeGreaterThan(0);
    }
  });

  it('os nomes das luminárias antigas saem nos sete idiomas', () => {
    const p = createEmptyProject('legenda-idiomas');
    const f = familiaDe('fam_luz_piso');
    p.componentFamilies = { [f.id]: f };
    p.elements.c1 = {
      id: 'c1', kind: 'component', familyId: f.id, typeId: null, levelId: p.levels[0]!.id,
      order: ordem++, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
    };
    const view = { kind: 'mepLegend' as const, levelId: p.levels[0]!.id };
    const vp = { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view)!, scale: 100 };
    const nomes = {
      pt: 'Luminária de piso', en: 'Floor lamp', es: 'Luminaria de pie', de: 'Stehleuchte',
      fr: 'Lampadaire', it: 'Lampada da terra', pl: 'Lampa podłogowa',
    } as const;
    for (const lang of Object.keys(nomes) as Array<keyof typeof nomes>) {
      expect(mepSheetPartsOf(p, vp, view, lang).texts.map((t) => t.text), lang).toContain(nomes[lang]);
    }
  });
});

describe('fluidez dos símbolos de papel na planta grande', () => {
  it('300 componentes: cálculo uma vez por desenho e escala; mover, inserir e redesenhar não recalculam os outros', () => {
    const p = createEmptyProject('fluidez-esc-papel');
    const familias: Record<string, Familia> = {};
    for (const item of ITENS) {
      if (!familias[item.familiaId]) familias[item.familiaId] = familiaDe(item.familiaId);
    }
    p.componentFamilies = familias;
    for (let i = 0; i < 300; i++) {
      const item = ITENS[i % ITENS.length]!;
      p.elements[`c${i}`] = {
        id: `c${i}`, kind: 'component', familyId: item.familiaId, typeId: item.tipoId, levelId: 'lv_0',
        order: i + 1, x: (i % 20) * 2 + 1, y: Math.floor(i / 20) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
      };
    }
    const base = conjuntoPadraoDoPrograma();
    const conjunto: ConjuntoSimbolos = {
      id: 'fluidez_papel', nome: 'Fluidez', origem: 'escritorio', escala: 'papel',
      desenhos: structuredClone(base.desenhos),
    };
    p.conjuntosSimbolos = [conjunto];
    p.settings.conjuntoSimbolosId = conjunto.id;
    const s = new ProjectStore(p);
    const ops = (escala: number) => componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala, conjuntoSimbolos: conjunto });

    zerarEstatisticasSimbolosConjunto();
    const t0 = performance.now();
    ops(50);
    const msInicial = performance.now() - t0;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: ITENS.length, acertos: 300 - ITENS.length });

    zerarEstatisticasSimbolosConjunto();
    const tQuente = performance.now();
    for (let i = 0; i < 20; i++) ops(50);
    const quente = performance.now() - tQuente;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    // Outra escala: um cálculo por desenho (não por peça), 14 no total.
    zerarEstatisticasSimbolosConjunto();
    ops(100);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: ITENS.length, acertos: 300 - ITENS.length });

    // Mover c0: só ele passa pelo resolvedor; os outros 299 ficam como estavam.
    const outros = new Map(Array.from({ length: 299 }, (_, i) => [`c${i + 1}`, s.project.elements[`c${i + 1}`] as Component]));
    zerarEstatisticasSimbolosConjunto();
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    ops(50);
    const msMove = performance.now() - tMove;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });
    for (const [id, c] of outros) expect(s.project.elements[id]).toBe(c);

    // Inserir uma peça igual reaproveita o desenho em cache.
    zerarEstatisticasSimbolosConjunto();
    const item0 = ITENS[0]!;
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: item0.familiaId, typeId: item0.tipoId, levelId: 'lv_0',
        x: 50, y: 50, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      },
    });
    ops(50);
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });

    // Desfazer/refazer usam os mesmos caches.
    zerarEstatisticasSimbolosConjunto();
    s.undo();
    ops(50);
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    zerarEstatisticasSimbolosConjunto();
    s.redo();
    ops(50);
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] símbolos de papel 300 pontos: inicial ${msInicial.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms`);
    expect(msInicial).toBeLessThan(8000);
    expect(quente).toBeLessThan(800);
    expect(msMove).toBeLessThan(5000);
  }, 60_000);
});
