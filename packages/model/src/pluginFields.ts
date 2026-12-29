/**
 * Campos consultáveis de cada tipo de elemento para `checks` e `schedules` dos suplementos (ADR 0057, spec 08 §4).
 * É a ÚNICA vista que uma expressão tem do projeto (ver `pluginExpr.ts`): valores simples, copiados, sem referências.
 * Todas as medidas ficam nas unidades do modelo: comprimento em metro, área em metro quadrado, volume em metro cúbico.
 *
 * Origem (`source`/`applyTo`): `wall`, `opening` (porta e janela), `door`, `window`, `floor`, `room`, `column`, `beam`,
 * `footing` ou qualquer outro `kind` de elemento (nesse caso só os campos comuns existem). Em pilar, `area` é a área
 * lateral (perímetro × altura) e `sectionArea` a da seção; em viga, `area` é a do contorno (perímetro × comprimento)
 * e `sectionArea` a da seção; em sapata, `area` é a da base. Ver docs/plugins/14-dados-estruturais.md.
 */
import { polygonArea } from '@hestia/geom';
import type { ExprValue, ExprVars } from './pluginExpr.ts';
import { beamLength, beamProfileDims, findBeamType } from './beam.ts';
import { columnElevationSpan, columnSectionPerimeter, findColumnType } from './column.ts';
import { findFootingType } from './footing.ts';
import { openingTypeById } from './openingNominal.ts';
import { layerMaterials } from './pluginLayerMaterials.ts';
import {
  beamSectionPerimeter,
  beamSectionProperties,
  columnSectionProperties,
  footingProperties,
} from './structuralProps.ts';
import { isCurtainType, wallThicknessOf } from './wallType.ts';
import { isBeam, isColumn, isFooting, isOpening, isWall, type Element, type Project } from './types.ts';

/** Campos consultáveis por origem, para a documentação e para a tela de ajuda (a ordem é a de exibição). */
export const PLUGIN_FIELDS: Readonly<Record<string, readonly string[]>> = {
  common: ['id', 'kind', 'mark', 'marca', 'levelId', 'levelName'],
  wall: ['typeId', 'typeName', 'length', 'height', 'thickness', 'area', 'volume', 'material', 'materials', 'cost', 'thermalU', 'acousticRw'],
  opening: ['typeId', 'typeName', 'typeCode', 'hostId', 'width', 'height', 'sill', 'area', 'leaves'],
  floor: ['typeId', 'typeName', 'area', 'material', 'materials'],
  room: ['name', 'number'],
  column: [
    'typeId', 'typeName', 'typeCode', 'height', 'sectionArea', 'perimeter', 'area', 'volume',
    'sectionIx', 'sectionIy', 'sectionWx', 'sectionWy', 'sectionRx', 'sectionRy',
    'material', 'materialId', 'cost', 'rotation',
  ],
  beam: [
    'typeId', 'typeName', 'typeCode', 'length', 'width', 'depth', 'sectionArea', 'perimeter', 'area', 'volume',
    'sectionIx', 'sectionIy', 'sectionWx', 'sectionWy', 'sectionRx', 'sectionRy',
    'material', 'materialId', 'cost', 'sag',
  ],
  footing: [
    'typeId', 'typeName', 'typeCode', 'width', 'length', 'thickness', 'area', 'volume',
    'sectionIx', 'sectionIy', 'sectionWx', 'sectionWy', 'sectionRx', 'sectionRy',
    'material', 'materialId', 'cost', 'rotation', 'eccentricityX', 'eccentricityY', 'columnId',
  ],
};

/** O elemento pertence à origem pedida (`opening` cobre porta e janela). */
export function matchesSource(e: Element, source: string): boolean {
  if (source === 'opening') return isOpening(e);
  return e.kind === source;
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

function levelOf(p: Project, e: Element): { levelId: ExprValue; levelName: ExprValue } {
  const id = 'levelId' in e && typeof e.levelId === 'string' ? e.levelId : null;
  const hostId = 'hostId' in e && typeof e.hostId === 'string' ? e.hostId : null;
  const host = hostId ? p.elements[hostId] : undefined;
  const lid = id ?? (host && 'levelId' in host && typeof host.levelId === 'string' ? host.levelId : null);
  return { levelId: lid, levelName: lid ? (p.levels.find((l) => l.id === lid)?.name ?? lid) : null };
}

/** Campos do elemento. Nunca lança: dado ausente vira `null` (a expressão trata `null` sem erro). */
export function pluginFieldsOf(p: Project, e: Element): ExprVars {
  const out: Record<string, ExprValue> = {
    id: e.id, kind: e.kind, mark: 'mark' in e && typeof e.mark === 'string' ? e.mark : '',
    marca: 'marca' in e && typeof e.marca === 'string' ? e.marca : '', ...levelOf(p, e),
  };
  if (isWall(e)) {
    const t = p.wallTypes[e.typeId];
    const length = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y); // comprimento da corda do eixo, em metro
    const thickness = t ? wallThicknessOf(t) : null;
    Object.assign(out, {
      typeId: e.typeId, typeName: t?.name ?? null, length: round6(length), height: e.height, thickness,
      area: round6(length * e.height), volume: thickness === null ? null : round6(length * e.height * thickness),
      ...layerMaterials(p, isCurtainType(t) ? undefined : t), // cortina: a camada-sombra não é fonte de verdade (decisão 0056)
      cost: t?.cost ?? null, thermalU: t?.thermalU ?? null, acousticRw: t?.acousticRw ?? null,
    });
  } else if (isOpening(e)) {
    const t = openingTypeById(p, e.typeId);
    const height = e.heightOverride ?? t?.height ?? null;
    Object.assign(out, {
      typeId: e.typeId, typeName: t?.name ?? null, typeCode: t?.code ?? null, hostId: e.hostId,
      width: t?.width ?? null, height, sill: e.sillOverride ?? t?.sill ?? null,
      area: t && height !== null ? round6(t.width * height) : null, leaves: t?.leaves ?? null,
    });
  } else if (e.kind === 'floor') {
    const t = p.floorTypes[e.typeId];
    Object.assign(out, {
      typeId: e.typeId, typeName: t?.name ?? null, area: round6(polygonArea([e.boundary, ...e.holes])),
      ...layerMaterials(p, t),
    });
  } else if (e.kind === 'room') {
    Object.assign(out, { name: e.name, number: e.number });
  } else if (isColumn(e)) {
    const t = findColumnType(p, e.typeId);
    const span = columnElevationSpan(p, e);
    const sec = columnSectionProperties(t);
    const perimeter = columnSectionPerimeter(t);
    Object.assign(out, {
      typeId: e.typeId, typeName: t.name ?? null, typeCode: t.code ?? null,
      height: round6(span.height),
      sectionArea: round6(sec.area), perimeter: round6(perimeter),
      area: round6(perimeter * span.height), volume: round6(sec.area * span.height),
      sectionIx: round6(sec.ix), sectionIy: round6(sec.iy),
      sectionWx: round6(sec.wx), sectionWy: round6(sec.wy),
      sectionRx: round6(sec.rx), sectionRy: round6(sec.ry),
      material: p.materials[t.materialId]?.name ?? null, materialId: t.materialId ?? null,
      cost: t.cost ?? null, rotation: e.rotation,
    });
  } else if (isBeam(e)) {
    const t = findBeamType(p, e.typeId);
    const sec = beamSectionProperties(t);
    const len = beamLength(e);
    const perimeter = beamSectionPerimeter(t);
    const dims = t.shape === 'rect'
      ? { width: t.width, depth: t.depth }
      : (() => { const d = beamProfileDims(t, t.depth); return { width: d.fw, depth: Math.max(0.02, t.depth ?? 0.4) }; })();
    Object.assign(out, {
      typeId: e.typeId, typeName: t.name ?? null, typeCode: t.code ?? null,
      length: round6(len), width: round6(dims.width), depth: round6(dims.depth),
      sectionArea: round6(sec.area), perimeter: round6(perimeter),
      area: round6(perimeter * len), volume: round6(sec.area * len),
      sectionIx: round6(sec.ix), sectionIy: round6(sec.iy),
      sectionWx: round6(sec.wx), sectionWy: round6(sec.wy),
      sectionRx: round6(sec.rx), sectionRy: round6(sec.ry),
      material: p.materials[t.materialId]?.name ?? null, materialId: t.materialId ?? null,
      cost: t.cost ?? null, sag: round6(e.sag ?? 0),
    });
  } else if (isFooting(e)) {
    const t = findFootingType(p, e.typeId);
    const props = footingProperties(t);
    Object.assign(out, {
      typeId: e.typeId, typeName: t.name ?? null, typeCode: t.code ?? null,
      width: t.width, length: t.length, thickness: t.thickness,
      area: round6(props.area), volume: round6(props.volume),
      sectionIx: round6(props.ix), sectionIy: round6(props.iy),
      sectionWx: round6(props.wx), sectionWy: round6(props.wy),
      sectionRx: round6(props.rx), sectionRy: round6(props.ry),
      material: p.materials[t.materialId]?.name ?? null, materialId: t.materialId ?? null,
      cost: t.cost ?? null, rotation: e.rotation,
      eccentricityX: e.eccentricityX ?? 0, eccentricityY: e.eccentricityY ?? 0,
      columnId: e.columnId ?? null,
    });
  }
  return out;
}
