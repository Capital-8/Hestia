import {
  beamElevationSpan,
  beamPolygon,
  beamProfileRingSZ,
  columnElevationSpan,
  columnPolygon,
  findBeamType,
  findColumnType,
  findFootingType,
  findPileType,
  footingPileWorld,
  footingElevationSpan,
  footingPolygon,
  isBeam,
  isColumn,
  isFooting,
  isPile,
  pileElevationSpan,
  pilePolygon,
  type PileType,
  type Footing,
  type FootingType,
} from '@hestia/model';
import { gid, materialOf, optStr, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { addPropertySet } from './ifcProperties.ts';
import { bodyShape, extrudeHorizontalProfile, extrudeSolid, localPlacement } from './ifcSolids.ts';
import { en, list, OMIT, ref, stepString } from './ifcStep.ts';

/** PredefinedType do `IfcPileType` pela designação do tipo (método construtivo declarado). */
export function pileKindOf(type: Pick<PileType, 'name' | 'description'>): string {
  const txt = `${type.name} ${type.description}`.toLowerCase();
  if (/escavad|bored|perfurad|trado|h[ée]lice/.test(txt)) return 'BORED';
  if (/cravad|driven|bate|crava[cç]/.test(txt)) return 'DRIVEN';
  if (/jet|inje[cç]/.test(txt)) return 'JETGROUTING';
  if (/coes/.test(txt)) return 'COHESION';
  if (/atrito|fric/.test(txt)) return 'FRICTION';
  if (/suporte|support/.test(txt)) return 'SUPPORT';
  return 'NOTDEFINED';
}

interface RegistroTipoEstaca {
  id: number;
  members: number[];
}

/** `IfcPileType` do tipo de estaca (um só para estacas isoladas e de bloco). */
function pileTypeOf(c: IfcCtx, pileTypes: Map<string, RegistroTipoEstaca>, type: PileType): RegistroTipoEstaca {
  let reg = pileTypes.get(type.id);
  if (!reg) {
    const typeId = c.w.add('IFCPILETYPE', [
      gid(`piletype:${type.id}`),
      OMIT,
      stepString(type.name || 'Pile'),
      type.description ? stepString(type.description) : OMIT,
      OMIT,
      OMIT,
      OMIT,
      optStr(type.code || type.id),
      stepString(type.code || type.name || 'Pile'),
      en(pileKindOf(type)),
    ]);
    reg = { id: typeId, members: [] };
    pileTypes.set(type.id, reg);
  }
  return reg;
}

/**
 * Estacas de um bloco (do tipo da sapata), com a mesma altura do 3D: da ponta até a cota de penetração no bloco. Partes
 * agregadas do bloco: não são contidas no pavimento e voltam na importação pelos dados do próprio bloco.
 */
function addBlockPiles(c: IfcCtx, f: Footing, type: FootingType, host: { id: number; place: number }, elev: number, pileTypes: Map<string, RegistroTipoEstaca>): void {
  if (type.shape !== 'blocoEstaca') return;
  const span = footingElevationSpan(c.p, f, type);
  const parts: number[] = [];
  for (const [i, pile] of (type.piles ?? []).entries()) {
    if (!(pile.trechoAbaixoM > 0)) continue;
    const pileType = findPileType(c.p, pile.pileTypeId);
    if (!(pileType.radiusM > 0)) continue;
    const base = span.z0 - pile.trechoAbaixoM;
    const topo = span.z0 + Math.min(span.thickness, Math.max(0, pile.penetracaoM));
    const poly = pilePolygon({ at: footingPileWorld(f, pile) }, pileType);
    const shape = bodyShape(c.w, c.ctx, 'SweptSolid', [extrudeSolid(c.w, [poly], base - elev, topo - base)]);
    const reg = pileTypeOf(c, pileTypes, pileType);
    const id = c.w.add('IFCPILE', [
      gid(`pile:${f.id}:${i}`),
      OMIT,
      stepString(pileType.name || 'Pile'),
      OMIT,
      stepString(pileType.code || pileType.name || 'Pile'),
      ref(localPlacement(c.w, host.place, [0, 0, 0])),
      ref(shape),
      optStr(f.mark),
      pileKindOf(pileType) === 'NOTDEFINED' ? en('NOTDEFINED') : OMIT,
      OMIT,
    ]);
    reg.members.push(id);
    parts.push(id);
    if (pileType.materialId) {
      c.w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:pile:${f.id}:${i}`), OMIT, OMIT, OMIT, list([ref(id)]), ref(materialOf(c, pileType.materialId))]);
    }
  }
  if (parts.length > 0) c.w.add('IFCRELAGGREGATES', [gid(`pileagg:${f.id}`), OMIT, OMIT, OMIT, ref(host.id), list(parts.map(ref))]);
}

/**
 * Adiciona elementos estruturais (IFCCOLUMN, IFCBEAM, IFCFOOTING) ao modelo IFC.
 */
export function addStructural(c: IfcCtx): void {
  // Pilares (IFCCOLUMN)
  for (const col of Object.values(c.p.elements).filter(isColumn)) {
    const st = storeyOf(c, col.levelId);
    if (!st) continue;
    const type = findColumnType(c.p, col.typeId);
    const cs = c.columnSpans?.[col.id];
    const span = cs ? { z0: cs.z0, z1: cs.z1, height: cs.z1 - cs.z0 } : columnElevationSpan(c.p, col);
    const poly = columnPolygon(col, type);
    const solid = extrudeSolid(c.w, [poly], span.z0 - st.elev, span.height);
    const shape = bodyShape(c.w, c.ctx, 'SweptSolid', [solid]);
    const place = localPlacement(c.w, st.place, [0, 0, 0]);
    const name = type.name || col.mark || 'Column';
    const id = c.w.add('IFCCOLUMN', [
      gid(`column:${col.id}`),
      OMIT,
      stepString(name),
      OMIT,
      OMIT,
      ref(place),
      ref(shape),
      optStr(col.mark),
      en('COLUMN'),
    ]);
    if (c.products) c.products.set(col.id, id);
    if (c.placements) c.placements.set(col.id, place);
    st.contained.push(id);
    addPropertySet(c, `pset:column:${col.id}`, 'Pset_ColumnCommon', [
      ['Reference', type.code || type.name || col.mark || 'Column'],
      ['LoadBearing', true],
      ['IsExternal', c.external.has(col.id)],
    ], id);
    if (type.materialId) {
      c.w.add('IFCRELASSOCIATESMATERIAL', [
        gid(`mat:column:${col.id}`),
        OMIT,
        OMIT,
        OMIT,
        list([ref(id)]),
        ref(materialOf(c, type.materialId)),
      ]);
    }
  }

  // Vigas (IFCBEAM)
  for (const b of Object.values(c.p.elements).filter(isBeam)) {
    const st = storeyOf(c, b.levelId);
    if (!st) continue;
    const type = findBeamType(c.p, b.typeId);
    const span = beamElevationSpan(c.p, b, type);
    const dx = b.b.x - b.a.x;
    const dy = b.b.y - b.a.y;
    const len = Math.hypot(dx, dy);
    const solid =
      (!b.sag || Math.abs(b.sag) < 1e-6) && (type.shape === 'i-section' || type.shape === 't-section') && len > 1e-6
        ? extrudeHorizontalProfile(
            c.w,
            beamProfileRingSZ(b, type, span.z0 - st.elev, span.z1 - st.elev),
            [b.a.x, b.a.y, 0],
            [dx / len, dy / len, 0],
            [-dy / len, dx / len, 0],
            len,
          )
        : extrudeSolid(c.w, [beamPolygon(b, type)], span.z0 - st.elev, span.depth);
    const shape = bodyShape(c.w, c.ctx, 'SweptSolid', [solid]);
    const place = localPlacement(c.w, st.place, [0, 0, 0]);
    const name = type.name || b.mark || 'Beam';
    const id = c.w.add('IFCBEAM', [
      gid(`beam:${b.id}`),
      OMIT,
      stepString(name),
      OMIT,
      OMIT,
      ref(place),
      ref(shape),
      optStr(b.mark),
      en('BEAM'),
    ]);
    if (c.products) c.products.set(b.id, id);
    if (c.placements) c.placements.set(b.id, place);
    st.contained.push(id);
    addPropertySet(c, `pset:beam:${b.id}`, 'Pset_BeamCommon', [
      ['Reference', type.code || type.name || b.mark || 'Beam'],
      ['LoadBearing', true],
      ['IsExternal', c.external.has(b.id)],
    ], id);
    if (type.materialId) {
      c.w.add('IFCRELASSOCIATESMATERIAL', [
        gid(`mat:beam:${b.id}`),
        OMIT,
        OMIT,
        OMIT,
        list([ref(id)]),
        ref(materialOf(c, type.materialId)),
      ]);
    }
  }

  // Sapatas (IFCFOOTING)
  const pileTypes = new Map<string, RegistroTipoEstaca>();
  for (const f of Object.values(c.p.elements).filter(isFooting)) {
    const st = storeyOf(c, f.levelId);
    if (!st) continue;
    const type = findFootingType(c.p, f.typeId);
    const span = footingElevationSpan(c.p, f, type);
    const poly = footingPolygon(f, type);
    const solid = extrudeSolid(c.w, [poly], span.z0 - st.elev, span.thickness);
    const shape = bodyShape(c.w, c.ctx, 'SweptSolid', [solid]);
    const place = localPlacement(c.w, st.place, [0, 0, 0]);
    const name = type.name || f.mark || 'Footing';
    const id = c.w.add('IFCFOOTING', [
      gid(`footing:${f.id}`),
      OMIT,
      stepString(name),
      OMIT,
      OMIT,
      ref(place),
      ref(shape),
      optStr(f.mark),
      en('PAD_FOOTING'),
    ]);
    if (c.products) c.products.set(f.id, id);
    if (c.placements) c.placements.set(f.id, place);
    st.contained.push(id);
    addBlockPiles(c, f, type, { id, place }, st.elev, pileTypes);
    addPropertySet(c, `pset:footing:${f.id}`, 'Pset_FootingCommon', [
      ['Reference', type.code || type.name || f.mark || 'Footing'],
      ['LoadBearing', true],
    ], id);
    if (type.materialId) {
      c.w.add('IFCRELASSOCIATESMATERIAL', [
        gid(`mat:footing:${f.id}`),
        OMIT,
        OMIT,
        OMIT,
        list([ref(id)]),
        ref(materialOf(c, type.materialId)),
      ]);
    }
  }

  // Estacas isoladas (IFCPILE + IFCPILETYPE)
  for (const pile of Object.values(c.p.elements).filter(isPile)) {
    const st = storeyOf(c, pile.levelId);
    if (!st) continue;
    const type = findPileType(c.p, pile.typeId);
    const span = pileElevationSpan(c.p, pile);
    const poly = pilePolygon(pile, type);
    const solid = extrudeSolid(c.w, [poly], span.z0 - st.elev, span.length);
    const shape = bodyShape(c.w, c.ctx, 'SweptSolid', [solid]);
    const place = localPlacement(c.w, st.place, [0, 0, 0]);
    const name = type.name || pile.mark || 'Pile';
    const reg = pileTypeOf(c, pileTypes, type);
    const id = c.w.add('IFCPILE', [
      gid(`pile:${pile.id}`),
      OMIT,
      stepString(name),
      pile.comments ? stepString(pile.comments) : OMIT,
      stepString(type.code || type.name || 'Pile'),
      ref(place),
      ref(shape),
      optStr(pile.mark),
      // Definido no tipo, o `PredefinedType` da ocorrência fica vazio (OJT001).
      pileKindOf(type) === 'NOTDEFINED' ? en('NOTDEFINED') : OMIT,
      OMIT,
    ]);
    if (c.products) c.products.set(pile.id, id);
    if (c.placements) c.placements.set(pile.id, place);
    st.contained.push(id);
    reg.members.push(id);
    addPropertySet(c, `pset:pile:${pile.id}`, 'Pset_PileCommon', [
      ['Reference', type.code || type.name || pile.mark || 'Pile'],
      ['LoadBearing', true],
    ], id);
    const own: Array<[string, string | number | boolean]> = [
      ['Tipo', type.name],
      ['Comprimento', span.length],
      ['DeslocamentoTopo', pile.topOffset ?? 0],
      ['Rotacao', pile.rotation],
    ];
    if (pile.marca) own.push(['MarcaEstrutural', pile.marca]);
    if (pile.armadura !== undefined) own.push(['Armadura', JSON.stringify(pile.armadura)]);
    if (pile.armaduraPosicoes !== undefined) own.push(['ArmaduraPosicoes', JSON.stringify(pile.armaduraPosicoes)]);
    if (pile.recobrimentoMm !== undefined) own.push(['RecobrimentoMm', pile.recobrimentoMm]);
    if (pile.estrutural) own.push(['Estrutural', true]);
    addPropertySet(c, `pset:pile:hestia:${pile.id}`, 'Hestia_Estaca', own, id);
    if (type.materialId) {
      c.w.add('IFCRELASSOCIATESMATERIAL', [
        gid(`mat:pile:${pile.id}`),
        OMIT,
        OMIT,
        OMIT,
        list([ref(id)]),
        ref(materialOf(c, type.materialId)),
      ]);
    }
  }
  for (const [tipo, reg] of [...pileTypes.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (reg.members.length > 0) {
      c.w.add('IFCRELDEFINESBYTYPE', [gid(`piletyperel:${tipo}`), OMIT, OMIT, OMIT, list(reg.members.map(ref)), ref(reg.id)]);
    }
  }
}
