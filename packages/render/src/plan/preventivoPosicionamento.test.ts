import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  makePlanView,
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
