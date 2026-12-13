import type { Command } from './commands.ts';
import { normalizarMaterial } from './materialBlocks.ts';
import {
  baseEntityIdDe,
  baseMaterialIdDe,
  resolverSlotInstancia,
  resumirUsoMaterial,
  slotsDoElementoComMaterial,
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
export interface ContextoReatribuicao {
  /** Chaves `mapa:tipoId` editadas no próprio tipo (todos os elementos do tipo são alvo). */
  emLugar: ReadonlySet<string>;
  /** Tipos já clonados neste lote (`mapa:tipoId` → novo id), para não clonar uma vez por elemento. */
  clones: Map<string, Id>;
  /** Tipos já editados no lugar neste lote. */
  feitos: Set<string>;
}

type MapaTipos =
  | 'wallTypes'
  | 'floorTypes'
  | 'slabTypes'
  | 'ceilingTypes'
  | 'roofTypes'
  | 'columnTypes'
  | 'beamTypes'
  | 'openingTypes'
  | 'stairTypes'
  | 'rampTypes';

/** Troca o material de um tipo do elemento: clona (padrão), reaproveita o clone do lote ou edita no lugar. */
function comandosTipo<T extends { id: Id; name: string }>(
  out: Command[],
  ctx: ContextoReatribuicao | undefined,
  mapa: MapaTipos,
  mapaObj: Readonly<Record<string, T>>,
  tipo: T,
  elId: Id,
  trocar: (t: T) => T,
  upsert: (t: T) => Command,
): void {
  const chave = `${mapa}:${tipo.id}`;
  if (ctx?.emLugar.has(chave)) {
    if (!ctx.feitos.has(chave)) {
      ctx.feitos.add(chave);
      out.push(upsert(trocar(tipo)));
    }
    return;
  }
  const existente = ctx?.clones.get(chave);
  if (existente) {
    out.push({ type: 'updateElements', ids: [elId], patch: { typeId: existente } });
    return;
  }
  const novoTipoId = novoIdSemColisao(tipo.id, mapaObj, '_u');
  ctx?.clones.set(chave, novoTipoId);
  out.push(upsert({ ...trocar(tipo), id: novoTipoId, name: `${tipo.name} *` }));
  out.push({ type: 'updateElements', ids: [elId], patch: { typeId: novoTipoId } });
}

function comandosReatribuirElemento(
  project: Project,
  alvo: AlvoMaterialElemento,
  destinoId: Id,
  ctx?: ContextoReatribuicao,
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
    comandosTipo(out, ctx, 'wallTypes', project.wallTypes, t, el.id, (x) => ({ ...x, layers: trocarCamadas(x.layers, baseMat, destinoId) }), (x) => ({ type: 'upsertWallType', wallType: x }));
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
    comandosTipo(out, ctx, 'floorTypes', project.floorTypes, t, el.id, (x) => ({ ...x, layers: trocarCamadas(x.layers, baseMat, destinoId) }), (x) => ({ type: 'upsertFloorType', floorType: x }));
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
    comandosTipo(out, ctx, 'slabTypes', project.slabTypes, t, el.id, (x) => ({ ...x, layers: trocarCamadas(x.layers, baseMat, destinoId) }), (x) => ({ type: 'upsertSlabType', slabType: x }));
    return out;
  }

  if (isCeiling(el)) {
    const t = project.ceilingTypes[el.typeId];
    if (!t) return [];
    comandosTipo(out, ctx, 'ceilingTypes', project.ceilingTypes, t, el.id, (x) => ({ ...x, layers: trocarCamadas(x.layers, baseMat, destinoId) }), (x) => ({ type: 'upsertCeilingType', ceilingType: x }));
    return out;
  }

  if (isRoof(el)) {
    const t = project.roofTypes[el.typeId];
    if (!t) return [];
    comandosTipo(out, ctx, 'roofTypes', project.roofTypes, t, el.id, (x) => ({ ...x, layers: trocarCamadas(x.layers, baseMat, destinoId) }), (x) => ({ type: 'upsertRoofType', roofType: x }));
    return out;
  }

  if (isColumn(el) && project.columnTypes) {
    const t = project.columnTypes[el.typeId];
    if (!t) return [];
    comandosTipo(out, ctx, 'columnTypes', project.columnTypes, t, el.id, (x) => ({ ...x, materialId: destinoId }), (x) => ({ type: 'upsertColumnType', columnType: x }));
    return out;
  }

  if (isBeam(el) && project.beamTypes) {
    const t = project.beamTypes[el.typeId];
    if (!t) return [];
    comandosTipo(out, ctx, 'beamTypes', project.beamTypes, t, el.id, (x) => ({ ...x, materialId: destinoId }), (x) => ({ type: 'upsertBeamType', beamType: x }));
    return out;
  }

  if ((el.kind === 'door' || el.kind === 'window') && project.openingTypes) {
    const t = project.openingTypes[el.typeId];
    if (!t) return [];
    const troca = (x: typeof t): typeof t => {
      const n = { ...x };
      for (const k of ['frameMaterialId', 'leafMaterialId', 'glassMaterialId', 'hardwareMaterialId'] as const) {
        if (n[k] && baseMaterialIdDe(n[k]!) === baseMat) n[k] = destinoId;
      }
      if (n.threshold?.materialId && baseMaterialIdDe(n.threshold.materialId) === baseMat) n.threshold = { ...n.threshold, materialId: destinoId };
      if (n.sillBoard?.materialId && baseMaterialIdDe(n.sillBoard.materialId) === baseMat) n.sillBoard = { ...n.sillBoard, materialId: destinoId };
      return n;
    };
    comandosTipo(out, ctx, 'openingTypes', project.openingTypes, t, el.id, troca, (x) => ({ type: 'upsertOpeningType', openingType: x }));
    return out;
  }

  if (el.kind === 'stair' && project.stairTypes) {
    const t = project.stairTypes[el.typeId];
    if (!t) return [];
    comandosTipo(out, ctx, 'stairTypes', project.stairTypes, t, el.id, (x) => ({ ...x, materialId: destinoId }), (x) => ({ type: 'upsertStairType', stairType: x }));
    return out;
  }

  if (el.kind === 'ramp' && project.rampTypes) {
    const t = project.rampTypes[el.typeId];
    if (!t) return [];
    comandosTipo(out, ctx, 'rampTypes', project.rampTypes, t, el.id, (x) => ({ ...x, materialId: destinoId }), (x) => ({ type: 'upsertRampType', rampType: x }));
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
  const el = project.elements[baseEl];
  const slots =
    opcoes.escopo === 'elemento' && el && (el.kind === 'furniture' || isComponent(el))
      ? slotsDoElementoComMaterial(project, baseEl, alvo.materialId)
      : [];
  const reatribuir =
    slots.length > 0
      ? slots.flatMap((slotId) => comandosReatribuirElemento(project, { ...alvo, slotId }, novoMaterial.id))
      : comandosReatribuirElemento(project, alvo, novoMaterial.id);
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

/**
 * **"Substituir por outro"**: troca `deId` por `para` em todos os elementos que o usam (padrão) ou só
 * nos `elementIds` informados. Tipos de parede/piso/etc. são editados no lugar quando todos os elementos
 * do tipo entram na troca; do contrário são clonados uma única vez por tipo. Um único lote = um desfazer.
 */
export function comandosSubstituirMaterial(
  project: Project,
  deId: Id,
  para: Material,
  opcoes: { elementIds?: readonly Id[] } = {},
): Command[] {
  const base = baseMaterialIdDe(deId);
  const limpo = normalizarMaterial(para);
  if (limpo.id === base) return [];
  const uso = resumirUsoMaterial(project, base);
  const alvos = opcoes.elementIds ? uso.elementIds.filter((id) => opcoes.elementIds!.includes(id)) : uso.elementIds;
  if (alvos.length === 0) return [];
  const sel = new Set(alvos);
  const emLugar = new Set<string>();
  const MAPAS: ReadonlyArray<[string, MapaTipos]> = [
    ['wall', 'wallTypes'], ['floor', 'floorTypes'], ['slab', 'slabTypes'],
    ['ceiling', 'ceilingTypes'], ['roof', 'roofTypes'], ['column', 'columnTypes'], ['beam', 'beamTypes'],
    ['door', 'openingTypes'], ['window', 'openingTypes'], ['stair', 'stairTypes'], ['ramp', 'rampTypes'],
  ];
  const porTipo = new Map<string, { todos: boolean }>();
  for (const el of Object.values(project.elements)) {
    const m = MAPAS.find(([k]) => k === el.kind);
    const typeId = (el as { typeId?: string }).typeId;
    if (!m || !typeId) continue;
    const chave = `${m[1]}:${typeId}`;
    const acc = porTipo.get(chave) ?? { todos: true };
    if (!sel.has(el.id)) acc.todos = false;
    porTipo.set(chave, acc);
  }
  for (const [chave, acc] of porTipo) if (acc.todos) emLugar.add(chave);
  const ctx: ContextoReatribuicao = { emLugar, clones: new Map(), feitos: new Set() };
  const cmds: Command[] = [];
  for (const id of alvos) {
    const el = project.elements[id];
    if (!el) continue;
    const origem = el.kind === 'furniture' ? 'bloco' : isComponent(el) ? 'componente' : 'projeto';
    if (origem === 'projeto') {
      cmds.push(...comandosReatribuirElemento(project, { entityId: id, materialId: base, origem }, limpo.id, ctx));
    } else {
      for (const slotId of slotsDoElementoComMaterial(project, id, base)) {
        cmds.push(...comandosReatribuirElemento(project, { entityId: id, materialId: base, origem, slotId }, limpo.id, ctx));
      }
    }
  }
  if (cmds.length === 0) return [];
  return project.materials[limpo.id] ? cmds : [{ type: 'upsertMaterial', material: limpo }, ...cmds];
}
