import { pointInRing } from '@hestia/geom';
import {
  ProjectStore,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type ConjuntoSimbolos,
  type Familia,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps, estatisticasChamadaPreventivaPlanta, zerarEstatisticasChamadaPreventivaPlanta } from './planComponents.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { estatisticasBaloesDasChamadas, posicionarBaloesDasChamadas, zerarEstatisticasBaloesDasChamadas, type PecasChamada } from './planChamadasPreventivo.ts';
import { LIGHT, type FillOp, type LabelOp, type StrokeOp } from './types.ts';

interface Caixa { minX: number; minY: number; maxX: number; maxY: number }

const familiaDe = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};

let ordem = 0;
function cena(familiaId: string, tipoId: string | null, extra: Partial<Component> = {}): { p: Project; c: Component } {
  const p = createEmptyProject('r2-prancha');
  const f = familiaDe(familiaId);
  p.componentFamilies = { [f.id]: f };
  const c: Component = {
    id: 'c1', kind: 'component', familyId: familiaId, typeId: tipoId,
    levelId: p.levels[0]!.id, order: ++ordem, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1',
    ...extra,
  };
  p.elements[c.id] = c;
  return { p, c };
}

const ops = (p: Project, escala: number, conjunto?: ConjuntoSimbolos) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, {
    escala,
    conjuntoSimbolos: conjunto ?? conjuntoPadraoDoPrograma(),
  });

function caixaEmPapel(strokes: readonly StrokeOp[], escala: number): { largura: number; altura: number } {
  const pts = strokes.flatMap((s) => s.pts);
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return {
    largura: ((Math.max(...xs) - Math.min(...xs)) * 1000) / escala,
    altura: ((Math.max(...ys) - Math.min(...ys)) * 1000) / escala,
  };
}

describe('D17: sigla do preventivo nunca maior que o contorno nem menor que 1,4 mm de papel', () => {
  const SIMBOLOS = [
    { familiaId: 'fam_inc_extintor_pqs', tipoId: 'pqs6', sigla: 'PQS' },
    { familiaId: 'fam_inc_extintor_co2', tipoId: 'co2_4', sigla: 'CO2' },
    { familiaId: 'fam_inc_extintor_agua', tipoId: 'agua10', sigla: 'AP' },
    { familiaId: 'fam_inc_hidrante_abrigo', tipoId: 'hid_65', sigla: 'H' },
    { familiaId: 'fam_inc_hidrante_mangotinho', tipoId: 'mgt25', sigla: 'M' },
    { familiaId: 'fam_inc_hidrante_recalque', tipoId: 'rec65', sigla: 'RR' },
    { familiaId: 'fam_inc_detector_fumaca', tipoId: null, sigla: 'DF' },
    { familiaId: 'fam_inc_detector_temperatura', tipoId: null, sigla: 'DT' },
    { familiaId: 'fam_inc_acionador_manual', tipoId: null, sigla: 'AM' },
    { familiaId: 'fam_inc_avisador_sonoro', tipoId: null, sigla: 'AV' },
    { familiaId: 'fam_inc_central_alarme', tipoId: null, sigla: 'CA' },
    { familiaId: 'fam_inc_bloco_emergencia', tipoId: null, sigla: 'BE' },
    { familiaId: 'fam_inc_suporte_extintor', tipoId: 'parede', sigla: 'SE' },
    { familiaId: 'fam_inc_suporte_extintor', tipoId: 'piso', sigla: 'SE' },
  ] as const;

  for (const simbolo of SIMBOLOS) {
    it(`${simbolo.sigla} (${simbolo.familiaId}${simbolo.tipoId === null ? '' : `#${simbolo.tipoId}`}): corpo >= 1,4 mm e caixa 0,8 × 1,2 dentro do contorno`, () => {
      const { p } = cena(simbolo.familiaId, simbolo.tipoId);
      const fontes: number[] = [];
      for (const escala of [50, 100]) {
        const r = ops(p, escala);
        const rotulo = r.labels.find((l) => l.text === simbolo.sigla)!;
        expect(rotulo, simbolo.sigla).toBeDefined();
        expect(rotulo.papel?.fontMm, `${simbolo.sigla}: corpo`).toBeGreaterThanOrEqual(1.4);
        expect(rotulo.papel?.fontMm, `${simbolo.sigla}: teto`).toBeLessThanOrEqual(2.01);
        fontes.push(rotulo.papel!.fontMm!);
        const fonte = rotulo.papel!.fontMm!;
        // Caixa conservadora literal da fonte sem serifa (0,8 do corpo por caractere; 1,2 de altura).
        const meiaLargura = (simbolo.sigla.length * 0.8 * fonte * escala) / 2000;
        const meiaAltura = (1.2 * fonte * escala) / 2000;
        const cantos = [
          { x: rotulo.at.x - meiaLargura, y: rotulo.at.y - meiaAltura },
          { x: rotulo.at.x + meiaLargura, y: rotulo.at.y - meiaAltura },
          { x: rotulo.at.x + meiaLargura, y: rotulo.at.y + meiaAltura },
          { x: rotulo.at.x - meiaLargura, y: rotulo.at.y + meiaAltura },
        ];
        const aneis = r.strokes.filter((s) => s.closed && s.pts.length >= 3).map((s) => s.pts);
        expect(aneis.some((anel) => cantos.every((canto) => pointInRing(canto, anel))), `${simbolo.sigla}: saiu do contorno`).toBe(true);
      }
      expect(fontes[0]).toBeCloseTo(fontes[1]!, 6);
    });
  }
});

/** Caixa do texto em metros do modelo (mesma convenção da folha: 0,62 por caractere e 1,2 de altura). */
function caixaDoLabel(l: LabelOp): Caixa {
  const pp = l.papel!;
  const w = (l.text.length * pp.fontMm! * 0.62 * pp.escala) / 1000;
  const h = (pp.fontMm! * 1.2 * pp.escala) / 1000;
  const cx = l.center ? l.at.x : l.at.x + w / 2;
  const cy = l.center ? l.at.y : l.at.y + h / 2;
  return { minX: cx - w / 2, minY: cy - h / 2, maxX: cx + w / 2, maxY: cy + h / 2 };
}

function sobrepoe(a: Caixa, b: Caixa): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

function segmentoCruza(a: { x: number; y: number }, b: { x: number; y: number }, box: Caixa): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const recorta = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-15) return q >= -1e-12;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return recorta(-dx, a.x - box.minX) && recorta(dx, box.maxX - a.x)
    && recorta(-dy, a.y - box.minY) && recorta(dy, box.maxY - a.y)
    && t0 <= t1 + 1e-12;
}

const ESCALA = 100;
const RAIO_MM = 2.5;
const R_BI = (RAIO_MM * ESCALA) / 1000;

function circuloBI(centro: { x: number; y: number }): StrokeOp {
  return {
    pts: [
      { x: centro.x - R_BI, y: centro.y },
      { x: centro.x + R_BI, y: centro.y },
      { x: centro.x, y: centro.y + R_BI },
      { x: centro.x - R_BI, y: centro.y },
    ],
    closed: true, widthPx: 1, color: '#16181c', alpha: 1,
  };
}

describe('D18: anotação em área livre e linha de chamada sem cruzar texto de símbolo', () => {
  it('a anotação NI/P/H sai de cima do símbolo e das linhas de chamada', () => {
    const labels: LabelOp[] = [
      { at: { x: 0, y: 0 }, text: '1', center: true, papel: { escala: ESCALA, fontMm: 2.2 } },
      { at: { x: 0.4, y: -0.4 }, text: 'NI: 5 lx · P: 6 W · H: 2,20 m', papel: { escala: ESCALA, fontMm: 1.8 } },
      { at: { x: 1, y: -2 }, text: '2', center: true, papel: { escala: ESCALA, fontMm: 2.2 } },
    ];
    const strokes: StrokeOp[] = [
      circuloBI({ x: 0, y: 0 }),
      { pts: [{ x: -0.2, y: -0.15 }, { x: -0.5, y: -0.5 }], closed: false, widthPx: 1, color: '#16181c', alpha: 1 },
      circuloBI({ x: 1, y: -2 }),
      { pts: [{ x: 1, y: -1.75 }, { x: 1, y: 1 }], closed: false, widthPx: 1, color: '#16181c', alpha: 1 },
    ];
    const fills: FillOp[] = [];
    const pecas1: PecasChamada = {
      fills: [], strokes: [0, 1], labels: [0, 1], centroLabel: 0, raioMm: RAIO_MM,
    };
    const pecas2: PecasChamada = {
      fills: [], strokes: [2, 3], labels: [2], centroLabel: 2, raioMm: RAIO_MM,
    };
    const simbolo: Caixa = { minX: 1.2, minY: -0.35, maxX: 1.8, maxY: -0.2 };
    posicionarBaloesDasChamadas(
      fills, strokes, labels,
      [{ pecas: pecas1, fixa: false }, { pecas: pecas2, fixa: false }],
      [simbolo], ESCALA,
    );
    const anot = caixaDoLabel(labels[1]!);
    expect(sobrepoe(anot, simbolo), 'anotação não sobrepõe o símbolo').toBe(false);
    expect(sobrepoe(anot, caixaDoLabel(labels[0]!)), 'anotação não sobrepõe o balão próprio').toBe(false);
    for (const s of strokes) {
      if (!s.closed && s.pts.length === 2) {
        expect(segmentoCruza(s.pts[0]!, s.pts[1]!, anot), 'anotação não cruza linha de chamada').toBe(false);
      }
    }
  });

  it('a linha de chamada de um balão é afastada do texto de outro símbolo', () => {
    const labels: LabelOp[] = [
      { at: { x: 1, y: 0.6 }, text: '1', center: true, papel: { escala: ESCALA, fontMm: 2.2 } },
      { at: { x: 0.4, y: 0.24 }, text: 'DF', center: true, papel: { escala: ESCALA, fontMm: 1.6 } },
    ];
    const strokes: StrokeOp[] = [
      circuloBI({ x: 1, y: 0.6 }),
      { pts: [{ x: 1 - (0.25 * 1) / Math.hypot(1, 0.6), y: 0.6 - (0.25 * 0.6) / Math.hypot(1, 0.6) }, { x: 0, y: 0 }], closed: false, widthPx: 1, color: '#16181c', alpha: 1 },
    ];
    const pecas: PecasChamada = { fills: [], strokes: [0, 1], labels: [0], centroLabel: 0, raioMm: RAIO_MM };
    const simbolo: Caixa = { minX: 0.2, minY: 0.05, maxX: 0.6, maxY: 0.45 };
    posicionarBaloesDasChamadas([], strokes, labels, [{ pecas, fixa: false }], [simbolo], ESCALA);
    const textoDF = caixaDoLabel(labels[1]!);
    const chamada = strokes.find((s) => !s.closed && s.pts.length === 2)!;
    expect(segmentoCruza(chamada.pts[0]!, chamada.pts[1]!, textoDF), 'linha de chamada cruza o texto DF').toBe(false);
  });

  it('balão fixo posicionado à mão não se move e o automático vizinho desvia dele', () => {
    const labels: LabelOp[] = [
      { at: { x: 0.31, y: 0 }, text: '1', center: true, papel: { escala: ESCALA, fontMm: 2.2 } },
      { at: { x: 0, y: 0 }, text: '2', center: true, papel: { escala: ESCALA, fontMm: 2.2 } },
    ];
    const strokes: StrokeOp[] = [
      circuloBI({ x: 0.31, y: 0 }),
      circuloBI({ x: 0, y: 0 }),
    ];
    const auto: PecasChamada = { fills: [], strokes: [0], labels: [0], centroLabel: 0, raioMm: RAIO_MM };
    const fixa: PecasChamada = { fills: [], strokes: [1], labels: [1], centroLabel: 1, raioMm: RAIO_MM };
    const simbolo: Caixa = { minX: -0.05, minY: -0.05, maxX: 0.05, maxY: 0.05 };
    posicionarBaloesDasChamadas(
      [], strokes, labels,
      [{ pecas: auto, fixa: false }, { pecas: fixa, fixa: true }],
      [simbolo], ESCALA,
    );
    expect(labels[1]!.at).toEqual({ x: 0, y: 0 });
    expect(labels[0]!.at).not.toEqual({ x: 0.31, y: 0 });
    expect(Math.hypot(labels[0]!.at.x - labels[1]!.at.x, labels[0]!.at.y - labels[1]!.at.y)).toBeGreaterThanOrEqual(2 * R_BI - 1e-9);
  });

  it('200 balões em meio a 600 símbolos: busca indexada faz poucas comparações', () => {
    const labels: LabelOp[] = [];
    const strokes: StrokeOp[] = [];
    const simbolos: Caixa[] = [];
    for (let i = 0; i < 600; i++) {
      const x = (i % 30) * 0.2;
      const y = Math.floor(i / 30) * 0.2;
      simbolos.push({ minX: x - 0.04, minY: y - 0.04, maxX: x + 0.04, maxY: y + 0.04 });
      labels.push({ at: { x, y }, text: 'S', center: true, papel: { escala: ESCALA, fontMm: 1.8 } });
    }
    const pendentes: Array<{ pecas: PecasChamada; fixa: boolean }> = [];
    for (let i = 0; i < 200; i++) {
      const x = 0.1 + (i % 20) * 0.22;
      const y = 0.1 + Math.floor(i / 20) * 0.22;
      labels.push({ at: { x, y }, text: String(i + 1), center: true, papel: { escala: ESCALA, fontMm: 2.2 } });
      const idx = labels.length - 1;
      const sIdx = strokes.length;
      strokes.push(circuloBI({ x, y }));
      pendentes.push({
        pecas: { fills: [], strokes: [sIdx], labels: [idx], centroLabel: idx, raioMm: RAIO_MM },
        fixa: false,
      });
    }
    zerarEstatisticasBaloesDasChamadas();
    const t0 = performance.now();
    posicionarBaloesDasChamadas([], strokes, labels, pendentes, simbolos, ESCALA);
    const ms = performance.now() - t0;
    const comparacoes = estatisticasBaloesDasChamadas().comparacoes;
    console.log(`[balões] 200 balões: ${comparacoes} comparações em ${ms.toFixed(1)} ms`);
    expect(comparacoes).toBeLessThan(500_000);
  });

  it('a anotação do bloco de emergência não cobre central/avisador nem as linhas de chamada', () => {
    const p = createEmptyProject('d18-planta');
    const ids = ['fam_inc_bloco_emergencia', 'fam_inc_central_alarme', 'fam_inc_avisador_sonoro'] as const;
    p.componentFamilies = {};
    for (const id of ids) p.componentFamilies[id] = familiaDe(id);
    const colocar = (id: string, familyId: string, x: number, y: number): void => {
      p.elements[id] = {
        id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: ++ordem,
        x, y, z: 0, rotation: 0, mirrored: false, mark: id,
      };
    };
    colocar('be', 'fam_inc_bloco_emergencia', 0.5, 0.5);
    colocar('ca', 'fam_inc_central_alarme', 2.3, 0.7);
    colocar('av', 'fam_inc_avisador_sonoro', 3.1, 0.3);
    const r = ops(p, ESCALA, conjuntoPadraoDoPrograma());
    const anot = r.labels.find((l) => l.text.startsWith('NI:'))!;
    expect(anot).toBeDefined();
    const caixaAnot = caixaDoLabel(anot);
    for (const c of Object.values(p.elements)) {
      if (c.kind !== 'component') continue;
      const simb = simbolosDePlanta(p, c, '#111', 'medium', '#fff', ESCALA, conjuntoPadraoDoPrograma());
      const pts = simb.strokes.flatMap((s) => s.pts);
      const caixaSimb: Caixa = {
        minX: Math.min(...pts.map((q) => q.x)), minY: Math.min(...pts.map((q) => q.y)),
        maxX: Math.max(...pts.map((q) => q.x)), maxY: Math.max(...pts.map((q) => q.y)),
      };
      expect(sobrepoe(caixaAnot, caixaSimb), `anotação cobre o símbolo ${c.id}`).toBe(false);
    }
    for (const s of r.strokes) {
      if (!s.closed && s.pts.length === 2) {
        expect(segmentoCruza(s.pts[0]!, s.pts[1]!, caixaAnot), 'anotação cruza linha de chamada').toBe(false);
      }
    }
  });
});

describe('D19: pontos elétricos de dados e telefone no mecanismo de papel', () => {
  const PECAS = [
    { nome: 'dados', familiaId: 'fam_ponto_dados', larguraMm: 2.72, alturaMm: 3.24 },
    { nome: 'telefone', familiaId: 'fam_ponto_telefone', larguraMm: 2.8, alturaMm: 3.2 },
  ] as const;

  for (const peca of PECAS) {
    it(`${peca.nome}: desenho do conjunto em papel, ${peca.larguraMm} × ${peca.alturaMm} mm nas duas escalas`, () => {
      const conjunto = conjuntoPadraoDoPrograma();
      expect(conjunto.desenhos[peca.familiaId]).toBeDefined();
      const { p, c } = cena(peca.familiaId, null);
      const em50 = caixaEmPapel(simbolosDePlanta(p, c, '#111', 'medium', '#fff', 50, conjunto).strokes, 50);
      const em100 = caixaEmPapel(simbolosDePlanta(p, c, '#111', 'medium', '#fff', 100, conjunto).strokes, 100);
      expect(em50.largura).toBeCloseTo(peca.larguraMm, 3);
      expect(em50.altura).toBeCloseTo(peca.alturaMm, 3);
      expect(em100.largura).toBeCloseTo(peca.larguraMm, 3);
      expect(em100.altura).toBeCloseTo(peca.alturaMm, 3);
      expect(em50.largura).toBeCloseTo(em100.largura, 6);
      expect(em50.altura).toBeCloseTo(em100.altura, 6);
    });
  }
});

describe('fluidez dos símbolos e chamadas do preventivo em cenário grande', () => {
  it('300 componentes: redesenhar, mover ou inserir um não recalcula os outros; teto folgado', () => {
    const p = createEmptyProject('r2-prancha-fluidez');
    const ids = [
      'fam_inc_extintor_pqs', 'fam_inc_hidrante_abrigo', 'fam_inc_detector_fumaca',
      'fam_inc_acionador_manual', 'fam_inc_bloco_emergencia', 'fam_inc_central_alarme',
      'fam_ponto_dados', 'fam_ponto_telefone',
    ] as const;
    const tipos: Record<string, string | null> = {
      fam_inc_extintor_pqs: 'pqs6', fam_inc_hidrante_abrigo: 'hid_65',
      fam_inc_detector_fumaca: null, fam_inc_acionador_manual: null,
      fam_inc_bloco_emergencia: null, fam_inc_central_alarme: null,
      fam_ponto_dados: null, fam_ponto_telefone: null,
    };
    const familias: Record<string, Familia> = {};
    for (const id of ids) familias[id] = familiaDe(id);
    p.componentFamilies = familias;
    for (let i = 0; i < 300; i++) {
      const familiaId = ids[i % ids.length]!;
      p.elements[`c${i}`] = {
        id: `c${i}`, kind: 'component', familyId: familiaId, typeId: tipos[familiaId]!,
        levelId: 'lv_0', order: i + 1,
        x: (i % 20) * 3 + 1, y: Math.floor(i / 20) * 3 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
      };
    }
    const s = new ProjectStore(p);
    const desenhar = () => ops(s.project, 50, conjuntoPadraoDoPrograma());
    zerarEstatisticasChamadaPreventivaPlanta();
    const t0 = performance.now();
    desenhar();
    const msInicial = performance.now() - t0;
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(226);

    zerarEstatisticasChamadaPreventivaPlanta();
    const tQuente = performance.now();
    for (let i = 0; i < 10; i++) desenhar();
    const msQuente = performance.now() - tQuente;
    expect(estatisticasChamadaPreventivaPlanta()).toEqual({ calculos: 0, acertos: 2260 });

    const antes = new Map(Array.from({ length: 300 }, (_, i) => [`c${i}`, s.project.elements[`c${i}`] as Component]));
    zerarEstatisticasChamadaPreventivaPlanta();
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    desenhar();
    const msMove = performance.now() - tMove;
    expect(estatisticasChamadaPreventivaPlanta()).toEqual({ calculos: 1, acertos: 225 });
    for (let i = 1; i < 300; i++) expect(s.project.elements[`c${i}`]).toBe(antes.get(`c${i}`));

    zerarEstatisticasChamadaPreventivaPlanta();
    const tInserir = performance.now();
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: 'fam_inc_bloco_emergencia', typeId: null, levelId: 'lv_0',
        x: 80, y: 80, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      },
    });
    desenhar();
    const msInserir = performance.now() - tInserir;
    expect(estatisticasChamadaPreventivaPlanta()).toEqual({ calculos: 1, acertos: 226 });

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] r2-prancha 300 pontos: inicial ${msInicial.toFixed(1)} ms, 10 quadros ${msQuente.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms, inserir ${msInserir.toFixed(1)} ms`);
    expect(msInicial).toBeLessThan(8000);
    expect(msQuente).toBeLessThan(2000);
    expect(msMove).toBeLessThan(5000);
    expect(msInserir).toBeLessThan(5000);
  }, 60_000);
});
