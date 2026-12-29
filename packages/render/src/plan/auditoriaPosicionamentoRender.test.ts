import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  ILUMINACAO,
  createEmptyProject,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { caixaDoComponente, computeSection, resolverComponente } from '@hestia/engine';
import { buildSectionDrawList } from '../section/build.ts';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT, type FillOp, type LabelOp, type StrokeOp } from './types.ts';

/*
 * Render da auditoria de posicionamento: para cada família elétrica e do preventivo, a peça é desenhada na planta, no
 * corte e na elevação e a caixa do desenho precisa cair sobre a caixa do corpo da instância (mesmo ponto). Usa os
 * mesmos construtores `componentsPlanOps`, `computeSection` e `buildSectionDrawList` dos testes de render/seção.
 */

const CONEXOES_INCENDIO = new Set(['fam_inc_joelho45', 'fam_inc_joelho90', 'fam_inc_luva', 'fam_inc_reducao', 'fam_inc_registro_gaveta', 'fam_inc_te', 'fam_inc_uniao']);
const PREFIXOS = [
  'fam_eletro', 'fam_eletrica', 'fam_eletrocalha', 'fam_caixa_4x2', 'fam_caixa_4x4', 'fam_caixa_octogonal', 'fam_caixa_passagem', 'fam_caixa_telefone',
  'fam_tomada', 'fam_interruptor', 'fam_botao_campainha', 'fam_campainha', 'fam_cigarra', 'fam_medidor', 'fam_minuteria', 'fam_ponto_',
  'fam_sensor_presenca', 'fam_luminaria_', 'fam_refletor', 'fam_lampada_sinalizacao', 'fam_saida_som_', 'fam_relogio_', 'fam_quadro_',
];
function ehAlvo(f: Familia): boolean {
  if (f.id.startsWith('fam_inc_')) return !CONEXOES_INCENDIO.has(f.id);
  return PREFIXOS.some((p) => f.id.startsWith(p));
}
const ALVO = (() => {
  const vistos = new Set<string>();
  const out: Familia[] = [];
  for (const f of [...BIBLIOTECA_MEP, ...ILUMINACAO]) {
    if (!ehAlvo(f) || vistos.has(f.id)) continue;
    vistos.add(f.id);
    out.push(f);
  }
  return out;
})();

function cena(f: Familia): { p: Project; c: Component } {
  const p = createEmptyProject('render-audit');
  p.componentFamilies = { [f.id]: structuredClone(f) };
  const c: Component = {
    id: 'c', kind: 'component', familyId: f.id, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null,
    levelId: p.levels[0]!.id, order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c',
  };
  p.elements.c = c;
  return { p, c };
}

interface Caixa2 { minX: number; minY: number; maxX: number; maxY: number }
function juntarPts(pts: Array<{ x: number; y: number }>, caixa: Caixa2 | null): Caixa2 | null {
  for (const q of pts) {
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
    if (!caixa) caixa = { minX: q.x, minY: q.y, maxX: q.x, maxY: q.y };
    else {
      caixa.minX = Math.min(caixa.minX, q.x); caixa.minY = Math.min(caixa.minY, q.y);
      caixa.maxX = Math.max(caixa.maxX, q.x); caixa.maxY = Math.max(caixa.maxY, q.y);
    }
  }
  return caixa;
}
function caixaDeOps(fills: readonly FillOp[], strokes: readonly StrokeOp[], labels: readonly LabelOp[]): Caixa2 | null {
  let b: Caixa2 | null = null;
  for (const f of fills) for (const poly of f.polygons) for (const ring of poly) b = juntarPts(ring, b);
  for (const s of strokes) b = juntarPts(s.pts, b);
  for (const l of labels) b = juntarPts([l.at], b);
  return b;
}
function centro(b: Caixa2): { x: number; y: number } {
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

/** Operações que só existem com o componente (diferença em relação ao mesmo projeto sem ele). */
function opsDoComponente(
  com: { fills: FillOp[]; strokes: StrokeOp[] },
  sem: { fills: FillOp[]; strokes: StrokeOp[] },
): { fills: FillOp[]; strokes: StrokeOp[] } {
  const contar = (lista: unknown[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const x of lista) { const k = JSON.stringify(x); m.set(k, (m.get(k) ?? 0) + 1); }
    return m;
  };
  const tirar = <T>(lista: T[], cont: Map<string, number>, out: T[]): void => {
    for (const x of lista) {
      const k = JSON.stringify(x);
      const n = cont.get(k) ?? 0;
      if (n > 0) cont.set(k, n - 1);
      else out.push(x);
    }
  };
  const fills: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  tirar(com.fills, contar(sem.fills), fills);
  tirar(com.strokes, contar(sem.strokes), strokes);
  return { fills, strokes };
}
function distancia(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

describe('render da auditoria de posicionamento: planta, corte e elevação', () => {
  it('cada família aparece na planta sobre o corpo da instância', () => {
    const falhas: string[] = [];
    for (const f of ALVO) {
      const { p, c } = cena(f);
      const body = caixaDoComponente(p, c);
      if (!body) { falhas.push(`${f.id}: sem caixa de corpo`); continue; }
      const ops = componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { escala: 100 });
      const caixa = caixaDeOps(ops.fills, ops.strokes, ops.labels);
      if (!caixa) { falhas.push(`${f.id}: planta sem desenho`); continue; }
      const centroCorpo = { x: (body.min[0] + body.max[0]) / 2, y: (body.min[1] + body.max[1]) / 2 };
      const tam = Math.max(body.max[0] - body.min[0], body.max[1] - body.min[1], 0.4);
      const d = distancia(centro(caixa), centroCorpo);
      if (d > tam * 2 + 0.5) falhas.push(`${f.id}: planta deslocada ${(d * 1000).toFixed(0)} mm`);
    }
    expect(falhas).toEqual([]);
  }, 60_000);

  it('cada família aparece no corte e na elevação dentro da caixa esperada da instância', () => {
    const falhas: string[] = [];
    for (const f of ALVO) {
      const { p, c } = cena(f);
      const body = caixaDoComponente(p, c);
      if (!body) { falhas.push(`${f.id}: sem caixa de corpo`); continue; }
      const min = body.min;
      const max = body.max;
      const res = resolverComponente(p, c);
      if (res.erros.length > 0) falhas.push(`${f.id}: resolução ${res.erros[0]!.mensagem}`);
      const largX = Math.max(max[0] - min[0], 0.005);
      const largY = Math.max(max[1] - min[1], 0.005);
      const linhas: Array<{ nome: string; a: { x: number; y: number }; b: { x: number; y: number }; depth: number; esperado: Caixa2 }> = [
        {
          nome: 'elevação', a: { x: min[0] - 1, y: min[1] - 1 }, b: { x: max[0] + 1, y: min[1] - 1 }, depth: largY + 2,
          esperado: { minX: min[0] - (min[0] - 1), maxX: max[0] - (min[0] - 1), minY: min[2], maxY: max[2] },
        },
        {
          nome: 'corte', a: { x: (min[0] + max[0]) / 2, y: min[1] - 1 }, b: { x: (min[0] + max[0]) / 2, y: max[1] + 1 }, depth: largX / 2 + 1,
          esperado: { minX: min[1] - (min[1] - 1), maxX: max[1] - (min[1] - 1), minY: min[2], maxY: max[2] },
        },
      ];
      const semProjeto: Project = { ...p, elements: {} };
      for (const linha of linhas) {
        const secLine = { a: linha.a, b: linha.b, depth: linha.depth };
        const section = computeSection(p, secLine);
        const draw = buildSectionDrawList({ project: p, section, viewport: { cx: 1, cy: 1, zoom: 100, width: 800, height: 600 }, theme: LIGHT, dark: false, showGrid: false });
        const sectionSem = computeSection(semProjeto, secLine);
        const drawSem = buildSectionDrawList({ project: semProjeto, section: sectionSem, viewport: { cx: 1, cy: 1, zoom: 100, width: 800, height: 600 }, theme: LIGHT, dark: false, showGrid: false });
        const extra = opsDoComponente(draw, drawSem);
        const caixa = caixaDeOps(extra.fills, extra.strokes, []);
        if (!caixa) { falhas.push(`${f.id}: ${linha.nome} sem desenho`); continue; }
        const esperadoCentro = centro(linha.esperado);
        const tam = Math.max(linha.esperado.maxX - linha.esperado.minX, linha.esperado.maxY - linha.esperado.minY, 0.3);
        const d = distancia(centro(caixa), esperadoCentro);
        const cruza = caixa.minX <= linha.esperado.maxX + 0.02 && caixa.maxX >= linha.esperado.minX - 0.02
          && caixa.minY <= linha.esperado.maxY + 0.02 && caixa.maxY >= linha.esperado.minY - 0.02;
        if (!cruza && d > tam * 2 + 0.5) falhas.push(`${f.id}: ${linha.nome} fora do lugar (${(d * 1000).toFixed(0)} mm)`);
      }
    }
    expect(falhas).toEqual([]);
  }, 120_000);
});
