import { blake3OfText } from './blake3.ts';
import { categoriaDeMaterial, type CategoriaMaterial } from './categoriaMaterial.ts';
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
  type Material,
  type Project,
} from './types.ts';

export {
  comandosAplicarMaterialNoElemento,
  comandosEditarMaterialNaInstancia,
  comandosSubstituirMaterial,
  comandosTornarMaterialUnico,
} from './materialAplicar.ts';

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
  sceneMaterialId?: string;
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
  /**
   * Alcance do "Tornar único" em blocos e componentes: `'elemento'` troca todas as faces do elemento
   * clicado que usam o material; `'face'` só a face (slot) clicada. Ausente = só a face clicada.
   */
  escopo?: 'elemento' | 'face';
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
export function hashCacheEsferaMaterial(
  material: Material,
  studio?: 'neutral' | 'light' | 'dark' | 'exterior',
  forma?: { shape?: FormaMiniatura; yawDeg?: number },
): string {
  const norm = normalizarMaterial(material);
  const payload = {
    color: norm.color.toLowerCase(),
    gloss: Math.round(norm.gloss * 1e4) / 1e4,
    opacity: Math.round(norm.opacity * 1e4) / 1e4,
    category: norm.category ?? '',
    aparencia: norm.aparencia ?? null,
    ...(studio && studio !== 'neutral' ? { studio } : {}),
    // Forma e giro só entram quando fogem do padrão (esfera sem giro): os hashes antigos continuam válidos.
    ...(forma?.shape && forma.shape !== 'sphere' ? { shape: forma.shape } : {}),
    ...(forma?.yawDeg ? { yaw: Math.round(forma.yawDeg) } : {}),
  };
  return blake3OfText(JSON.stringify(payload)).slice(0, 16);
}

export function coletarMateriaisDeElemento(project: Project, el: Element): Array<{ materialId: Id; origem: OrigemMaterialElemento }> {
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
  } else if (el.kind === 'door' || el.kind === 'window') {
    const ot = project.openingTypes[el.typeId];
    if (ot) {
      push(ot.frameMaterialId, 'projeto');
      push(ot.leafMaterialId, 'projeto');
      push(ot.glassMaterialId, 'projeto');
      push(ot.hardwareMaterialId, 'projeto');
      push(ot.threshold?.materialId, 'projeto');
      push(ot.sillBoard?.materialId, 'projeto');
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
    const idx = asset.materials.findIndex(
      (fm, i) => fm.id === baseMat || fm.name === baseMat || slotDeBloco(asset, i) === baseMat,
    );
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

/** Resumo de uso de um material no projeto: contagem para o aviso do conta-gotas. */
export interface ResumoUsoMaterial {
  materialId: Id;
  /** Faces/camadas/slots que usam o material (cada ocorrência conta uma). */
  faces: number;
  elementos: number;
  pavimentos: number;
  elementIds: Id[];
  levelIds: Id[];
}

/** Conta onde o material é usado: faces, elementos e pavimentos distintos. */
export function resumirUsoMaterial(project: Project, materialId: Id): ResumoUsoMaterial {
  const base = baseMaterialIdDe(materialId);
  const elementIds: Id[] = [];
  const levels = new Set<Id>();
  let faces = 0;
  for (const id of Object.keys(project.elements).sort()) {
    const el = project.elements[id];
    if (!el) continue;
    const n = coletarMateriaisDeElemento(project, el).filter((i) => i.materialId === base).length;
    if (n === 0) continue;
    faces += n;
    elementIds.push(el.id);
    const direto = (el as { levelId?: Id }).levelId;
    // Portas e janelas não têm pavimento próprio: valem o da parede hospedeira.
    const hospedeira = (el as { wallId?: Id; hostId?: Id }).wallId ?? (el as { hostId?: Id }).hostId;
    const lv = direto ?? (hospedeira ? (project.elements[hospedeira] as { levelId?: Id } | undefined)?.levelId : undefined);
    if (typeof lv === 'string' && lv.length > 0) levels.add(lv);
  }
  return {
    materialId: base,
    faces,
    elementos: elementIds.length,
    pavimentos: levels.size,
    elementIds,
    levelIds: [...levels].sort(),
  };
}

/** Slots (blocos/componentes) de um elemento cujo material efetivo é `materialId`. */
export function slotsDoElementoComMaterial(project: Project, elementId: Id, materialId: Id): SlotId[] {
  const base = baseMaterialIdDe(materialId);
  const el = project.elements[baseEntityIdDe(elementId)];
  const out: SlotId[] = [];
  if (!el) return out;
  if (el.kind === 'furniture') {
    const furn = el as Furniture;
    const asset = project.furniture?.assets[furn.assetId];
    asset?.materials.forEach((fm, idx) => {
      const slot = slotDeBloco(asset, idx);
      const sob = furn.sobreposicoes?.[slot];
      const efetivo = sob?.tipo === 'ref' ? sob.materialId : fm.name || `bloco:${slot}`;
      if (efetivo !== undefined && baseMaterialIdDe(efetivo) === base && SLOT_RE.test(slot)) out.push(slot);
    });
  } else if (isComponent(el)) {
    const comp = el as Component;
    for (const v of Object.values(comp.values ?? {})) {
      if (typeof v !== 'string' || !(v.startsWith('comp_') || v.startsWith('mat_'))) continue;
      const slot = slotDeComponente(v);
      const sob = comp.sobreposicoes?.[slot];
      const efetivo = sob?.tipo === 'ref' ? sob.materialId : v;
      if (baseMaterialIdDe(efetivo) === base && SLOT_RE.test(slot) && !out.includes(slot)) out.push(slot);
    }
    for (const [slot, sob] of Object.entries(comp.sobreposicoes ?? {})) {
      if (sob.tipo === 'ref' && baseMaterialIdDe(sob.materialId) === base && SLOT_RE.test(slot) && !out.includes(slot)) out.push(slot);
    }
  }
  return out;
}

/** Forma do objeto na miniatura: esfera, pano dobrado (tecido) ou placa com relevo (piso/revestimento). */
export type FormaMiniatura = 'sphere' | 'cloth' | 'slab';

/** Forma da miniatura por categoria: tecido = pano; madeira, pedra, concreto e cerâmica = placa; o resto = esfera. */
export function formaMiniaturaDoMaterial(m: Pick<Material, 'id' | 'name' | 'category'>): FormaMiniatura {
  const cat = categoriaDeMaterial(m);
  if (cat === 'tecido') return 'cloth';
  if (cat === 'madeira' || cat === 'pedra' || cat === 'concreto' || cat === 'ceramica' || cat === 'ceramicaPolida') return 'slab';
  return 'sphere';
}

export type FiltroUsoBiblioteca = 'todos' | 'em-uso' | 'nao-usados';

export interface FiltroBiblioteca {
  busca?: string;
  categoria?: CategoriaFiltroBiblioteca;
  somenteFavoritos?: boolean;
  uso?: FiltroUsoBiblioteca;
}

export interface ResultadoBiblioteca {
  itens: Material[];
  /** Contagens sobre o universo já filtrado por busca/categoria/favoritos (para os rótulos dos chips). */
  contagens: { todos: number; emUso: number; naoUsados: number };
}

/**
 * Filtra a biblioteca única de materiais: busca por nome/id, categoria, favoritos e uso no projeto
 * (`Em uso` = algum elemento usa; `Não usados` = nenhum). Mesma função para o gerenciador, os componentes e
 * o editor de móveis.
 */
export function filtrarBibliotecaMateriais(
  materiais: readonly Material[],
  usados: ReadonlySet<Id>,
  favoritos: ReadonlySet<Id>,
  filtro: FiltroBiblioteca = {},
): ResultadoBiblioteca {
  const q = (filtro.busca ?? '').trim().toLowerCase();
  const base = materiais.filter((m) => {
    if (filtro.categoria && filtro.categoria !== 'todos' && categoriaFiltroDoMaterial(m) !== filtro.categoria) return false;
    if (filtro.somenteFavoritos && !favoritos.has(m.id)) return false;
    if (q && !m.name.toLowerCase().includes(q) && !m.id.toLowerCase().includes(q)) return false;
    return true;
  });
  const emUso = base.filter((m) => usados.has(m.id)).length;
  const uso = filtro.uso ?? 'todos';
  const itens = uso === 'em-uso' ? base.filter((m) => usados.has(m.id)) : uso === 'nao-usados' ? base.filter((m) => !usados.has(m.id)) : base;
  return { itens, contagens: { todos: base.length, emUso, naoUsados: base.length - emUso } };
}

/** Ids de materiais em uso no projeto (elementos, tipos e sobreposições), a partir de [`listarMateriaisNaCena`]. */
export function idsMateriaisEmUso(project: Project): Set<Id> {
  return new Set(listarMateriaisNaCena(project).map((u) => u.materialId));
}

/** Hash de cache da miniatura exibida na UI: inclui a forma própria do material (esfera, pano ou placa) e o giro. */
export function hashMiniaturaMaterial(material: Material, studio?: 'neutral' | 'light' | 'dark' | 'exterior', yawDeg = 0): string {
  return hashCacheEsferaMaterial(material, studio, { shape: formaMiniaturaDoMaterial(material), yawDeg });
}
