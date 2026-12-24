import { describe, expect, it } from 'vitest';
import {
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  makePlanView,
  makeRoom,
  makeWall,
  meiaAlturaLetraMm,
  type Component,
  type Familia,
  type Project,
  type SheetViewport,
} from '@hestia/model';
import { componentsPlanOps } from './planComponents.ts';
import { posicionarBaloesDasChamadas, type PecasChamada } from './planChamadasPreventivo.ts';
import { LIGHT, type LabelOp, type StrokeOp } from './types.ts';
import { planPartsOf } from '../sheet/viewports.ts';
import { legendaPreventivoPartsOf, legendaPreventivoSizeMm } from '../sheet/preventivo/legendaPreventivo.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';
import { resolveRooms } from '@hestia/engine';
import { pointInPolygon } from '@hestia/geom';

const ESCALA = 100;
const RAIO_MM = 2.5;
const rModelo = (RAIO_MM * ESCALA) / 1000;

function circulo(centro: { x: number; y: number }, r = rModelo): { x: number; y: number }[] {
  return Array.from({ length: 24 }, (_, i) => {
    const a = (2 * Math.PI * i) / 24;
    return { x: centro.x + r * Math.cos(a), y: centro.y + r * Math.sin(a) };
  });
}

function criarBaloes(itens: Array<{ centro: { x: number; y: number }; ancora: { x: number; y: number }; fixa?: boolean }>) {
  const labels: LabelOp[] = [];
  const strokes: StrokeOp[] = [];
  const pendentes: Array<{ pecas: PecasChamada; fixa: boolean }> = [];
  itens.forEach((item, i) => {
    const idx = labels.length;
    labels.push({ at: { ...item.centro }, text: String(i + 1), center: true, centroVertical: true, papel: { escala: ESCALA, fontMm: 2.2 } });
    const cIdx = strokes.length;
    strokes.push({ pts: circulo(item.centro), closed: true, widthPx: 1, color: '#111', alpha: 1 });
    const dx = item.ancora.x - item.centro.x;
    const dy = item.ancora.y - item.centro.y;
    const d = Math.hypot(dx, dy);
    const inicio = d > rModelo ? { x: item.centro.x + (dx / d) * rModelo, y: item.centro.y + (dy / d) * rModelo } : item.centro;
    strokes.push({ pts: [inicio, item.ancora], closed: false, widthPx: 1, color: '#111', alpha: 1 });
    pendentes.push({
      pecas: { fills: [], strokes: [cIdx, cIdx + 1], labels: [idx], centroLabel: idx, raioMm: RAIO_MM },
      fixa: item.fixa === true,
    });
  });
  return { labels, strokes, pendentes };
}

function criarProjeto(familiasIds: string[], componentes: Array<{ id: string; familiaId: string; typeId: string | null; x: number; y: number; extra?: Partial<Component> }>): Project {
  const p = createEmptyProject('posicionamento');
  const fams: Record<string, Familia> = {};
  for (const id of familiasIds) fams[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = fams;
  const anel = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }];
  anel.forEach((a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: i + 1 };
  });
  p.planViews = [makePlanView({ id: 'pv_prev', levelId: 'lv_0', name: 'Preventivo', discipline: 'preventivo' })];
  componentes.forEach((c, i) => {
    p.elements[c.id] = {
      id: c.id, kind: 'component', familyId: c.familiaId, typeId: c.typeId, levelId: 'lv_0', order: i + 1,
      x: c.x, y: c.y, z: 0, rotation: 0, mirrored: false, mark: c.id,
      ...c.extra,
    } as Component;
  });
  return p;
}

const opsDe = (p: Project) => componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: ESCALA });

function segmentosSeCruzam(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }, d: { x: number; y: number }): boolean {
  const eps = 1e-12;
  const o = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }): number =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = o(a, b, c); const o2 = o(a, b, d); const o3 = o(c, d, a); const o4 = o(c, d, b);
  return ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps));
}

describe('balões automáticos: limite do quadro, folga e linhas sem cruzamento', () => {
  it('o balão automático fora do quadro é trazido inteiro para dentro; o posicionado à mão não se move', () => {
    const quadro = { minX: 0, minY: 0, maxX: 2, maxY: 2 };
    const auto = criarBaloes([{ centro: { x: 1.95, y: 1.2 }, ancora: { x: 1.7, y: 1 } }]);
    posicionarBaloesDasChamadas([], auto.strokes, auto.labels, auto.pendentes, [], ESCALA, quadro);
    const cAuto = auto.labels[0]!.at;
    expect(cAuto.x - rModelo).toBeGreaterThanOrEqual(quadro.minX - 1e-9);
    expect(cAuto.x + rModelo).toBeLessThanOrEqual(quadro.maxX + 1e-9);
    expect(cAuto.y - rModelo).toBeGreaterThanOrEqual(quadro.minY - 1e-9);
    expect(cAuto.y + rModelo).toBeLessThanOrEqual(quadro.maxY + 1e-9);

    const fixo = criarBaloes([{ centro: { x: 1.95, y: 1.2 }, ancora: { x: 1.7, y: 1 }, fixa: true }]);
    posicionarBaloesDasChamadas([], fixo.strokes, fixo.labels, fixo.pendentes, [], ESCALA, quadro);
    expect(fixo.labels[0]!.at).toEqual({ x: 1.95, y: 1.2 });
  });

  it('cinco balões amontoados ficam separados com folga de papel e sem linhas de chamada cruzadas', () => {
    const ancoras = [
      { x: 1, y: 1 }, { x: 1.08, y: 1.04 }, { x: 0.92, y: 1.05 }, { x: 1.04, y: 0.94 }, { x: 0.96, y: 0.92 },
    ];
    const itens = ancoras.map((ancora) => ({ ancora, centro: { x: ancora.x + 0.09, y: ancora.y + 0.05 } }));
    const { labels, strokes, pendentes } = criarBaloes(itens);
    posicionarBaloesDasChamadas([], strokes, labels, pendentes, [], ESCALA);
    const folgaModelo = (1 * ESCALA) / 1000;
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const dx = Math.abs(labels[i]!.at.x - labels[j]!.at.x);
        const dy = Math.abs(labels[i]!.at.y - labels[j]!.at.y);
        expect(Math.max(dx, dy), `${i} x ${j}`).toBeGreaterThanOrEqual(2 * rModelo + folgaModelo - 1e-9);
      }
    }
    const linhas = pendentes.map((p) => strokes[p.pecas.strokes[1]!]!);
    for (let i = 0; i < linhas.length; i++) {
      for (let j = i + 1; j < linhas.length; j++) {
        const a = linhas[i]!; const b = linhas[j]!;
        expect(segmentosSeCruzam(a.pts[0]!, a.pts[1]!, b.pts[0]!, b.pts[1]!), `${i} x ${j}`).toBe(false);
      }
    }
  });
});

describe('texto centralizado pela altura real da letra', () => {
  it('na legenda, números e siglas ficam com o centro da letra no centro do círculo/símbolo', () => {
    const fams = [
      'fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_detector_fumaca', 'fam_inc_detector_temperatura',
      'fam_inc_acionador_manual', 'fam_inc_avisador_sonoro', 'fam_inc_central_alarme', 'fam_inc_bloco_emergencia',
    ];
    const p = criarProjeto(fams, fams.map((f, i) => ({ id: `c${i}`, familiaId: f, typeId: null, x: 1 + i, y: 2 })));
    const view = { kind: 'mepLegend' as const, part: 'fire' as const };
    const vp = { id: 'vp', view, at: { x: 20, y: 20 }, size: legendaPreventivoSizeMm(p, view, 'pt'), scale: 100 };
    const parts = legendaPreventivoPartsOf(p, vp, view, 'pt');
    const siglas = ['PQS', 'CO2', 'DF', 'DT', 'AM', 'AV', 'CA', 'BE'];
    const fechados = parts.paths.filter((s) => s.closed && s.pts.length >= 4).map((s) => {
      const xs = s.pts.map((q) => q.x); const ys = s.pts.map((q) => q.y);
      return { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs) };
    });
    for (const sigla of siglas) {
      const t = parts.texts.find((x) => x.text === sigla)!;
      expect(t, sigla).toBeDefined();
      const perto = fechados.map((c) => ({ c, d: Math.hypot(c.cx - t.at.x, c.cy - (t.at.y + meiaAlturaLetraMm(t.sizeMm))) }))
        .sort((a, b) => a.d - b.d);
      expect(perto[0]!.d, sigla).toBeLessThan(3);
      const alvo = perto[0]!.c;
      expect(t.at.y, sigla).toBeCloseTo(alvo.cy - meiaAlturaLetraMm(t.sizeMm), 4);
    }
    const n = parts.texts.find((x) => x.text === '1')!;
    expect(n).toBeDefined();
    const circ = fechados.filter((c) => Math.abs(c.cx - n.at.x) < 0.5 && Math.hypot(c.cx - n.at.x, c.cy - (n.at.y + meiaAlturaLetraMm(n.sizeMm))) < 1);
    expect(circ.length).toBeGreaterThan(0);
    expect(n.at.y).toBeCloseTo(circ[0]!.cy - meiaAlturaLetraMm(n.sizeMm), 4);
  });

  it('na planta, o número do balão e a sigla do símbolo usam a mesma meia altura de letra', () => {
    const p = criarProjeto(['fam_inc_extintor_pqs'], [{ id: 'ext', familiaId: 'fam_inc_extintor_pqs', typeId: 'pqs6', x: 5, y: 4 }]);
    const r = opsDe(p);
    const numeroLabel = r.labels.find((l) => l.text === '1')!;
    const pqsLabel = r.labels.find((l) => l.text === 'PQS')!;
    expect(numeroLabel.centroVertical).toBe(true);
    expect(pqsLabel.centroVertical).toBe(true);
    const vp: SheetViewport = { id: 'vp', view: { kind: 'plan', levelId: 'lv_0', planId: 'pv_prev' }, at: { x: 20, y: 20 }, size: { w: 200, h: 160 }, scale: 50 };
    const parts = planPartsOf(p, 'lv_0', vp, 'pt', 'pv_prev');
    const numeros = parts.texts.filter((t) => /^\d+$/.test(t.text));
    expect(numeros.length).toBeGreaterThan(0);
    const pqs = parts.texts.find((t) => t.text === 'PQS')!;
    expect(pqs).toBeDefined();
    // O texto da prancha já foi recuado na linha de base pela meia altura real da letra.
    expect(parts.texts.filter((t) => t.text === 'PQS').every((t) => t.at.y < 20 + 160)).toBe(true);
    const fechados = parts.paths.filter((s) => s.closed && s.pts.length >= 4).map((s) => {
      const xs = s.pts.map((q) => q.x); const ys = s.pts.map((q) => q.y);
      return { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    });
    const alvo = fechados.filter((c) => c.w > 1 && c.w < 8 && c.h > 1 && c.h < 8 && Math.hypot(c.cx - pqs.at.x, c.cy - (pqs.at.y + meiaAlturaLetraMm(pqs.sizeMm))) < 5)
      .sort((a, b) => Math.abs(a.w - a.h) - Math.abs(b.w - b.h))[0]!;
    expect(alvo, 'símbolo do extintor').toBeDefined();
    expect(pqs.at.y).toBeCloseTo(alvo.cy - meiaAlturaLetraMm(pqs.sizeMm), 3);
    const n = numeros[0]!;
    const circ = fechados.filter((c) => Math.hypot(c.cx - n.at.x, c.cy - (n.at.y + meiaAlturaLetraMm(n.sizeMm))) < 3)
      .sort((a, b) => Math.abs(a.w - b.w) - Math.abs(b.w - a.w))[0]!;
    expect(circ).toBeDefined();
    expect(n.at.y).toBeCloseTo(circ.cy - meiaAlturaLetraMm(n.sizeMm), 3);
  });
});

describe('anotação da luminária procura área livre também nas linhas da arquitetura', () => {
  it('sai de cima de uma linha vertical de parede', () => {
    const labels: LabelOp[] = [
      { at: { x: 0, y: 5 }, text: '1', center: true, centroVertical: true, papel: { escala: ESCALA, fontMm: 2.2 } },
    ];
    const strokes: StrokeOp[] = [
      { pts: circulo({ x: 0, y: 5 }), closed: true, widthPx: 1, color: '#111', alpha: 1 },
      { pts: [{ x: 0.25, y: 5 }, { x: 0, y: 4 }], closed: false, widthPx: 1, color: '#111', alpha: 1 },
    ];
    const anot: LabelOp = {
      at: { x: 0.2, y: 4.5 }, text: 'NI: 5 lx · P: 6 W · H: 2,20 m', papel: { escala: ESCALA, fontMm: 1.8 },
    };
    labels.push(anot);
    const pecas: PecasChamada = { fills: [], strokes: [0, 1], labels: [0, 1], centroLabel: 0, raioMm: RAIO_MM };
    const larg = anot.text.length * 1.8 * 0.62 * ESCALA / 1000;
    const alt = 1.8 * 1.2 * ESCALA / 1000;
    const segmento = { a: { x: anot.at.x + larg / 2, y: anot.at.y - 0.5 }, b: { x: anot.at.x + larg / 2, y: anot.at.y + alt + 0.5 } };
    posicionarBaloesDasChamadas([], strokes, labels, [{ pecas, fixa: false }], [], ESCALA, { minX: -20, minY: -20, maxX: 20, maxY: 20 }, [segmento]);
    const movida = labels[1]!;
    const dentro = (p: { x: number; y: number }): boolean =>
      p.x >= movida.at.x && p.x <= movida.at.x + larg && p.y >= movida.at.y && p.y <= movida.at.y + alt;
    // Amostra o segmento: nenhum ponto dentro da caixa da anotação.
    let cruzou = false;
    for (let i = 0; i <= 200; i++) {
      const u = i / 200;
      const q = { x: segmento.a.x + (segmento.b.x - segmento.a.x) * u, y: segmento.a.y + (segmento.b.y - segmento.a.y) * u };
      if (dentro(q)) { cruzou = true; break; }
    }
    expect(cruzou).toBe(false);
  });
});

function caixasSeSobrepoem(a: { minX: number; minY: number; maxX: number; maxY: number }, b: { minX: number; minY: number; maxX: number; maxY: number }): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

function distanciaAoSegmento(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x; const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-12 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

describe('balões do preventivo: acerto final da prancha A-109', () => {
  it('acionador e avisador empilhados saem para lados opostos, sem cobrir o nome do ambiente nem cruzar as linhas', () => {
    const p = criarProjeto(
      ['fam_inc_acionador_manual', 'fam_inc_avisador_sonoro'],
      [
        { id: 'acion', familiaId: 'fam_inc_acionador_manual', typeId: null, x: 2, y: 2 },
        { id: 'aviso', familiaId: 'fam_inc_avisador_sonoro', typeId: null, x: 2, y: 2 },
      ],
    );
    const antes = JSON.stringify(p.elements);
    const nomeAmbiente = { minX: 1.5, minY: 2.2, maxX: 4, maxY: 3 };
    const r = componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, {
      escala: 100,
      conjuntoSimbolos: conjuntoPadraoDoPrograma(),
    }, [nomeAmbiente]);
    expect(JSON.stringify(p.elements)).toBe(antes);
    const baloes = r.labels.filter((l) => /^\d+$/.test(l.text));
    expect(baloes).toHaveLength(2);
    const raio = 0.25;
    const caixas = baloes.map((l) => ({ minX: l.at.x - raio, minY: l.at.y - raio, maxX: l.at.x + raio, maxY: l.at.y + raio }));
    for (const c of caixas) expect(caixasSeSobrepoem(c, nomeAmbiente), 'balão não cobre o nome do ambiente').toBe(false);
    const a = baloes[0]!.at; const b = baloes[1]!.at;
    expect((a.x - 2) * (b.x - 2) + (a.y - 2) * (b.y - 2), 'balões em lados opostos do símbolo').toBeLessThan(0);
    const linhas = r.strokes.filter((s) => !s.closed && s.pts.length === 2);
    expect(linhas.length).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < linhas.length; i++) {
      for (let j = i + 1; j < linhas.length; j++) {
        const x = linhas[i]!; const y = linhas[j]!;
        expect(segmentosSeCruzam(x.pts[0]!, x.pts[1]!, y.pts[0]!, y.pts[1]!), 'linhas de chamada não se cruzam').toBe(false);
      }
    }
  });

  it('balão livre de paredes, placas e móveis, nessa ordem, com a linha fora das placas', () => {
    const centro = { x: 1, y: 0.6 };
    const ancora = { x: 0, y: 0 };
    const labels: LabelOp[] = [{ at: centro, text: '3', center: true, centroVertical: true, papel: { escala: 100, fontMm: 2.2 } }];
    const strokes: StrokeOp[] = [
      { pts: circulo(centro), closed: true, widthPx: 1, color: '#111', alpha: 1 },
      { pts: [{ x: centro.x - 0.25, y: centro.y }, ancora], closed: false, widthPx: 1, color: '#111', alpha: 1 },
    ];
    const pecas: PecasChamada = { fills: [], strokes: [0, 1], labels: [0], centroLabel: 0, raioMm: RAIO_MM };
    // Parede atravessando o balão padrão; placa no caminho da linha e também na posição candidata da esquerda;
    // móvel na posição candidata da direita. Os outros lados ficam livres, e a parede/depois placa/móvel mandam.
    const parede = { a: { x: 1, y: 0.2 }, b: { x: 1, y: 1 } };
    const placaLinha = { minX: -0.55, minY: 0.1, maxX: -0.1, maxY: 0.35 };
    const placaLado = { minX: -1.3, minY: 0.3, maxX: -0.7, maxY: 0.9 };
    const movelLado = { minX: 0.7, minY: -0.9, maxX: 1.3, maxY: -0.3 };
    posicionarBaloesDasChamadas([], strokes, labels, [{ pecas, fixa: false }], [], 100, undefined, [parede], {
      caixasPlacas: [placaLinha, placaLado],
      caixasMoveis: [movelLado],
    });
    const final = labels[0]!.at;
    const caixaFinal = { minX: final.x - 0.25, minY: final.y - 0.25, maxX: final.x + 0.25, maxY: final.y + 0.25 };
    const linha = strokes[1]!;
    expect(segmentoCruza(parede.a, parede.b, caixaFinal), 'balão livre da parede').toBe(false);
    expect(segmentoCruza(l(linha.pts[0]!), l(linha.pts[1]!), paredeBox(parede))).toBe(false);
    expect(segmentoCruza(l(linha.pts[0]!), l(linha.pts[1]!), placaLinha)).toBe(false);
    expect(segmentoCruza(l(linha.pts[0]!), l(linha.pts[1]!), placaLado)).toBe(false);
    expect(caixasSeSobrepoem(caixaFinal, placaLado), 'balão evita placa').toBe(false);
    expect(caixasSeSobrepoem(caixaFinal, movelLado), 'balão evita móvel').toBe(false);
  });

  it('linha de chamada de DF, DT, CO2 e PQS termina na borda do símbolo, sem atravessar as letras', () => {
    const fams = [
      'fam_inc_detector_fumaca', 'fam_inc_detector_temperatura', 'fam_inc_extintor_co2', 'fam_inc_extintor_pqs',
    ];
    const tipos: Record<string, string | null> = {
      fam_inc_detector_fumaca: null, fam_inc_detector_temperatura: null,
      fam_inc_extintor_co2: 'co2_6', fam_inc_extintor_pqs: 'pqs6',
    };
    const siglas = ['DF', 'DT', 'CO2', 'PQS'];
    const p = criarProjeto(fams, fams.map((f, i) => ({ id: `c${i}`, familiaId: f, typeId: tipos[f] ?? null, x: 2 + i * 4, y: 2 })));
    const conjunto = conjuntoPadraoDoPrograma();
    const r = componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjunto });
    const linhas = r.strokes.filter((s) => !s.closed && s.pts.length === 2);
    for (let i = 0; i < fams.length; i++) {
      const c = p.elements[`c${i}`] as Component;
      const simb = simbolosDePlanta(p, c, LIGHT.ink, 'medium', LIGHT.bg, 100, conjunto);
      const aneis = simb.fills.flatMap((f) => f.polygons.flat()).filter((ring) => ring.length >= 3);
      const anel = aneis.sort((a, b) => b.length - a.length)[0]!;
      const cx = (Math.min(...anel.map((q) => q.x)) + Math.max(...anel.map((q) => q.x))) / 2;
      const cy = (Math.min(...anel.map((q) => q.y)) + Math.max(...anel.map((q) => q.y))) / 2;
      const candidata = linhas
        .map((s) => ({ s, d: Math.hypot(s.pts[1]!.x - cx, s.pts[1]!.y - cy) }))
        .sort((a, b) => a.d - b.d)[0]!;
      const fim = candidata.s.pts[1]!;
      let menorDist = Infinity;
      for (let k = 0; k < anel.length; k++) {
        menorDist = Math.min(menorDist, distanciaAoSegmento(fim, anel[k]!, anel[(k + 1) % anel.length]!));
      }
      expect(menorDist, `${siglas[i]}: fim da linha na borda do símbolo`).toBeLessThan(1e-6);
      const rotulo = simb.labels.find((l) => l.text === siglas[i])!;
      const fnt = rotulo.papel!.fontMm!;
      const w = (rotulo.text.length * fnt * 0.62 * 100) / 1000;
      const h = (fnt * 1.2 * 100) / 1000;
      const letras = { minX: rotulo.at.x - w / 2, minY: rotulo.at.y - h / 2, maxX: rotulo.at.x + w / 2, maxY: rotulo.at.y + h / 2 };
      expect(segmentoCruza(l(candidata.s.pts[0]!), l(fim), letras), `${siglas[i]}: linha não atravessa as letras`).toBe(false);
    }
  });

  it('anotação NI/P/H da luminária fica no lado do cômodo onde ela está, não do lado de fora', () => {
    const p = createEmptyProject('anotacao-lado-comodo');
    const f = structuredClone(familiaDaBiblioteca('fam_inc_bloco_emergencia')!);
    p.componentFamilies = { [f.id]: f };
    const anel = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];
    anel.forEach((a, i) => {
      const b = anel[(i + 1) % anel.length]!;
      p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: i + 1 } as never;
    });
    p.elements.sala = { ...makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: 3, y: 2 } }), order: 50 };
    p.elements.bloco = {
      id: 'bloco', kind: 'component', familyId: f.id, typeId: null, levelId: 'lv_0', order: 10,
      x: 5.2, y: 2, z: 0, rotation: -Math.PI / 2, mirrored: false, mark: 'bloco',
    };
    const polys = resolveRooms(p, 'lv_0').flatMap((r) => (r.polygon ? [r.polygon] : []));
    expect(polys.length).toBeGreaterThan(0);
    const r = componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, {
      escala: 50,
      conjuntoSimbolos: conjuntoPadraoDoPrograma(),
    });
    const anot = r.labels.find((l) => l.text.startsWith('NI:'))!;
    expect(anot).toBeDefined();
    const fnt = anot.papel!.fontMm!;
    const w = (anot.text.length * fnt * 0.62 * 50) / 1000;
    const h = (fnt * 1.2 * 50) / 1000;
    const cantos = [
      { x: anot.at.x, y: anot.at.y }, { x: anot.at.x + w, y: anot.at.y },
      { x: anot.at.x + w, y: anot.at.y + h }, { x: anot.at.x, y: anot.at.y + h },
    ];
    expect(cantos.every((q) => polys.some((poly) => pointInPolygon(q, poly))), 'anotação dentro do cômodo').toBe(true);
  });

  it('balão posicionado à mão não se move, mesmo com parede, placa e nome por perto', () => {
    const p = criarProjeto(['fam_inc_bloco_emergencia'], [
      { id: 'bloco', familiaId: 'fam_inc_bloco_emergencia', typeId: null, x: 3, y: 4, extra: { chamadaPlaca: { x: 5.25, y: 4.75 } } },
    ]);
    p.elements.sala = { ...makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: 5, y: 4 } }), order: 50 };
    const r = componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, {
      escala: 100,
      conjuntoSimbolos: conjuntoPadraoDoPrograma(),
      segmentosArquitetura: [{ a: { x: 5.7, y: 4.1 }, b: { x: 5.7, y: 4.7 } }],
    }, [{ minX: 4.5, minY: 4.3, maxX: 6.5, maxY: 5.2 }]);
    const numero = r.labels.find((l) => l.text === '1')!;
    expect(numero).toBeDefined();
    expect(numero.at).toEqual({ x: 5.25, y: 4.75 });
    const anot = r.labels.find((l) => l.text.startsWith('NI:'))!;
    expect(anot).toBeDefined();
    expect(anot.at).toEqual({ x: 5.65, y: 4.35 });
    const bloco = p.elements.bloco as Component;
    expect(bloco.x).toBe(3);
    expect(bloco.y).toBe(4);
    expect(bloco.chamadaPlaca).toEqual({ x: 5.25, y: 4.75 });
  });
});

function l(p: { x: number; y: number }): { x: number; y: number } { return { x: p.x, y: p.y }; }
function paredeBox(s: { a: { x: number; y: number }; b: { x: number; y: number } }) {
  return { minX: Math.min(s.a.x, s.b.x), minY: Math.min(s.a.y, s.b.y), maxX: Math.max(s.a.x, s.b.x), maxY: Math.max(s.a.y, s.b.y) };
}
function segmentoCruza(a: { x: number; y: number }, b: { x: number; y: number }, box: { minX: number; minY: number; maxX: number; maxY: number }): boolean {
  let t0 = 0; let t1 = 1;
  const dx = b.x - a.x; const dy = b.y - a.y;
  const recorta = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-15) return q >= -1e-12;
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
    return true;
  };
  return recorta(-dx, a.x - box.minX) && recorta(dx, box.maxX - a.x)
    && recorta(-dy, a.y - box.minY) && recorta(dy, box.maxY - a.y)
    && t0 <= t1 + 1e-12;
}
