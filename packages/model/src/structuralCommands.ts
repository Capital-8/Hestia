/* eslint-disable max-lines -- comandos, transformações, validações e sincronização estrutural no mesmo módulo. */
import { applyTransform, dist, type Transform, type Vec2 } from '@hestia/geom';
import type { Command } from './commands.ts';
import { t, type Lang } from './i18n.ts';
import { obterIndiceElementos } from './indiceElementosComando.ts';
import { levelElevation } from './queries.ts';
import { isBeam, isColumn, isFooting, isPile, type Id, type Project } from './types.ts';
import { ARMADURA_LIMITS, validarArmadura, type ArmaduraDef } from './armadura.ts';
import { columnTypeMap, type Column, type ColumnType } from './column.ts';
import { beamTypeMap, type Beam, type BeamType } from './beam.ts';
import { acompanharVigasAlteradas } from './lajePaineisAcompanhamento.ts';
import { footingOutlineIssue, footingTypeMap, pileTypeMap, type Footing, type FootingType, type Pile, type PileType } from './footing.ts';
import {
  clonarRegrasArmadura,
  isElementoEstrutural,
  aplicarArmaduraPosicoes,
  validarCamposInstancia,
  type MarcaEstruturalAtribuicao,
} from './camposEstruturais.ts';
import { mesmaCategoriaEstrutural } from './renumeracaoMarcas.ts';
import type { ValidationIssue } from './validate.ts';

export * from './camposEstruturais.ts';

export type StructuralCommand =
  | { type: 'addColumn'; column: Omit<Column, 'order'> }
  | { type: 'upsertColumnType'; columnType: ColumnType }
  | { type: 'deleteColumnType'; id: Id }
  | { type: 'addBeam'; beam: Omit<Beam, 'order'> }
  | { type: 'upsertBeamType'; beamType: BeamType }
  | { type: 'deleteBeamType'; id: Id }
  | { type: 'addFooting'; footing: Omit<Footing, 'order'> }
  | { type: 'addPile'; pile: Omit<Pile, 'order'> }
  | { type: 'upsertFootingType'; footingType: FootingType }
  | { type: 'deleteFootingType'; id: Id }
  | { type: 'upsertPileType'; pileType: PileType }
  | { type: 'deletePileType'; id: Id }
  | { type: 'setMarcasEstruturais'; assignments: MarcaEstruturalAtribuicao[] }
  | { type: 'setMarcaEstrutural'; id: Id; marca: string; marcaFixa?: boolean }
  | { type: 'trocarMarcasEstruturais'; idA: Id; idB: Id }
  | { type: 'setElementArmadura'; ids: Id[]; armadura: ArmaduraDef[] | null; recobrimentoMm?: number | null }
  | { type: 'setArmaduraPosicoes'; ids: Id[]; posicoes: Record<string, number> | null };

export function applyStructuralCommand(p: Project, c: Command, lang: Lang = 'pt'): boolean {
  switch (c.type) {
    case 'addColumn': {
      if (!p.columnTypes) p.columnTypes = { ...columnTypeMap(p) };
      if (!p.levels.some((l) => l.id === c.column.levelId)) throw new Error(t(lang, 'md_level_missing'));
      if (c.column.topLevelId && !p.levels.some((l) => l.id === c.column.topLevelId)) {
        throw new Error(t(lang, 'md_level_missing'));
      }
      if (!p.columnTypes[c.column.typeId]) {
        throw new Error(lang === 'pt' ? 'Tipo de pilar inexistente' : 'Column type not found');
      }
      validarCamposInstancia(c.column, `pilar ${c.column.id}`, lang);
      p.elements[c.column.id] = { ...c.column, order: p.nextOrder++ };
      return true;
    }
    case 'upsertColumnType': {
      if (!p.columnTypes) p.columnTypes = { ...columnTypeMap(p) };
      p.columnTypes[c.columnType.id] = c.columnType;
      return true;
    }
    case 'deleteColumnType': {
      if (!p.columnTypes) p.columnTypes = { ...columnTypeMap(p) };
      if (Object.values(p.elements).some((e) => isColumn(e) && e.typeId === c.id)) {
        throw new Error(t(lang, 'md_cmd_type_in_use'));
      }
      if (Object.keys(p.columnTypes).length <= 1) {
        throw new Error(lang === 'pt' ? 'O projeto precisa de ao menos um tipo de pilar' : 'The project needs at least one column type');
      }
      delete p.columnTypes[c.id];
      return true;
    }
    case 'addBeam': {
      if (!p.beamTypes) p.beamTypes = { ...beamTypeMap(p) };
      if (!p.levels.some((l) => l.id === c.beam.levelId)) throw new Error(t(lang, 'md_level_missing'));
      if (!p.beamTypes[c.beam.typeId]) {
        throw new Error(lang === 'pt' ? 'Tipo de viga inexistente' : 'Beam type not found');
      }
      validarCamposInstancia(c.beam, `viga ${c.beam.id}`, lang);
      const novaViga: Beam = { ...c.beam, order: p.nextOrder++ };
      p.elements[c.beam.id] = novaViga;
      acompanharVigasAlteradas(p, [novaViga]);
      return true;
    }
    case 'upsertBeamType': {
      if (!p.beamTypes) p.beamTypes = { ...beamTypeMap(p) };
      const anterior = p.beamTypes[c.beamType.id];
      p.beamTypes[c.beamType.id] = c.beamType;
      if (!anterior || anterior.width !== c.beamType.width) {
        const vigas = Object.values(p.elements).filter((e): e is Beam => isBeam(e) && e.typeId === c.beamType.id);
        if (vigas.length > 0) acompanharVigasAlteradas(p, vigas);
      }
      return true;
    }
    case 'deleteBeamType': {
      if (!p.beamTypes) p.beamTypes = { ...beamTypeMap(p) };
      if (Object.values(p.elements).some((e) => isBeam(e) && e.typeId === c.id)) {
        throw new Error(t(lang, 'md_cmd_type_in_use'));
      }
      if (Object.keys(p.beamTypes).length <= 1) {
        throw new Error(lang === 'pt' ? 'O projeto precisa de ao menos um tipo de viga' : 'The project needs at least one beam type');
      }
      delete p.beamTypes[c.id];
      return true;
    }
    case 'addFooting': {
      if (!p.footingTypes) p.footingTypes = { ...footingTypeMap(p) };
      if (!p.levels.some((l) => l.id === c.footing.levelId)) throw new Error(t(lang, 'md_level_missing'));
      if (!p.footingTypes[c.footing.typeId]) {
        throw new Error(lang === 'pt' ? 'Tipo de sapata inexistente' : 'Footing type not found');
      }
      if (c.footing.outline !== undefined) {
        const outlineIssue = footingOutlineIssue(c.footing.outline);
        if (outlineIssue) throw new Error(outlineIssue);
      }
      validarCamposInstancia(c.footing, `sapata ${c.footing.id}`, lang);
      p.elements[c.footing.id] = { ...c.footing, order: p.nextOrder++ };
      return true;
    }
    case 'addPile': {
      if (!p.levels.some((l) => l.id === c.pile.levelId)) throw new Error(t(lang, 'md_level_missing'));
      if (!pileTypeMap(p)[c.pile.typeId]) {
        throw new Error(lang === 'pt' ? 'Tipo de estaca inexistente' : 'Pile type not found');
      }
      if (!Number.isFinite(c.pile.length) || c.pile.length <= 0) {
        throw new Error(lang === 'pt' ? 'Comprimento da estaca deve ser maior que zero' : 'Pile length must be greater than zero');
      }
      validarCamposInstancia(c.pile, `estaca ${c.pile.id}`, lang);
      p.elements[c.pile.id] = { ...c.pile, order: p.nextOrder++ };
      return true;
    }
    case 'upsertFootingType': {
      if (!p.footingTypes) p.footingTypes = { ...footingTypeMap(p) };
      p.footingTypes[c.footingType.id] = c.footingType;
      return true;
    }
    case 'deleteFootingType': {
      if (!p.footingTypes) p.footingTypes = { ...footingTypeMap(p) };
      if (Object.values(p.elements).some((e) => isFooting(e) && e.typeId === c.id)) {
        throw new Error(t(lang, 'md_cmd_type_in_use'));
      }
      if (Object.keys(p.footingTypes).length <= 1) {
        throw new Error(lang === 'pt' ? 'O projeto precisa de ao menos um tipo de sapata' : 'The project needs at least one footing type');
      }
      delete p.footingTypes[c.id];
      return true;
    }
    case 'upsertPileType': {
      if (!p.pileTypes) p.pileTypes = {};
      p.pileTypes[c.pileType.id] = c.pileType;
      return true;
    }
    case 'deletePileType': {
      const usadaEmBloco = Object.values(footingTypeMap(p)).some((ft) => (ft.piles ?? []).some((pl) => pl.pileTypeId === c.id));
      const usadaEmEstaca = Object.values(p.elements).some((e) => isPile(e) && e.typeId === c.id);
      if (usadaEmBloco || usadaEmEstaca) {
        throw new Error(lang === 'pt' ? 'Tipo de estaca em uso por um bloco sob estaca ou estaca isolada' : 'Pile type is used by a pile cap or standalone pile');
      }
      if (Object.keys(pileTypeMap(p)).length <= 1) {
        throw new Error(lang === 'pt' ? 'O projeto precisa de ao menos um tipo de estaca' : 'The project needs at least one pile type');
      }
      if (p.pileTypes) delete p.pileTypes[c.id];
      return true;
    }
    case 'setMarcasEstruturais': {
      for (const a of c.assignments) {
        const e = p.elements[a.id];
        if (!isElementoEstrutural(e)) continue;
        if (typeof a.marca !== 'string') throw new Error('Marca estrutural deve ser texto.');
        e.marca = a.marca;
      }
      return true;
    }
    case 'setMarcaEstrutural': {
      const e = p.elements[c.id];
      if (!isElementoEstrutural(e)) throw new Error(`Elemento estrutural inexistente: ${c.id}.`);
      if (typeof c.marca !== 'string') throw new Error('Marca estrutural deve ser texto.');
      if (c.marcaFixa !== undefined && typeof c.marcaFixa !== 'boolean') throw new Error('Marca fixa deve ser booleana.');
      e.marca = c.marca;
      if (c.marcaFixa !== undefined) e.marcaFixa = c.marcaFixa;
      return true;
    }
    case 'trocarMarcasEstruturais': {
      const a = p.elements[c.idA];
      const b = p.elements[c.idB];
      if (!isElementoEstrutural(a) || !isElementoEstrutural(b)) throw new Error('Elemento estrutural inexistente.');
      if (a.id === b.id) return true;
      if (!mesmaCategoriaEstrutural(p, a, b)) throw new Error('Só é possível trocar marcas entre elementos do mesmo tipo.');
      const marcaA = typeof a.marca === 'string' ? a.marca : '';
      const marcaB = typeof b.marca === 'string' ? b.marca : '';
      a.marca = marcaB;
      b.marca = marcaA;
      a.marcaFixa = true;
      b.marcaFixa = true;
      return true;
    }
    case 'setElementArmadura': {
      if (c.armadura !== null) {
        const issues = validarArmadura(c.armadura, 'Armadura do elemento');
        if (issues.length > 0) throw new Error(issues[0]);
      }
      if (c.recobrimentoMm !== undefined && c.recobrimentoMm !== null) {
        const v = c.recobrimentoMm;
        if (typeof v !== 'number' || !Number.isFinite(v) || v < ARMADURA_LIMITS.recobrimentoMinMm || v > ARMADURA_LIMITS.recobrimentoMaxMm) {
          throw new Error(`RecobrimentoMm deve estar entre ${ARMADURA_LIMITS.recobrimentoMinMm} e ${ARMADURA_LIMITS.recobrimentoMaxMm} mm.`);
        }
      }
      for (const id of c.ids) {
        const e = p.elements[id];
        if (!isElementoEstrutural(e)) continue;
        if (c.armadura === null) delete e.armadura;
        else e.armadura = clonarRegrasArmadura(c.armadura);
        if (c.recobrimentoMm !== undefined) {
          if (c.recobrimentoMm === null) delete e.recobrimentoMm;
          else e.recobrimentoMm = c.recobrimentoMm;
        }
      }
      return true;
    }
    case 'setArmaduraPosicoes':
      return aplicarArmaduraPosicoes(p, c.ids, c.posicoes);
    default:
      return false;
  }
}

export function transformColumn(c: Column, t: Transform): Column {
  let rotation = c.rotation;
  if (t.kind === 'rotate') {
    rotation += t.angle;
  } else if (t.kind === 'mirror') {
    const phi = Math.atan2(t.b.y - t.a.y, t.b.x - t.a.x);
    rotation = 2 * phi - c.rotation;
  }
  return {
    ...c,
    at: applyTransform(t, c.at),
    rotation,
  };
}

export function transformBeam(b: Beam, t: Transform): Beam {
  let justify = b.justify;
  if (t.kind === 'mirror') {
    justify = b.justify === 'left' ? 'right' : b.justify === 'right' ? 'left' : 'center';
  }
  const sag = b.sag ? (t.kind === 'mirror' ? -b.sag : b.sag) : b.sag;
  return {
    ...b,
    a: applyTransform(t, b.a),
    b: applyTransform(t, b.b),
    justify,
    ...(sag !== undefined ? { sag } : {}),
  };
}

export function transformPile(pile: Pile, t: Transform): Pile {
  let rotation = pile.rotation;
  if (t.kind === 'rotate') {
    rotation += t.angle;
  } else if (t.kind === 'mirror') {
    const phi = Math.atan2(t.b.y - t.a.y, t.b.x - t.a.x);
    rotation = 2 * phi - pile.rotation;
  }
  return {
    ...pile,
    at: applyTransform(t, pile.at),
    rotation,
  };
}

export function transformFooting(f: Footing, t: Transform): Footing {
  let rotation = f.rotation;
  let eccentricityY = f.eccentricityY;
  // `outline` vive em coordenadas locais (relativas a `at` antes de `rotation`): translação/rotação não o alteram; no
  // espelho o eixo local y inverte, então refletimos y (mesma convenção de `eccentricityY`). Assim o contorno nunca fica
  // inconsistente com a transformação de mundo.
  let outline = f.outline;
  if (t.kind === 'rotate') {
    rotation += t.angle;
  } else if (t.kind === 'mirror') {
    const phi = Math.atan2(t.b.y - t.a.y, t.b.x - t.a.x);
    rotation = 2 * phi - f.rotation;
    if (eccentricityY) eccentricityY = -eccentricityY;
    if (outline) outline = outline.map((pt) => ({ x: pt.x, y: pt.y === 0 ? 0 : -pt.y }));
  }
  return {
    ...f,
    at: applyTransform(t, f.at),
    rotation,
    ...(eccentricityY !== undefined ? { eccentricityY } : {}),
    ...(outline !== undefined ? { outline } : {}),
  };
}
/** Move/gira/espelha sapatas vinculadas a pilares transformados sem cópia e ausentes de `c.ids`. */
export function syncLinkedFootingsOnTransform(p: Project, c: Extract<Command, { type: 'transform' }>): void {
  if (c.copy?.idMap) return;
  const movedIds = new Set(c.ids);
  const sapatas = obterIndiceElementos(p).sapatasPorPilar;
  if (sapatas.size === 0) return;
  for (const colId of c.ids) {
    if (!isColumn(p.elements[colId])) continue;
    const ligadas = sapatas.get(colId);
    if (!ligadas) continue;
    for (const fid of ligadas) {
      if (movedIds.has(fid)) continue;
      const e = p.elements[fid];
      if (isFooting(e) && e.columnId === colId) p.elements[fid] = transformFooting(e, c.transform);
    }
  }
}

/** Propaga alteração direta de `at`/`rotation` em pilares para suas sapatas vinculadas não incluídas em `ids`. */
export function syncLinkedFootingsOnColumnPatch(
  p: Project,
  ids: Id[],
  prevCols: ReadonlyMap<Id, { at: Vec2; rotation: number }>,
): void {
  if (prevCols.size === 0) return;
  const sapatas = obterIndiceElementos(p).sapatasPorPilar;
  if (sapatas.size === 0) return;
  const idSet = new Set(ids);
  for (const [colId, prev] of prevCols) {
    const ligadas = sapatas.get(colId);
    if (!ligadas) continue;
    const nextCol = p.elements[colId];
    if (!isColumn(nextCol)) continue;
    const dx = nextCol.at.x - prev.at.x;
    const dy = nextCol.at.y - prev.at.y;
    const dRot = nextCol.rotation - prev.rotation;
    const cos = Math.cos(dRot);
    const sin = Math.sin(dRot);
    for (const fid of ligadas) {
      if (idSet.has(fid)) continue;
      const e = p.elements[fid];
      if (!isFooting(e) || e.columnId !== colId) continue;
      const rx = e.at.x - prev.at.x;
      const ry = e.at.y - prev.at.y;
      p.elements[e.id] = {
        ...e,
        at: { x: prev.at.x + rx * cos - ry * sin + dx, y: prev.at.y + rx * sin + ry * cos + dy },
        rotation: e.rotation + dRot,
      };
    }
  }
}

/** Desvincula sapatas cujo pilar foi removido por `deleteElements`. */
export function unlinkFootingsOfDeletedColumns(p: Project, doomed: ReadonlySet<Id>): void {
  const sapatas = obterIndiceElementos(p).sapatasPorPilar;
  if (sapatas.size === 0) return;
  for (const colId of doomed) {
    const ligadas = sapatas.get(colId);
    if (!ligadas) continue;
    for (const fid of ligadas) {
      if (doomed.has(fid)) continue;
      const e = p.elements[fid];
      if (isFooting(e) && e.columnId === colId) p.elements[fid] = { ...e, columnId: null };
    }
  }
}

export function structuralIssues(p: Project): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const colTypes = columnTypeMap(p);
  const bmTypes = beamTypeMap(p);
  const ftTypes = footingTypeMap(p);
  const levelIds = new Set(p.levels.map((l) => l.id));

  // Regras de armadura dos tipos (aditivas, opcionais): erros legíveis apontando o tipo.
  const typeGroups: Array<[string, Record<string, { armadura?: unknown }> | undefined]> = [
    ['pilar', p.columnTypes],
    ['viga', p.beamTypes],
    ['sapata', p.footingTypes],
    ['estaca', p.pileTypes],
    ['parede', p.wallTypes],
    ['piso', p.floorTypes],
    ['laje', p.slabTypes],
  ];
  for (const [rotulo, map] of typeGroups) {
    if (!map) continue;
    for (const [tipoId, tipo] of Object.entries(map)) {
      if (tipo?.armadura === undefined) continue;
      for (const msg of validarArmadura(tipo.armadura, `Armadura do tipo de ${rotulo} "${tipoId}"`)) {
        issues.push({ severity: 'error', code: 'armadura-invalid', message: msg });
      }
    }
  }

  for (const e of Object.values(p.elements)) {
    if (isElementoEstrutural(e)) {
      if (e.marca !== undefined && typeof (e as { marca?: unknown }).marca !== 'string') {
        issues.push({
          severity: 'error',
          code: 'marca-invalid',
          message: `Marca estrutural do elemento ${e.id} deve ser texto`,
          elementId: e.id,
        });
      }
      if (e.marcaFixa !== undefined && typeof (e as { marcaFixa?: unknown }).marcaFixa !== 'boolean') {
        issues.push({
          severity: 'error',
          code: 'marca-fixa-invalid',
          message: `Marca fixa do elemento ${e.id} deve ser booleana`,
          elementId: e.id,
        });
      }
      if ((e as { armadura?: unknown }).armadura !== undefined) {
        for (const msg of validarArmadura((e as { armadura?: unknown }).armadura, `Armadura do elemento ${e.id}`)) {
          issues.push({ severity: 'error', code: 'armadura-invalid', message: msg, elementId: e.id });
        }
      }
      const rec = (e as { recobrimentoMm?: unknown }).recobrimentoMm;
      if (rec !== undefined) {
        if (typeof rec !== 'number' || !Number.isFinite(rec) || rec < ARMADURA_LIMITS.recobrimentoMinMm || rec > ARMADURA_LIMITS.recobrimentoMaxMm) {
          issues.push({
            severity: 'error',
            code: 'recobrimento-invalid',
            message: `RecobrimentoMm do elemento ${e.id} deve estar entre ${ARMADURA_LIMITS.recobrimentoMinMm} e ${ARMADURA_LIMITS.recobrimentoMaxMm} mm`,
            elementId: e.id,
          });
        }
      }
    }
    if (isColumn(e)) {
      if (!colTypes[e.typeId]) {
        issues.push({
          severity: 'error',
          code: 'column-missing-type',
          message: `Pilar com tipo inexistente (${e.typeId})`,
          elementId: e.id,
        });
      }
      if (!levelIds.has(e.levelId)) {
        issues.push({
          severity: 'error',
          code: 'column-missing-level',
          message: 'Pilar com nível inexistente',
          elementId: e.id,
        });
      }
      if (e.topLevelId && !levelIds.has(e.topLevelId)) {
        issues.push({
          severity: 'error',
          code: 'column-missing-top-level',
          message: 'Pilar com nível de topo inexistente',
          elementId: e.id,
        });
      }
      const z0 = levelElevation(p, e.levelId) + e.baseOffset;
      const z1 = e.topLevelId ? levelElevation(p, e.topLevelId) + e.topOffset : z0 + e.height;
      if (z1 - z0 <= 0.05) {
        issues.push({
          severity: 'error',
          code: 'column-too-short',
          message: 'Altura do pilar deve ser maior que 0,05 m',
          elementId: e.id,
        });
      }
    } else if (isBeam(e)) {
      if (!bmTypes[e.typeId]) {
        issues.push({
          severity: 'error',
          code: 'beam-missing-type',
          message: `Viga com tipo inexistente (${e.typeId})`,
          elementId: e.id,
        });
      }
      if (!levelIds.has(e.levelId)) {
        issues.push({
          severity: 'error',
          code: 'beam-missing-level',
          message: 'Viga com nível inexistente',
          elementId: e.id,
        });
      }
      if (dist(e.a, e.b) <= 0.05) {
        issues.push({
          severity: 'error',
          code: 'beam-too-short',
          message: 'Comprimento da viga deve ser maior que 0,05 m',
          elementId: e.id,
        });
      }
    } else if (isFooting(e)) {
      if (!ftTypes[e.typeId]) {
        issues.push({
          severity: 'error',
          code: 'footing-missing-type',
          message: `Sapata com tipo inexistente (${e.typeId})`,
          elementId: e.id,
        });
      }
      if (!levelIds.has(e.levelId)) {
        issues.push({
          severity: 'error',
          code: 'footing-missing-level',
          message: 'Sapata com nível inexistente',
          elementId: e.id,
        });
      }
      if (e.columnId && (!p.elements[e.columnId] || !isColumn(p.elements[e.columnId]))) {
        issues.push({
          severity: 'warning',
          code: 'footing-column-missing',
          message: 'Pilar associado à sapata não foi encontrado',
          elementId: e.id,
        });
      }
      if (e.outline !== undefined) {
        const outlineIssue = footingOutlineIssue(e.outline);
        if (outlineIssue) {
          issues.push({
            severity: 'error',
            code: 'footing-outline-invalid',
            message: `Sapata ${e.mark ? `"${e.mark}" (${e.id})` : e.id}: ${outlineIssue}`,
            elementId: e.id,
          });
        }
      }
    } else if (isPile(e)) {
      if (!pileTypeMap(p)[e.typeId]) {
        issues.push({
          severity: 'error',
          code: 'pile-missing-type',
          message: `Estaca com tipo inexistente (${e.typeId})`,
          elementId: e.id,
        });
      }
      if (!levelIds.has(e.levelId)) {
        issues.push({
          severity: 'error',
          code: 'pile-missing-level',
          message: 'Estaca com nível inexistente',
          elementId: e.id,
        });
      }
      if (!Number.isFinite(e.length) || e.length <= 0) {
        issues.push({
          severity: 'error',
          code: 'pile-invalid-length',
          message: 'Comprimento da estaca deve ser maior que zero',
          elementId: e.id,
        });
      }
    }
  }

  return issues;
}
