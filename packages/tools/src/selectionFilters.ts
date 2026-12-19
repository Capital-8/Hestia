import { isBeam, isCeiling, isColumn, isComponent, isFloor, isFooting, isGuardaCorpo, isOpening, isRamp, isRoof, isRoom, isSlab, isStair, isWall, type Element, type Id, type Project } from '@hestia/model';
import { t as translate, type Lang } from './i18n.ts';

/** Categorias de filtro: arquitetura e estrutura do projeto. */
export type ElementCategory =
  | 'walls'
  | 'doors'
  | 'windows'
  | 'floors'
  | 'slabs'
  | 'ceilings'
  | 'roofs'
  | 'stairs'
  | 'ramps'
  | 'rooms'
  | 'columns'
  | 'beams'
  | 'footings';

/** O elemento pertence ao nível (ou passa em qualquer nível quando `levelId === null`, caso da vista 3D)? */
function onLevel(p: Project, id: Id, levelId: Id | null): boolean {
  const e = p.elements[id];
  if (
    isWall(e) ||
    isFloor(e) ||
    isSlab(e) ||
    isCeiling(e) ||
    isRoof(e) ||
    isStair(e) ||
    isRamp(e) ||
    isRoom(e) ||
    isGuardaCorpo(e) ||
    isColumn(e) ||
    isBeam(e) ||
    isFooting(e) ||
    isComponent(e)
  ) {
    return levelId === null || e.levelId === levelId;
  }
  if (isOpening(e)) {
    const host = p.elements[e.hostId];
    return isWall(host) && (levelId === null || host.levelId === levelId);
  }
  return false;
}

/** Nível de qualquer elemento (aberturas seguem o hospedeiro; o que não tem nível devolve null). */
export function levelOfElement(p: Project, e: Element): Id | null {
  if (isOpening(e)) {
    const host = p.elements[e.hostId];
    return host && 'levelId' in host ? host.levelId : null;
  }
  return 'levelId' in e ? e.levelId : null;
}

/** Filtro de seleção por família, nível, tipo ou categoria. Campos ausentes ou vazios não restringem aquele eixo. */
export interface SelectionFilter {
  readonly families?: readonly Id[];
  /** `null` ou ausente = todos os níveis; lista = só os níveis dados. */
  readonly levels?: readonly Id[] | null;
  readonly types?: readonly Id[];
  readonly kinds?: readonly Element['kind'][];
}

const vazio = (lista: readonly unknown[] | undefined): boolean => lista === undefined || lista.length === 0;

/**
 * Elementos do projeto que passam no filtro (por família de componente, nível, tipo ou kind), na ordem do projeto e sem os
 * bloqueados/disciplinas. Sem filtro, devolve todos. É a mesma regra para a janela, o "Mesmo tipo", o Ctrl+A e o filtro da
 * barra: nada de laço O(n²) nem limite de quantidade.
 */
export function idsByFilter(p: Project, filtro: SelectionFilter = {}, bloqueados?: ReadonlySet<Id>): Id[] {
  const familias = vazio(filtro.families) ? null : new Set(filtro.families);
  const niveis = filtro.levels === null || filtro.levels === undefined || filtro.levels.length === 0 ? null : new Set(filtro.levels);
  const tipos = vazio(filtro.types) ? null : new Set(filtro.types);
  const kinds = vazio(filtro.kinds) ? null : new Set(filtro.kinds);
  const out: Id[] = [];
  for (const e of Object.values(p.elements)) {
    if (bloqueados?.has(e.id)) continue;
    if (familias && (!isComponent(e) || !familias.has(e.familyId))) continue;
    if (niveis) {
      const lv = levelOfElement(p, e);
      if (lv === null || !niveis.has(lv)) continue;
    }
    if (kinds && !kinds.has(e.kind)) continue;
    if (tipos) {
      if (isComponent(e) ? !(tipos.has(e.familyId) || (e.typeId !== null && tipos.has(e.typeId))) : !('typeId' in e && tipos.has(e.typeId))) continue;
    }
    out.push(e.id);
  }
  return out;
}

/** Componentes de uma família num nível (ou em todos os níveis quando `levelId === null`). */
export function idsOfComponentFamily(p: Project, levelId: Id | null, familyId: Id, bloqueados?: ReadonlySet<Id>): Id[] {
  return idsByFilter(p, { families: [familyId], levels: levelId === null ? null : [levelId] }, bloqueados);
}

/** Componentes que passam no filtro de família/nível/tipo (sem limite de quantidade). */
export function idsOfComponents(p: Project, filtro: Omit<SelectionFilter, 'kinds'> = {}, bloqueados?: ReadonlySet<Id>): Id[] {
  return idsByFilter(p, { ...filtro, kinds: ['component'] }, bloqueados);
}

/** Todos os elementos do nível (ou de todo o projeto quando `levelId === null`) que usam o tipo `typeId`. */
export function idsOfType(p: Project, levelId: Id | null, typeId: Id, bloqueados?: ReadonlySet<Id>): Id[] {
  return Object.values(p.elements)
    .filter(
      (e) =>
        !bloqueados?.has(e.id) &&
        (isWall(e) ||
          isOpening(e) ||
          isFloor(e) ||
          isSlab(e) ||
          isCeiling(e) ||
          isRoof(e) ||
          isStair(e) ||
          isRamp(e) ||
          isGuardaCorpo(e) ||
          isColumn(e) ||
          isBeam(e) ||
          isFooting(e) ||
          (isComponent(e) && e.familyId === typeId)) &&
        (!isComponent(e) ? e.typeId === typeId : true) &&
        onLevel(p, e.id, levelId),
    )
    .map((e) => e.id);
}

/** Todos os elementos de uma categoria no nível. */
export function idsOfCategory(p: Project, levelId: Id, category: ElementCategory, bloqueados?: ReadonlySet<Id>): Id[] {
  return Object.values(p.elements)
    .filter((e) => {
      if (bloqueados?.has(e.id)) return false;
      if (category === 'walls') return isWall(e) && onLevel(p, e.id, levelId);
      if (category === 'floors') return isFloor(e) && onLevel(p, e.id, levelId);
      if (category === 'slabs') return isSlab(e) && onLevel(p, e.id, levelId);
      if (category === 'ceilings') return isCeiling(e) && onLevel(p, e.id, levelId);
      if (category === 'roofs') return isRoof(e) && onLevel(p, e.id, levelId);
      if (category === 'stairs') return isStair(e) && onLevel(p, e.id, levelId);
      if (category === 'ramps') return isRamp(e) && onLevel(p, e.id, levelId);
      if (category === 'rooms') return isRoom(e) && onLevel(p, e.id, levelId);
      if (category === 'columns') return isColumn(e) && onLevel(p, e.id, levelId);
      if (category === 'beams') return isBeam(e) && onLevel(p, e.id, levelId);
      if (category === 'footings') return isFooting(e) && onLevel(p, e.id, levelId);
      if (category === 'doors') return isOpening(e) && e.kind === 'door' && onLevel(p, e.id, levelId);
      return isOpening(e) && e.kind === 'window' && onLevel(p, e.id, levelId);
    })
    .map((e) => e.id);
}

/**
 * Tipo dos elementos selecionados. Devolve erro em texto se a seleção está vazia ou mistura tipos.
 */
export function selectedTypeId(p: Project, ids: Id[], lang: Lang = 'pt'): { typeId: Id } | { error: string } {
  const types = new Set<Id>();
  for (const id of ids) {
    const e = p.elements[id];
    if (
      isWall(e) ||
      isOpening(e) ||
      isFloor(e) ||
      isSlab(e) ||
      isCeiling(e) ||
      isRoof(e) ||
      isStair(e) ||
      isRamp(e) ||
      isGuardaCorpo(e) ||
      isColumn(e) ||
      isBeam(e) ||
      isFooting(e)
    ) {
      types.add(e.typeId);
    } else if (isComponent(e)) {
      // Componentes de família: o "tipo" do conjunto é a família (o `typeId` do componente é a variante interna).
      types.add(e.familyId);
    }
  }
  if (types.size === 0) return { error: translate(lang, 'tl_msg_filter_select_first') };
  if (types.size > 1) return { error: translate(lang, 'tl_msg_filter_mixed') };
  return { typeId: [...types][0]! };
}
