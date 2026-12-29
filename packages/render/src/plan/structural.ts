import type { MultiPolygon } from '@hestia/geom';
import {
  beamAxisPolyline,
  beamsOnLevel,
  beamJustifyOffsets,
  beamMidPoint,
  beamPolygon,
  beamProfileDims,
  columnElevationSpan,
  columnsOnLevel,
  columnPolygon,
  findBeamType,
  findColumnType,
  findFootingType,
  findPileType,
  footingElevationSpan,
  footingLocalToWorld,
  footingsOnLevel,
  footingPolygon,
  penKeysOfCategory,
  pilePolygon,
  pilesOnLevel,
  isBeam,
  isColumn,
  unitsOf,
  type Column,
  type DetailLevel,
  type Id,
  type Project,
} from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { outlineSelectionOps, type FloorOps, type OutlinedPart } from './floors.ts';
import { ALCA_PX, quadradoEm } from './marcadores.ts';
import { comPena, penOuMm } from './penas.ts';
import { defaultPaint, espessuraDeCorte, surfaceColor, type PlanPaint } from './style.ts';
import { mix } from './color.ts';
import type { PlanTheme } from './types.ts';

/**
 * Operações 2D dos elementos estruturais (sapatas, vigas e pilares) em planta baixa, separadas por categoria gráfica:
 * cada parte sai com o estilo da SUA categoria no `build.ts` (sapata, viga e pilar têm categorias próprias desde o
 * adendo 2 do ADR 0060). O pilar lê o `PlanPaint` da categoria `column` para o preenchimento e a espessura de corte.
 */
export interface StructuralPlanParts {
  footings: FloorOps;
  beams: FloorOps;
  columns: FloorOps;
}

/** Quanto o topo do pilar pode ficar abaixo do nível e ainda "chegar" nele (o fundo das vigas do piso). */
const CHEGA_ATE_M = 0.75;

/** Pilares lançados em outro nível que chegam ao piso do nível ou passam por ele, sem os que já têm pilar ali em cima. */
function pilaresQueChegam(p: Project, levelId: Id): Column[] {
  const nivel = p.levels.find((l) => l.id === levelId);
  if (!nivel) return [];
  const proprios = columnsOnLevel(p, levelId);
  const lugar = (c: Column): string => `${c.at.x.toFixed(2)};${c.at.y.toFixed(2)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
  const ocupados = new Set(proprios.map(lugar));
  return Object.values(p.elements).filter((e): e is Column => {
    if (!isColumn(e) || e.levelId === levelId || ocupados.has(lugar(e))) return false;
    const { z0, z1 } = columnElevationSpan(p, e);
    return z0 < nivel.elevation - 0.01 && z1 >= nivel.elevation - CHEGA_ATE_M;
  });
}

export function structuralPlanParts(
  p: Project,
  levelId: Id,
  theme: PlanTheme,
  dark: boolean,
  detail: DetailLevel,
  hidden?: ReadonlySet<Id>,
  paintColumn?: PlanPaint,
  scale = 100,
  /** Planta de formas (disciplina de estrutura): desenha também os pilares de baixo que chegam ou passam pelo nível. */
  comPilaresQueChegam = false,
  paintBeam?: PlanPaint,
  paintFooting?: PlanPaint,
): StructuralPlanParts {
  const footings: FloorOps = { fills: [], strokes: [], labels: [] };
  const beams: FloorOps = { fills: [], strokes: [], labels: [] };
  const columns: FloorOps = { fills: [], strokes: [], labels: [] };

  const fillBase = dark ? '#1a1a1a' : '#f5f4f0';
  const fillT = dark ? 0.5 : 0.58;
  const pc = paintColumn ?? defaultPaint('column', 50);

  // Sapatas: contorno em tracejado e preenchimento suave (sem linhas vazando em sapatas excêntricas).
  for (const f of footingsOnLevel(p, levelId)) {
    if (hidden?.has(f.id)) continue;
    const t = findFootingType(p, f.typeId);
    const poly = footingPolygon(f, t);
    const m = p.materials[t.materialId];
    const matColor = m?.color ?? '#b0a99f';
    footings.fills.push({ polygons: [[poly]], color: matColor, alpha: 0.35 });
    footings.strokes.push(...comPena({ pts: poly, closed: true, widthPx: 1, papel: { mm: penOuMm(pc, 'hidden', 0.18), escala: scale }, color: theme.inkSoft, alpha: 0.85, dash: [6, 3] }, 'hidden', pc));
    // Estacas posicionadas dentro do bloco sobre estacas: aparecem na planta (círculo do fuste e marca).
    if (t.shape === 'blocoEstaca' && Array.isArray(t.piles)) {
      for (const pl of t.piles) {
        const tipoEstaca = findPileType(p, pl.pileTypeId);
        const centro = footingLocalToWorld(f, pl.x, pl.y);
        const circulo = pilePolygon({ at: centro }, tipoEstaca, 20);
        const matEst = p.materials[tipoEstaca.materialId];
        footings.fills.push({ polygons: [[circulo]], color: matEst?.color ?? matColor, alpha: 0.55 });
        footings.strokes.push(...comPena({ pts: circulo, closed: true, widthPx: 1, papel: { mm: penOuMm(paintFooting ?? pc, 'footing.cut', 0.35), escala: scale }, color: theme.ink, alpha: 0.95 }, penKeysOfCategory('footing').cut, paintFooting ?? pc));
      }
    }
    // Na planta de formas, a cota de topo e de fundo de cada sapata/bloco fica junto à peça.
    if (comPilaresQueChegam) {
      const span = footingElevationSpan(p, f, t);
      const nv = (z: number): string => String(Math.round(z * 100));
      footings.labels.push({ at: { x: f.at.x + t.width / 2 + 0.12, y: f.at.y - t.length / 2 - 0.12 }, text: `${nv(span.z1)} / ${nv(span.z0)}`, tone: 'info' });
    }
  }

  // Estacas isoladas: círculo do fuste, contorno tracejado e preenchimento suave como a sapata.
  for (const pile of pilesOnLevel(p, levelId)) {
    if (hidden?.has(pile.id)) continue;
    const t = findPileType(p, pile.typeId);
    const poly = pilePolygon(pile, t);
    const m = p.materials[t.materialId];
    const matColor = m?.color ?? '#b0a99f';
    footings.fills.push({ polygons: [[poly]], color: matColor, alpha: 0.35 });
    footings.strokes.push(...comPena({ pts: poly, closed: true, widthPx: 1, papel: { mm: penOuMm(pc, 'hidden', 0.18), escala: scale }, color: theme.inkSoft, alpha: 0.85, dash: [6, 3] }, 'hidden', pc));
  }

  // Vigas: bordas tracejadas/projeção, linhas internas da alma em perfis I/T no detalhe fino/médio, eixo e código.
  // Na planta de formas (disciplina de estrutura), a viga sai com contorno cheio e o peso da própria categoria.
  const pb = paintBeam ?? pc;
  const formas = comPilaresQueChegam;
  for (const b of beamsOnLevel(p, levelId)) {
    if (hidden?.has(b.id)) continue;
    const t = findBeamType(p, b.typeId);
    const poly = beamPolygon(b, t);
    if (formas) {
      const mat = p.materials[t.materialId];
      beams.fills.push({ polygons: [[poly]], color: mat?.color ?? '#c9c5bd', alpha: 0.22 });
      beams.strokes.push(...comPena({ pts: poly, closed: true, widthPx: 1, papel: { mm: penOuMm(pb, 'beam.cut', 0.35), escala: scale }, color: pb.color ?? theme.ink, alpha: 1 }, penKeysOfCategory('beam').cut, pb));
      if (detail !== 'coarse' && (t.shape === 'i-section' || t.shape === 't-section') && Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y) > 1e-6) {
        const { sMid } = beamJustifyOffsets(b, t);
        const { tw } = beamProfileDims(t);
        for (const s of [sMid - tw / 2, sMid + tw / 2]) {
          beams.strokes.push({ pts: beamAxisPolyline(b, s), closed: false, widthPx: 1, papel: { mm: penOuMm(pb, 'beam.inner', 0.13), escala: scale }, color: pb.color ?? theme.ink, alpha: 0.8 });
        }
      }
      beams.strokes.push({ pts: beamAxisPolyline(b, 0), closed: false, widthPx: 1, papel: { mm: penOuMm(pb, 'axis', 0.13), escala: scale }, color: pb.color ?? theme.inkSoft, alpha: 0.75, dash: [6, 3] });
    } else {
      beams.strokes.push(...comPena({ pts: poly, closed: true, widthPx: 1, papel: { mm: penOuMm(pc, 'hidden', 0.18), escala: scale }, color: theme.inkSoft, alpha: 0.9, dash: [6, 3] }, 'hidden', pc));
      if (detail !== 'coarse' && (t.shape === 'i-section' || t.shape === 't-section')) {
        if (Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y) > 1e-6) {
          const { sMid } = beamJustifyOffsets(b, t);
          const { tw } = beamProfileDims(t);
          for (const s of [sMid - tw / 2, sMid + tw / 2]) {
            beams.strokes.push({
              pts: beamAxisPolyline(b, s),
              closed: false,
              widthPx: 1,
              papel: { mm: penOuMm(pc, 'hidden', 0.13), escala: scale },
              color: theme.inkSoft,
              alpha: 0.65,
              dash: [3, 3],
            });
          }
        }
      }
      beams.strokes.push(...comPena({ pts: beamAxisPolyline(b, 0), closed: false, widthPx: 1, papel: { mm: penOuMm(pc, 'axis', 0.13), escala: scale }, color: theme.inkSoft, alpha: 0.75, dash: [6, 3] }, 'axis', pc));
    }
    if (p.settings.showTags) {
      beams.labels.push({ at: beamMidPoint(b), text: t.code, tone: 'info', dy: -8 });
    }
  }

  // Pilares: cor sólida de concreto e contorno em corte + marca/código se showTags. Na planta de formas o pilar
  // cortado é destacado (preenchimento escuro e linha de corte da categoria).
  const cutEsp = espessuraDeCorte(pc);
  for (const c of comPilaresQueChegam ? [...columnsOnLevel(p, levelId), ...pilaresQueChegam(p, levelId)] : columnsOnLevel(p, levelId)) {
    if (hidden?.has(c.id)) continue;
    const t = findColumnType(p, c.typeId);
    const poly = columnPolygon(c, t);
    const m = p.materials[t.materialId];
    const colColor = formas ? mix(theme.ink, theme.bg, dark ? 0.25 : 0.35) : surfaceColor(m?.color ?? '#8a8580', fillBase, fillT, pc);
    columns.fills.push({ polygons: [[poly]], color: colColor, alpha: 1 });
    columns.strokes.push(formas
      ? { ...comPena({ pts: poly, closed: true, widthPx: 1, papel: { mm: penOuMm(pc, 'column.cut', 0.5), escala: scale }, color: pc.color ?? theme.ink, alpha: 1 }, penKeysOfCategory('column').cut, pc)[0]!, role: 'contorno' }
      : { pts: poly, closed: true, ...cutEsp, color: theme.ink, alpha: 1 });
    if (p.settings.showTags) {
      columns.labels.push({ at: c.at, text: c.mark || t.code, tone: 'info', dy: -10 });
    }
  }

  return { footings, beams, columns };
}

/** Operações dos três estruturais juntas (compatibilidade): os chamadores antigos recebem a lista na ordem de sempre. */
export function structuralPlanOps(
  p: Project,
  levelId: Id,
  theme: PlanTheme,
  dark: boolean,
  detail: DetailLevel,
  hidden?: ReadonlySet<Id>,
  paintWall?: PlanPaint,
  _paintSlab?: PlanPaint,
  scale = 100,
): FloorOps {
  const parts = structuralPlanParts(p, levelId, theme, dark, detail, hidden, paintWall, scale);
  return {
    fills: [...parts.footings.fills, ...parts.beams.fills, ...parts.columns.fills],
    strokes: [...parts.footings.strokes, ...parts.beams.strokes, ...parts.columns.strokes],
    labels: [...parts.footings.labels, ...parts.beams.labels, ...parts.columns.labels],
  };
}

/**
 * Destaca pilares, vigas e sapatas sob hover e seleção + alças de ponta para viga isolada.
 */
export function structuralSelectionOps(
  p: Project,
  levelId: Id,
  selection: readonly Id[],
  hover: Id | null,
  theme: PlanTheme,
  viewport: Viewport,
): FloorOps {
  const parts: OutlinedPart[] = [];
  for (const c of columnsOnLevel(p, levelId)) parts.push({ id: c.id, polygon: [[columnPolygon(c, findColumnType(p, c.typeId))]] });
  for (const b of beamsOnLevel(p, levelId)) parts.push({ id: b.id, polygon: [[beamPolygon(b, findBeamType(p, b.typeId))]] });
  for (const f of footingsOnLevel(p, levelId)) parts.push({ id: f.id, polygon: [[footingPolygon(f, findFootingType(p, f.typeId))]] });
  for (const pl of pilesOnLevel(p, levelId)) parts.push({ id: pl.id, polygon: [[pilePolygon(pl, findPileType(p, pl.typeId))]] });

  const out = outlineSelectionOps(parts, [...selection], hover, false, theme, unitsOf(p), viewport, false);

  if (selection.length === 1) {
    const el = p.elements[selection[0]!];
    if (el && isBeam(el) && el.levelId === levelId) {
      for (const pt of [el.a, el.b]) {
        const q = quadradoEm(pt, ALCA_PX);
        out.fills.push({ ...q.fill, color: '#ffffff', alpha: 1 });
        out.strokes.push({ ...q.traco, widthPx: 1.6, color: theme.select, alpha: 1 });
      }
    }
  }

  return out;
}

/**
 * Pegadas dos elementos estruturais do nível para o modo Reveal.
 */
export function structuralPegadas(p: Project, levelId: Id): Map<Id, MultiPolygon> {
  const map = new Map<Id, MultiPolygon>();
  for (const c of columnsOnLevel(p, levelId)) map.set(c.id, [[columnPolygon(c, findColumnType(p, c.typeId))]]);
  for (const b of beamsOnLevel(p, levelId)) map.set(b.id, [[beamPolygon(b, findBeamType(p, b.typeId))]]);
  for (const f of footingsOnLevel(p, levelId)) map.set(f.id, [[footingPolygon(f, findFootingType(p, f.typeId))]]);
  for (const pl of pilesOnLevel(p, levelId)) map.set(pl.id, [[pilePolygon(pl, findPileType(p, pl.typeId))]]);
  return map;
}
