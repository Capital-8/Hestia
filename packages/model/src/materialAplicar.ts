import type { Command } from './commands.ts';
import { normalizarMaterial } from './materialBlocks.ts';
import {
  baseEntityIdDe,
  baseMaterialIdDe,
  resolverSlotInstancia,
  type AlvoMaterialElemento,
  type OpcoesEscopoMaterial,
} from './materialUso.ts';
import {
  isBeam,
  isCeiling,
  isColumn,
  isComponent,
  isFloor,
  isRoof,
  isSlab,
  isWall,
  type Id,
  type Layer,
  type Material,
  type Project,
} from './types.ts';

function novoIdSemColisao(base: string, existing: Readonly<Record<string, unknown>>, sufixo: string): Id {
  const stem = `${base}${sufixo}`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 48);
  if (!(stem in existing)) return stem;
  for (let i = 2; i < 10_000; i += 1) {
    const cand = `${stem}_${i}`;
    if (!(cand in existing)) return cand;
  }
  return `${stem}_${Date.now()}`;
}

function trocarCamadas(layers: readonly Layer[], de: Id, para: Id): Layer[] {
  let alterou = false;
  const out = layers.map((l) => {
    if (l.materialId !== de) return l;
    alterou = true;
    return { ...l, materialId: para };
  });
  return alterou ? out : layers.map((l, i) => (i === layers.length - 1 ? { ...l, materialId: para } : l));
}

/**
 * Monta os comandos para reatribuir **somente o elemento alvo** para `destinoId`, clonando
 * tipos compartilhados quando necessário ou usando `setSobreposicao` em blocos/componentes.
 */
function comandosReatribuirElemento(
  project: Project,
  alvo: AlvoMaterialElemento,
  destinoId: Id,
): Command[] {
  const baseElId = baseEntityIdDe(alvo.entityId);
  const el = project.elements[baseElId];
  if (!el) return [];

  if (el.kind === 'furniture' || isComponent(el)) {
    const slot = alvo.slotId ?? resolverSlotInstancia(project, baseElId, alvo.materialId);
    if (!slot) return [];
    // v0.2.7: sempre instância única (`aplicarATodas` fica reservado para 0.2.8).
    return [{
      type: 'setSobreposicao',
      alvo: { kind: el.kind === 'furniture' ? 'furniture' : 'component', id: el.id },
      slot,
      valor: { tipo: 'ref', materialId: destinoId },
    }];
  }

  const baseMat = baseMaterialIdDe(alvo.materialId);
  const out: Command[] = [];

  if (isWall(el)) {
    const matchingPaints = (el.facePaints ?? []).filter((fp) => (fp.materialId ? baseMaterialIdDe(fp.materialId) === baseMat : false));
    if (matchingPaints.length > 0) {
      for (const fp of matchingPaints) {
        out.push({ type: 'setFacePaint', elementId: el.id, entry: { ...fp, materialId: destinoId } });
      }
      return out;
    }
    const t = project.wallTypes[el.typeId];
    if (!t) return [];
    const novoTipoId = novoIdSemColisao(t.id, project.wallTypes, '_u');
    out.push({ type: 'upsertWallType', wallType: { ...t, id: novoTipoId, name: `${t.name} *`, layers: trocarCamadas(t.layers, baseMat, destinoId) } });
    out.push({ type: 'updateElements', ids: [el.id], patch: { typeId: novoTipoId } });
    return out;
  }

  if (isFloor(el)) {
    const matchingPaints = (el.facePaints ?? []).filter((fp) => (fp.materialId ? baseMaterialIdDe(fp.materialId) === baseMat : false));
    if (matchingPaints.length > 0) {
      for (const fp of matchingPaints) {
        out.push({ type: 'setFacePaint', elementId: el.id, entry: { ...fp, materialId: destinoId } });
      }
      return out;
    }
    const t = project.floorTypes[el.typeId];
    if (!t) return [];
    const novoTipoId = novoIdSemColisao(t.id, project.floorTypes, '_u');
    out.push({ type: 'upsertFloorType', floorType: { ...t, id: novoTipoId, name: `${t.name} *`, layers: trocarCamadas(t.layers, baseMat, destinoId) } });
    out.push({ type: 'updateElements', ids: [el.id], patch: { typeId: novoTipoId } });
    return out;
  }

  if (isSlab(el)) {
    const matchingPaints = (el.facePaints ?? []).filter((fp) => (fp.materialId ? baseMaterialIdDe(fp.materialId) === baseMat : false));
    if (matchingPaints.length > 0) {
      for (const fp of matchingPaints) {
        out.push({ type: 'setFacePaint', elementId: el.id, entry: { ...fp, materialId: destinoId } });
      }
      return out;
    }
    const t = project.slabTypes[el.typeId];
    if (!t) return [];
    const novoTipoId = novoIdSemColisao(t.id, project.slabTypes, '_u');
    out.push({ type: 'upsertSlabType', slabType: { ...t, id: novoTipoId, name: `${t.name} *`, layers: trocarCamadas(t.layers, baseMat, destinoId) } });
    out.push({ type: 'updateElements', ids: [el.id], patch: { typeId: novoTipoId } });
    return out;
  }

  if (isCeiling(el)) {
    const t = project.ceilingTypes[el.typeId];
    if (!t) return [];
    const novoTipoId = novoIdSemColisao(t.id, project.ceilingTypes, '_u');
    out.push({ type: 'upsertCeilingType', ceilingType: { ...t, id: novoTipoId, name: `${t.name} *`, layers: trocarCamadas(t.layers, baseMat, destinoId) } });
    out.push({ type: 'updateElements', ids: [el.id], patch: { typeId: novoTipoId } });
    return out;
  }

  if (isRoof(el)) {
    const t = project.roofTypes[el.typeId];
    if (!t) return [];
    const novoTipoId = novoIdSemColisao(t.id, project.roofTypes, '_u');
    out.push({ type: 'upsertRoofType', roofType: { ...t, id: novoTipoId, name: `${t.name} *`, layers: trocarCamadas(t.layers, baseMat, destinoId) } });
    out.push({ type: 'updateElements', ids: [el.id], patch: { typeId: novoTipoId } });
    return out;
  }

  if (isColumn(el) && project.columnTypes) {
    const t = project.columnTypes[el.typeId];
    if (!t) return [];
    const novoTipoId = novoIdSemColisao(t.id, project.columnTypes, '_u');
    out.push({ type: 'upsertColumnType', columnType: { ...t, id: novoTipoId, name: `${t.name} *`, materialId: destinoId } });
    out.push({ type: 'updateElements', ids: [el.id], patch: { typeId: novoTipoId } });
    return out;
  }

  if (isBeam(el) && project.beamTypes) {
    const t = project.beamTypes[el.typeId];
    if (!t) return [];
    const novoTipoId = novoIdSemColisao(t.id, project.beamTypes, '_u');
    out.push({ type: 'upsertBeamType', beamType: { ...t, id: novoTipoId, name: `${t.name} *`, materialId: destinoId } });
    out.push({ type: 'updateElements', ids: [el.id], patch: { typeId: novoTipoId } });
    return out;
  }

  if (el.kind === 'terrain') {
    out.push({ type: 'updateTerrain', id: el.id, patch: { materialId: destinoId } });
    return out;
  }

  return [];
}

function clonarMaterialBase(
  project: Project,
  alvo: AlvoMaterialElemento,
  novoNome?: string,
  materialBaseFallback?: Material | null,
): Material {
  const baseId = baseMaterialIdDe(alvo.materialId);
  const existente = project.materials[baseId] ?? materialBaseFallback ?? undefined;
  const novoId = novoIdSemColisao(baseId || 'mat', project.materials, '_unico');
  if (existente) {
    const clonado = structuredClone(existente);
    clonado.id = novoId;
    clonado.name = novoNome?.trim() || `${existente.name} (único)`;
    return normalizarMaterial(clonado);
  }
  return normalizarMaterial({
    id: novoId,
    name: novoNome?.trim() || `${baseId} (único)`,
    color: '#c8ccd0',
    hatch: 'none',
    gloss: 0.25,
    opacity: 1,
    cost: 0,
    unit: 'm2',
  });
}

function usosSobreposicaoRef(project: Project, materialId: Id): number {
  let count = 0;
  for (const el of Object.values(project.elements)) {
    const sobs = (el as { sobreposicoes?: Record<string, { tipo: string; materialId?: string }> }).sobreposicoes;
    if (!sobs) continue;
    for (const sob of Object.values(sobs)) {
      if (sob.tipo === 'ref' && sob.materialId === materialId) {
        count += 1;
        break;
      }
    }
  }
  return count;
}

/**
 * **"Tornar único"** (v0.2.7): clona o material alvo em `Project.materials` e reatribui **somente o
 * elemento clicado** (preservando os demais elementos e nunca mutando assets de blocos nem famílias).
 */
export function comandosTornarMaterialUnico(
  project: Project,
  alvo: AlvoMaterialElemento,
  opcoes: OpcoesEscopoMaterial = {},
  materialBaseFallback?: Material | null,
): { novoMaterial: Material; commands: Command[] } | null {
  const baseEl = baseEntityIdDe(alvo.entityId);
  if (!project.elements[baseEl]) return null;
  const novoMaterial = clonarMaterialBase(project, alvo, opcoes.novoNome, materialBaseFallback);
  const reatribuir = comandosReatribuirElemento(project, alvo, novoMaterial.id);
  if (reatribuir.length === 0) return null;
  return {
    novoMaterial,
    commands: [{ type: 'upsertMaterial', material: novoMaterial }, ...reatribuir],
  };
}

/**
 * Aplica edição ao vivo/commit respeitando o escopo de instância: em componentes da biblioteca e
 * blocos importados, grava sempre uma sobreposição por instância (`setSobreposicao`) sem alterar a
 * família/asset original nem outras instâncias que compartilhem o mesmo material base.
 */
export function comandosEditarMaterialNaInstancia(
  project: Project,
  alvo: AlvoMaterialElemento | null,
  materialEditado: Material,
  materialBaseFallback?: Material | null,
): { material: Material; commands: Command[]; slotId?: string } {
  const limpo = normalizarMaterial(materialEditado);
  if (!alvo || alvo.origem === 'projeto') {
    return {
      material: limpo,
      commands: [{ type: 'upsertMaterial', material: limpo }],
    };
  }
  const baseEl = baseEntityIdDe(alvo.entityId);
  const el = project.elements[baseEl];
  if (!el || (el.kind !== 'furniture' && !isComponent(el))) {
    return {
      material: limpo,
      commands: [{ type: 'upsertMaterial', material: limpo }],
    };
  }
  const slot = alvo.slotId ?? resolverSlotInstancia(project, baseEl, alvo.materialId);
  if (!slot) {
    return {
      material: limpo,
      commands: [{ type: 'upsertMaterial', material: limpo }],
    };
  }

  const sobs = (el as { sobreposicoes?: Record<string, { tipo: string; materialId?: string }> }).sobreposicoes;
  const existente = sobs?.[slot];
  if (
    existente?.tipo === 'ref' &&
    existente.materialId &&
    project.materials[existente.materialId] &&
    usosSobreposicaoRef(project, existente.materialId) <= 1
  ) {
    const atualizado = normalizarMaterial({ ...limpo, id: existente.materialId });
    return {
      material: atualizado,
      slotId: slot,
      commands: [{ type: 'upsertMaterial', material: atualizado }],
    };
  }

  const baseId = baseMaterialIdDe(limpo.id || alvo.materialId);
  const novoId = novoIdSemColisao(baseId || 'mat', project.materials, '_inst');
  const baseNome = limpo.name?.trim() || materialBaseFallback?.name?.trim() || baseId || 'Material';
  const unico = normalizarMaterial({
    ...limpo,
    id: novoId,
    name: baseNome.endsWith('(único)') ? baseNome : `${baseNome} (único)`,
  });
  return {
    material: unico,
    slotId: slot,
    commands: [
      { type: 'upsertMaterial', material: unico },
      {
        type: 'setSobreposicao',
        alvo: { kind: el.kind === 'furniture' ? 'furniture' : 'component', id: el.id },
        slot,
        valor: { tipo: 'ref', materialId: unico.id },
      },
    ],
  };
}

/**
 * Aplica um material (do projeto ou da biblioteca CC0) sobre o elemento atingido no palco.
 * Se o material ainda não existir em `Project.materials`, inclui `upsertMaterial` no mesmo lote.
 */
export function comandosAplicarMaterialNoElemento(
  project: Project,
  alvo: AlvoMaterialElemento,
  materialDestino: Material,
  _opcoes: OpcoesEscopoMaterial = {},
): Command[] {
  const baseEl = baseEntityIdDe(alvo.entityId);
  if (!project.elements[baseEl]) return [];
  const limpo = normalizarMaterial(materialDestino);
  const pre: Command[] = project.materials[limpo.id] ? [] : [{ type: 'upsertMaterial', material: limpo }];
  const reatribuir = comandosReatribuirElemento(project, alvo, limpo.id);
  if (reatribuir.length === 0) return [];
  return [...pre, ...reatribuir];
}
