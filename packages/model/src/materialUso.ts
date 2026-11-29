import { blake3OfText } from './blake3.ts';
import { categoriaDeMaterial, type CategoriaMaterial } from './categoriaMaterial.ts';
import type { Command } from './commands.ts';
import type { Furniture, FurnitureAsset } from './furniture/types.ts';
import { normalizarMaterial } from './materialBlocks.ts';
import { SLOT_RE, slotDeBloco, slotDeComponente, type SlotId } from './sobreposicoes.ts';
import {
  isBeam,
  isCeiling,
  isColumn,
  isComponent,
  isFloor,
  isRoof,
  isSlab,
  isWall,
  type Component,
  type Element,
  type Id,
  type Layer,
  type Material,
  type Project,
} from './types.ts';

/**
 * G-materiais-vivo (v0.2.7): análise de uso de materiais na cena, classificação de origem
 * (`projeto` | `bloco` | `componente`), clonagem por instância/elemento ("Tornar único"), aplicação por
 * arrastar-e-soltar e chave determinística de cache das esferas PBR.
 *
 * Limitação intencional da v0.2.7: em blocos importados (`furniture`) e componentes da biblioteca
 * (`component`), "Tornar único" e "Aplicar material" operam **exclusivamente sobre a instância
 * clicada** via `setSobreposicao` (`ref`), sem alterar o asset do bloco nem a família. A substituição
 * global em todos os blocos/elementos fica reservada para a v0.2.8 nos ganchos `OpcoesEscopoMaterial`.
 */

export type OrigemMaterialElemento = 'projeto' | 'bloco' | 'componente';
export type FiltroOrigemMaterial = 'todos' | 'arquitetura' | 'componentes' | 'blocos';
export type CategoriaFiltroBiblioteca =
  | 'todos'
  | 'madeira'
  | 'pedra'
  | 'ceramica'
  | 'tecido'
  | 'metal'
  | 'vidro'
  | 'tinta';

export interface UsoMaterialCena {
  materialId: Id;
  name: string;
  color: string;
  count: number;
  elementIds: Id[];
  origens: OrigemMaterialElemento[];
  origemPrincipal: OrigemMaterialElemento;
  filtros: Exclude<FiltroOrigemMaterial, 'todos'>[];
  categoria: CategoriaMaterial;
}

export interface AlvoMaterialElemento {
  entityId: string;
  materialId: string;
  origem: OrigemMaterialElemento;
  slotId?: SlotId;
}

/** Ganchos de escopo global reservados para v0.2.8 (ignorados/inativos na v0.2.7). */
export interface OpcoesEscopoMaterial {
  /** Futuro (0.2.8): aplicar também em todas as instâncias do mesmo bloco/família. */
  substituirEmTodosBlocos?: boolean;
  /** Futuro (0.2.8): substituir o material em todos os elementos que o utilizam no projeto. */
  substituirEmTodosElementos?: boolean;
  /** Nome opcional ao clonar material com Tornar único. */
  novoNome?: string;
}

/** Remove sufixo de sub-peça de entidade (`furn#0` -> `furn`). */
export function baseEntityIdDe(entityId: string): string {
  const hash = entityId.indexOf('#');
  return hash > 0 ? entityId.slice(0, hash) : entityId;
}

/** Remove sufixos sintéticos de render (`~hash`, `#smoke`, `#nu`, `#ds`) para recuperar o id base. */
export function baseMaterialIdDe(materialId: string): string {
  const tilde = materialId.indexOf('~');
  const semTilde = tilde > 0 ? materialId.slice(0, tilde) : materialId;
  const hash = semTilde.indexOf('#');
  return hash > 0 ? semTilde.slice(0, hash) : semTilde;
}

/** Classifica a origem do elemento atingido pelo conta-gotas/drag. */
export function classificarOrigemEntidade(
  project: Project,
  entityId: string,
  materialId?: string,
): OrigemMaterialElemento {
  const baseId = baseEntityIdDe(entityId);
  const el = project.elements[baseId];
  if (el?.kind === 'furniture') return 'bloco';
  if (isComponent(el)) return 'componente';
  if (!el && materialId && baseMaterialIdDe(materialId).startsWith('comp_')) return 'componente';
  return 'projeto';
}

function categoriaBibliotecaDe(m: Material): CategoriaFiltroBiblioteca {
  const cat = categoriaDeMaterial(m);
  if (cat === 'ceramicaPolida') return 'ceramica';
  if (cat === 'concreto') return 'pedra';
  if (cat === 'madeira' || cat === 'pedra' || cat === 'ceramica' || cat === 'tecido' || cat === 'metal' || cat === 'vidro' || cat === 'tinta') {
    return cat;
  }
  return 'todos';
}

/** Categoriza um material do catálogo padrão para os filtros da Biblioteca. */
export function categoriaFiltroDoMaterial(m: Material): CategoriaFiltroBiblioteca {
  return categoriaBibliotecaDe(m);
}

/** Chave determinística (16 hex BLAKE3) de cache das esferas PBR (ignora `id`/`name`). */
export function hashCacheEsferaMaterial(material: Material): string {
  const norm = normalizarMaterial(material);
  const payload = {
    color: norm.color.toLowerCase(),
    gloss: Math.round(norm.gloss * 1e4) / 1e4,
    opacity: Math.round(norm.opacity * 1e4) / 1e4,
    category: norm.category ?? '',
    aparencia: norm.aparencia ?? null,
  };
  return blake3OfText(JSON.stringify(payload)).slice(0, 16);
}

function coletarMateriaisDeElemento(project: Project, el: Element): Array<{ materialId: Id; origem: OrigemMaterialElemento }> {
  const out: Array<{ materialId: Id; origem: OrigemMaterialElemento }> = [];
  const push = (materialId: Id | undefined, origem: OrigemMaterialElemento): void => {
    if (typeof materialId === 'string' && materialId.length > 0) {
      out.push({ materialId: baseMaterialIdDe(materialId), origem });
    }
  };

  if (isWall(el)) {
    const tipo = project.wallTypes[el.typeId];
    for (const layer of tipo?.layers ?? []) push(layer.materialId, 'projeto');
    for (const fp of el.facePaints ?? []) push(fp.materialId, 'projeto');
  } else if (isFloor(el)) {
    const tipo = project.floorTypes[el.typeId];
    for (const layer of tipo?.layers ?? []) push(layer.materialId, 'projeto');
    for (const fp of el.facePaints ?? []) push(fp.materialId, 'projeto');
  } else if (isSlab(el)) {
    const tipo = project.slabTypes[el.typeId];
    for (const layer of tipo?.layers ?? []) push(layer.materialId, 'projeto');
    for (const fp of el.facePaints ?? []) push(fp.materialId, 'projeto');
  } else if (isCeiling(el)) {
    const tipo = project.ceilingTypes[el.typeId];
    for (const layer of tipo?.layers ?? []) push(layer.materialId, 'projeto');
  } else if (isRoof(el)) {
    const tipo = project.roofTypes[el.typeId];
    for (const layer of tipo?.layers ?? []) push(layer.materialId, 'projeto');
  } else if (isColumn(el)) {
    push(project.columnTypes?.[el.typeId]?.materialId, 'projeto');
  } else if (isBeam(el)) {
    push(project.beamTypes?.[el.typeId]?.materialId, 'projeto');
  } else if (el.kind === 'footing') {
    push(project.footingTypes?.[el.typeId]?.materialId, 'projeto');
  } else if (el.kind === 'stair') {
    const st = project.stairTypes[el.typeId] as { materialId?: string } | undefined;
    push(st?.materialId, 'projeto');
  } else if (el.kind === 'ramp') {
    const rt = project.rampTypes[el.typeId] as { materialId?: string } | undefined;
    push(rt?.materialId, 'projeto');
  } else if (el.kind === 'opening') {
    const ot = project.openingTypes[el.typeId] as { frameMaterialId?: string; panelMaterialId?: string; glassMaterialId?: string; threshold?: { materialId?: string } } | undefined;
    if (ot) {
      push(ot.frameMaterialId, 'projeto');
      push(ot.panelMaterialId, 'projeto');
      push(ot.glassMaterialId, 'projeto');
      push(ot.threshold?.materialId, 'projeto');
    }
  } else if (el.kind === 'terrain') {
    push((el as { materialId?: string }).materialId, 'projeto');
  } else if (el.kind === 'furniture') {
    const furn = el as Furniture;
    const asset = project.furniture?.assets[furn.assetId];
    if (asset) {
      asset.materials.forEach((fm, idx) => {
        const slot = slotDeBloco(asset, idx);
        const sob = furn.sobreposicoes?.[slot];
        if (sob?.tipo === 'ref') push(sob.materialId, 'bloco');
        else push(fm.name || `bloco:${slot}`, 'bloco');
      });
    }
    for (const sob of Object.values(furn.sobreposicoes ?? {})) {
      if (sob.tipo === 'ref') push(sob.materialId, 'bloco');
    }
  } else if (isComponent(el)) {
    const comp = el as Component;
    for (const v of Object.values(comp.values ?? {})) {
      if (typeof v === 'string' && (v.startsWith('comp_') || v.startsWith('mat_'))) {
        const slot = slotDeComponente(v);
        const sob = comp.sobreposicoes?.[slot];
        if (sob?.tipo === 'ref') push(sob.materialId, 'componente');
        else push(v, 'componente');
      }
    }
    for (const [slot, sob] of Object.entries(comp.sobreposicoes ?? {})) {
      if (sob.tipo === 'ref') push(sob.materialId, 'componente');
      else if (slot.startsWith('c:')) push(slot.slice(2), 'componente');
    }
  }
  return out;
}

/** Lista todos os materiais atualmente usados pelos elementos da cena, em ordem estável. */
export function listarMateriaisNaCena(project: Project): UsoMaterialCena[] {
  const mapa = new Map<
    Id,
    {
      materialId: Id;
      elements: Set<Id>;
      origens: Set<OrigemMaterialElemento>;
      filtros: Set<Exclude<FiltroOrigemMaterial, 'todos'>>;
    }
  >();

  for (const id of Object.keys(project.elements).sort()) {
    const el = project.elements[id];
    if (!el) continue;
    for (const item of coletarMateriaisDeElemento(project, el)) {
      let acc = mapa.get(item.materialId);
      if (!acc) {
        acc = {
          materialId: item.materialId,
          elements: new Set<Id>(),
          origens: new Set<OrigemMaterialElemento>(),
          filtros: new Set<Exclude<FiltroOrigemMaterial, 'todos'>>(),
        };
        mapa.set(item.materialId, acc);
      }
      acc.elements.add(el.id);
      acc.origens.add(item.origem);
      if (item.origem === 'bloco') acc.filtros.add('blocos');
      else if (item.origem === 'componente') acc.filtros.add('componentes');
      else acc.filtros.add('arquitetura');
    }
  }

  const out: UsoMaterialCena[] = [];
  for (const acc of mapa.values()) {
    const mat = project.materials[acc.materialId];
    const origens = [...acc.origens];
    const origemPrincipal: OrigemMaterialElemento = origens.includes('projeto')
      ? 'projeto'
      : origens.includes('componente')
        ? 'componente'
        : 'bloco';
    const name = mat?.name ?? acc.materialId;
    const color = mat?.color ?? '#c8ccd0';
    out.push({
      materialId: acc.materialId,
      name,
      color,
      count: acc.elements.size,
      elementIds: [...acc.elements].sort(),
      origens,
      origemPrincipal,
      filtros: [...acc.filtros],
      categoria: categoriaDeMaterial({ id: acc.materialId, name, ...(mat?.category ? { category: mat.category } : {}) }),
    });
  }
  out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return out;
}

/** Resolve o slot de instância (`b:...` ou `c:...`) quando o alvo é um bloco importado ou componente. */
export function resolverSlotInstancia(
  project: Project,
  entityId: string,
  materialId: string,
): SlotId | undefined {
  const baseEl = baseEntityIdDe(entityId);
  const baseMat = baseMaterialIdDe(materialId);
  const el = project.elements[baseEl];
  if (!el) return undefined;

  if (el.kind === 'furniture') {
    const furn = el as Furniture;
    const asset: FurnitureAsset | undefined = project.furniture?.assets[furn.assetId];
    if (!asset || asset.materials.length === 0) return undefined;
    for (const [slot, sob] of Object.entries(furn.sobreposicoes ?? {})) {
      if (sob.tipo === 'ref' && sob.materialId === baseMat && SLOT_RE.test(slot)) return slot;
    }
    const idx = asset.materials.findIndex((fm, i) => fm.name === baseMat || slotDeBloco(asset, i) === baseMat);
    const slot = slotDeBloco(asset, idx >= 0 ? idx : 0);
    return SLOT_RE.test(slot) ? slot : undefined;
  }

  if (isComponent(el)) {
    const comp = el as Component;
    for (const [slot, sob] of Object.entries(comp.sobreposicoes ?? {})) {
      if (sob.tipo === 'ref' && sob.materialId === baseMat && SLOT_RE.test(slot)) return slot;
    }
    const candidato = slotDeComponente(baseMat);
    if (SLOT_RE.test(candidato)) return candidato;
    const fallback = slotDeComponente('comp_corpo');
    return SLOT_RE.test(fallback) ? fallback : undefined;
  }

  return undefined;
}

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
    const matchingPaints = (el.facePaints ?? []).filter((fp) => baseMaterialIdDe(fp.materialId) === baseMat);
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
    const matchingPaints = (el.facePaints ?? []).filter((fp) => baseMaterialIdDe(fp.materialId) === baseMat);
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
    const matchingPaints = (el.facePaints ?? []).filter((fp) => baseMaterialIdDe(fp.materialId) === baseMat);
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

function clonarMaterialBase(project: Project, alvo: AlvoMaterialElemento, novoNome?: string): Material {
  const baseId = baseMaterialIdDe(alvo.materialId);
  const existente = project.materials[baseId];
  const novoId = novoIdSemColisao(baseId || 'mat', project.materials, '_unico');
  if (existente) {
    const clonado = structuredClone(existente);
    clonado.id = novoId;
    clonado.name = novoNome?.trim() || `${existente.name} (único)`;
    return normalizarMaterial(clonado);
  }
  // Fallback para materiais embutidos de bloco/componente que ainda não estão em Project.materials.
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

/**
 * **"Tornar único"** (v0.2.7): clona o material alvo em `Project.materials` e reatribui **somente o
 * elemento clicado** (preservando os demais elementos e nunca mutando assets de blocos nem famílias).
 */
export function comandosTornarMaterialUnico(
  project: Project,
  alvo: AlvoMaterialElemento,
  opcoes: OpcoesEscopoMaterial = {},
): { novoMaterial: Material; commands: Command[] } | null {
  const baseEl = baseEntityIdDe(alvo.entityId);
  if (!project.elements[baseEl]) return null;
  const novoMaterial = clonarMaterialBase(project, alvo, opcoes.novoNome);
  const reatribuir = comandosReatribuirElemento(project, alvo, novoMaterial.id);
  if (reatribuir.length === 0) return null;
  return {
    novoMaterial,
    commands: [{ type: 'upsertMaterial', material: novoMaterial }, ...reatribuir],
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
