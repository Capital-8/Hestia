import { applyTransform, dist, type Transform, type Vec2 } from '@hestia/geom';
import type { Command } from './commands.ts';
import { newId } from './ids.ts';
import { t, type Lang } from './i18n.ts';
import { isBuiltinDiscipline, isDisciplineId, type Discipline } from './planView.ts';
import type { SectionAnnotations } from './sectionAnnotations.ts';
import { sectionLevelExtentIssue } from './sectionLevelExtents.ts';
import { sectionLevelHeadIssue } from './sectionLevelHeads.ts';
import {
  SECTION_MAX_VERTICES,
  SECTION_MIN_LENGTH,
  sectionPathPoints,
} from './sectionPath.ts';
import {
  isColumn,
  isWall,
  type Id,
  type Project,
  type SectionRef,
  type SectionRole,
  type SectionView,
} from './types.ts';

export {
  ELEVATION_PIN_MIN_DIAMETER_MM,
  ELEVATION_PIN_TIP_RADII,
  SECTION_ARROW_MM,
  SECTION_CUT_ARROW_MM,
  SECTION_CUT_SCALE,
  SECTION_CUT_TEXT_MM,
  SECTION_DASHED_MM,
  SECTION_DASH_DOT_MM,
  SECTION_LABEL_OFFSET_MM,
  SECTION_TEXT_MM,
  SECTION_VERTEX_TICK_MM,
  elevationPinShape,
  sectionMarkGeometry,
  sectionMarkLookOf,
  type ElevationPinShape,
  type SectionMarkBubble,
  type SectionMarkGeometry,
  type SectionMarkLabel,
  type SectionMarkLook,
} from './sectionMarkGeom.ts';
export {
  SECTION_MIN_LENGTH,
  SECTION_JOG_REMOVE,
  SECTION_MAX_VERTICES,
  insertSectionJog,
  insertSectionStep,
  insertSectionVertex,
  removeLastSectionJog,
  removeSectionVertex,
  setSectionSegmentLength,
  sectionJogsOf,
  sectionPathLength,
  sectionPathLengthPoints,
  sectionPathPoints,
  simplifySectionVertices,
  updateSectionJog,
  type SectionJogInfo,
  type SectionStepResult,
} from './sectionPath.ts';

const MAX_NAME = 80;
const MAX_TEXT = 120;

const finite = (v: Vec2): boolean => Number.isFinite(v.x) && Number.isFinite(v.y);
const clean = (text: string | undefined): string => text?.trim() ?? '';

/** Motivo de recusa de uma vista de corte/elevação, ou null. Não olha para o projeto: refs são validadas à parte. */
export function sectionViewIssue(v: SectionView): string | null {
  if (clean(v.name) === '') return 'O nome da vista não pode ser vazio.';
  if (v.name.length > MAX_NAME) return `O nome da vista deve ter até ${MAX_NAME} caracteres.`;
  if (v.kind !== 'section' && v.kind !== 'elevation' && v.kind !== 'columnSection') return 'O tipo da vista deve ser corte, elevação ou seção de pilar.';
  if (v.kind === 'columnSection') {
    if (typeof v.columnId !== 'string' || clean(v.columnId) === '') return 'A seção horizontal de pilar precisa do pilar associado.';
    if (v.cutOffsetM !== undefined && (!Number.isFinite(v.cutOffsetM) || v.cutOffsetM < 0 || v.cutOffsetM > 10000)) {
      return 'O deslocamento de corte da seção de pilar é inválido.';
    }
  } else {
    if (!finite(v.a) || !finite(v.b)) return 'As coordenadas da vista devem ser números finitos.';
    if (v.vertices !== undefined) {
      if (!Array.isArray(v.vertices)) return 'Os vértices da linha de corte são inválidos.';
      if (v.vertices.length > SECTION_MAX_VERTICES) return 'A linha de corte segmentada tem vértices demais.';
      for (const p of v.vertices) if (!p || !finite(p)) return 'As coordenadas da vista devem ser números finitos.';
    }
    const path = v.vertices && v.vertices.length > 0 ? sectionPathPoints(v.a, v.b, v.vertices) : [{ ...v.a }, { ...v.b }];
    if (path.some((p, i) => i > 0 && dist(path[i - 1]!, p) < SECTION_MIN_LENGTH)) return 'A linha de corte precisa de dois pontos distintos.';
    if (!(Number.isFinite(v.depth) && v.depth > 0)) return 'A profundidade da vista deve ser maior que zero.';
    if (v.depth > 10000) return 'A profundidade da vista é excessiva.';
  }
  if (v.number !== undefined && (typeof v.number !== 'string' || v.number.length > MAX_TEXT)) return 'A identificação da vista é inválida.';
  if (v.title !== undefined && (typeof v.title !== 'string' || v.title.length > MAX_TEXT)) return 'O título da vista é inválido.';
  if (v.label !== undefined && (typeof v.label !== 'string' || v.label.length > MAX_TEXT)) return 'O rótulo da vista é inválido.';
  if (v.discipline !== undefined && !isDisciplineId(v.discipline)) return 'A disciplina da vista é inválida.';
  if (v.dependentOf !== undefined && (typeof v.dependentOf !== 'string' || clean(v.dependentOf) === '')) return 'A vista de origem da dependente é inválida.';
  if (v.auto !== undefined && v.auto !== true) return 'A marca de elevação automática é inválida.';
  if (v.role !== undefined && !['north', 'south', 'east', 'west'].includes(v.role)) return 'O papel da elevação é inválido.';
  for (const ref of [v.refs?.a, v.refs?.b]) {
    if (!ref) continue;
    if (typeof ref.wallId !== 'string' || clean(ref.wallId) === '') return 'A referência da vista aponta para uma parede vazia.';
    if (ref.end !== 'a' && ref.end !== 'b') return 'A extremidade da referência da vista é inválida.';
  }
  if (v.levelExtents !== undefined) {
    if (!v.levelExtents || typeof v.levelExtents !== 'object') return 'As extensões das linhas de nível são inválidas.';
    for (const [levelId, extent] of Object.entries(v.levelExtents)) {
      if (clean(levelId) === '') return 'A extensão da linha de nível aponta para um nível vazio.';
      const issue = sectionLevelExtentIssue(extent);
      if (issue) return `Nível "${levelId}": ${issue}`;
    }
  }
  if (v.levelHeads !== undefined) {
    if (!v.levelHeads || typeof v.levelHeads !== 'object') return 'As cabeças das linhas de nível são inválidas.';
    for (const [levelId, head] of Object.entries(v.levelHeads)) {
      if (clean(levelId) === '') return 'A cabeça da linha de nível aponta para um nível vazio.';
      const issue = sectionLevelHeadIssue(head);
      if (issue) return `Nível "${levelId}": ${issue}`;
    }
  }
  const m = v.mark;
  if (!m) return null;
  if (m.visible !== undefined && typeof m.visible !== 'boolean') return 'A visibilidade da marca deve ser sim ou não.';
  if (m.showArrow !== undefined && typeof m.showArrow !== 'boolean') return 'A opção de setas da marca deve ser sim ou não.';
  if (m.showLabel !== undefined && typeof m.showLabel !== 'boolean') return 'A opção de rótulo da marca deve ser sim ou não.';
  if (m.placement !== undefined && !['both', 'start', 'end', 'middle'].includes(m.placement)) return 'A posição da marca é inválida.';
  if (m.lineStyle !== undefined && !['dash-dot', 'continuous', 'dashed'].includes(m.lineStyle)) return 'O traço da marca é inválido.';
  if (m.arrowMm !== undefined && !(Number.isFinite(m.arrowMm) && m.arrowMm >= 0.5 && m.arrowMm <= 20)) return 'O comprimento da seta deve ficar entre 0,5 e 20 mm.';
  if (m.textMm !== undefined && !(Number.isFinite(m.textMm) && m.textMm >= 1 && m.textMm <= 20)) return 'A altura do rótulo deve ficar entre 1 e 20 mm.';
  if (m.labelOffsetMm !== undefined && !finite(m.labelOffsetMm)) return 'O deslocamento do rótulo deve ser um ponto finito.';
  return null;
}

/** Nome já usado por outra vista (o próprio id fica de fora), ou null. */
export function viewNameIssue(views: SectionView[], name: string, exceptId?: Id): string | null {
  const cleanName = clean(name);
  if (cleanName === '') return 'O nome da vista não pode ser vazio.';
  return views.some((v) => v.id !== exceptId && v.name === cleanName) ? `Já existe uma vista chamada "${cleanName}".` : null;
}

type FonteDaDisciplinaDaVista = Pick<Project, 'views'> & Partial<Pick<Project, 'disciplines'>>;

/** A disciplina é embutida, declarada no projeto (gerenciador) ou ausente (predefinida)? */
function disciplinaConhecida(p: Partial<Pick<Project, 'disciplines'>>, d: unknown): boolean {
  if (d === undefined) return true;
  if (isBuiltinDiscipline(d)) return true;
  if (!isDisciplineId(d)) return false;
  return (p.disciplines ?? []).some((item) => item !== null && typeof item === 'object' && isDisciplineId(item.id) && item.id === d);
}

/**
 * Problemas da vista que dependem do projeto: disciplina inexistente e origem de dependente ausente, apontando para
 * si mesma ou que já é dependente (sem correntes). A geometria e o nome continuam em `sectionViewIssue`/`viewNameIssue`.
 * Nunca lança.
 */
export function sectionViewProjectIssues(p: FonteDaDisciplinaDaVista, v: SectionView): string[] {
  const out: string[] = [];
  if (!disciplinaConhecida(p, v.discipline)) out.push(`Disciplina inválida: "${String(v.discipline)}".`);
  if (v.dependentOf !== undefined) {
    const origem = p.views.find((x) => x.id === v.dependentOf);
    if (!origem) out.push(`A vista de origem "${v.dependentOf}" da dependente não existe.`);
    else if (origem.id === v.id) out.push('A vista não pode ser dependente de si mesma.');
    else if (origem.dependentOf !== undefined) out.push('A vista de origem já é uma dependente; não há dependentes em cadeia.');
    else if (origem.kind !== v.kind) out.push('A vista dependente tem de ser do mesmo tipo da origem.');
  }
  return out;
}

/** Referências de parede que não existem mais. A vista continua válida com os pontos guardados. */
export function sectionRefIssues(p: Pick<Project, 'elements'>, v: SectionView): string[] {
  const out: string[] = [];
  for (const [key, ref] of [['a', v.refs?.a], ['b', v.refs?.b]] as const) {
    if (!ref) continue;
    if (!isWall(p.elements[ref.wallId])) out.push(`A extremidade ${key.toUpperCase()} da vista "${v.name}" aponta para a parede "${ref.wallId}", que não existe.`);
  }
  return out;
}

/**
 * Pontos medidos da vista. Uma extremidade presa a uma parede existente segue a extremidade dela; sem a parede, vale o
 * ponto guardado. É o mesmo contrato de `dimensionPoints`, para a marca e o corte não divergirem.
 */
export function sectionPoints(p: Pick<Project, 'elements'>, v: SectionView): { a: Vec2; b: Vec2 } {
  const at = (ref: SectionRef | undefined, fallback: Vec2): Vec2 => {
    const w = ref ? p.elements[ref.wallId] : undefined;
    if (!ref || !isWall(w)) return fallback;
    return ref.end === 'a' ? { ...w.a } : { ...w.b };
  };
  return { a: at(v.refs?.a, v.a), b: at(v.refs?.b, v.b) };
}

/** Caminho medido da vista: pontas medidas (seguem paredes) e vértices intermediários do salto. */
export function sectionPath(p: Pick<Project, 'elements'>, v: SectionView): Vec2[] {
  const pts = sectionPoints(p, v);
  return sectionPathPoints(pts.a, pts.b, v.vertices);
}

/** Entrada do motor de corte para a vista: reta ou segmentada, com profundidade e pontas medidas. */
export function sectionLineOf(p: Pick<Project, 'elements'>, v: SectionView): { a: Vec2; b: Vec2; depth: number; vertices?: Vec2[] } {
  const pts = sectionPoints(p, v);
  const vertices = v.vertices && v.vertices.length > 0 ? v.vertices.map((q) => ({ ...q })) : undefined;
  return { a: pts.a, b: pts.b, depth: v.depth, ...(vertices ? { vertices } : {}) };
}

/** Texto da marca: rótulo próprio, senão número, senão nome. */
export const sectionLabelOf = (v: SectionView): string => clean(v.label) || clean(v.number) || v.name;

/** Título completo da vista na prancha: título próprio, senão nome. */
export const sectionTitleOf = (v: SectionView): string => clean(v.title) || v.name;

/**
 * Patch que inverte o sentido do corte (início↔fim). O observador passa para o outro lado da linha e as
 * referências às paredes trocam de extremidade junto, para a associação continuar a mesma.
 */
export function sectionInvertPatch(v: Pick<SectionView, 'a' | 'b' | 'refs' | 'vertices'>): Partial<Omit<SectionView, 'id'>> {
  const patch: Partial<Omit<SectionView, 'id'>> = { a: v.b, b: v.a, refs: v.refs ? { a: v.refs.b, b: v.refs.a } : undefined };
  if (v.vertices && v.vertices.length > 0) patch.vertices = [...v.vertices].reverse().map((p) => ({ ...p }));
  return patch;
}

/** Ids de vistas dentro da seleção. */
export function viewIdsIn(p: Pick<Project, 'views'>, ids: Id[]): Id[] {
  const want = new Set(ids);
  return p.views.filter((v) => want.has(v.id)).map((v) => v.id);
}

/** Comandos de exclusão das vistas cujos ids estão em `ids`. */
export function viewRemovals(p: Pick<Project, 'views'>, ids: Id[]): Array<Extract<Command, { type: 'deleteView' }>> {
  const want = new Set(ids);
  return p.views.filter((v) => want.has(v.id)).map((v) => ({ type: 'deleteView', id: v.id }));
}

/** Nome livre para uma cópia ("Corte A cópia", "Corte A cópia 2"...). */
export function copyViewName(views: SectionView[], base: string, lang: Lang = 'pt'): string {
  const used = new Set(views.map((v) => v.name));
  const root = base.slice(0, 70);
  const first = t(lang, 'md_doc_view_copy', { base: root });
  if (!used.has(first)) return first;
  for (let i = 2; ; i++) {
    const name = t(lang, 'md_doc_view_copy_n', { base: root, n: i });
    if (!used.has(name)) return name;
  }
}

/** Nome livre para uma dependente ("Corte A - Dependente", "Corte A - Dependente 2"...). */
export function dependentViewName(views: SectionView[], base: string, lang: Lang = 'pt'): string {
  const used = new Set(views.map((v) => v.name));
  const root = base.slice(0, 70);
  const first = t(lang, 'md_doc_view_dependent', { base: root });
  if (!used.has(first)) return first;
  for (let i = 2; ; i++) {
    const name = t(lang, 'md_doc_view_dependent_n', { base: root, n: i });
    if (!used.has(name)) return name;
  }
}

/** Cópia profunda das anotações da vista com ids novos (a cópia nunca compartilha id com a origem). */
export function copySectionAnnotationsWithNewIds(a: SectionAnnotations | undefined): SectionAnnotations | undefined {
  if (!a) return undefined;
  const c = structuredClone(a);
  const novo = <T extends { id: Id }>(list: T[] | undefined, prefix: string): T[] => (list ?? []).map((x) => ({ ...x, id: newId(prefix) }));
  const out: SectionAnnotations = {
    dimensions: novo(c.dimensions, 'dim'),
    texts: novo(c.texts, 'txt'),
    detailLines: novo(c.detailLines, 'dl'),
    detailRegions: novo(c.detailRegions, 'dr'),
    tags: novo(c.tags, 'tag'),
    ...(c.spots ? { spots: novo(c.spots, 'spot') } : {}),
    ...(c.revisionClouds ? { revisionClouds: novo(c.revisionClouds, 'rc') } : {}),
    ...(c.symbols ? { symbols: novo(c.symbols, 'sym') } : {}),
  };
  return out;
}

/** Campos geométricos que uma dependente copia da origem (a dependente não edita geometria nem vira elevação automática). */
export type SectionDependentGeometry = Pick<SectionView, 'kind' | 'a' | 'b' | 'depth' | 'refs' | 'levelExtents' | 'levelHeads' | 'vertices' | 'columnId' | 'cutOffsetM'>;

/** Geometria efetiva da origem, já copiada, para gravar na dependente. */
export function dependentGeometryOf(source: SectionView): SectionDependentGeometry {
  const pontos = source.levelExtents
    ? Object.fromEntries(Object.entries(source.levelExtents).map(([nivel, e]) => [nivel, { a: e.a, b: e.b }]))
    : undefined;
  const cabecas = source.levelHeads
    ? Object.fromEntries(Object.entries(source.levelHeads).map(([nivel, h]) => [nivel, { dx: h.dx, dy: h.dy }]))
    : undefined;
  const ref = (r: SectionRef | undefined): SectionRef | undefined => (r ? { wallId: r.wallId, end: r.end } : undefined);
  return {
    kind: source.kind,
    a: { x: source.a.x, y: source.a.y },
    b: { x: source.b.x, y: source.b.y },
    depth: source.depth,
    refs: source.refs ? { ...(ref(source.refs.a) ? { a: ref(source.refs.a) } : {}), ...(ref(source.refs.b) ? { b: ref(source.refs.b) } : {}) } : undefined,
    levelExtents: pontos,
    levelHeads: cabecas,
    ...(source.vertices && source.vertices.length > 0 ? { vertices: source.vertices.map((p) => ({ ...p })) } : {}),
    ...(source.columnId !== undefined ? { columnId: source.columnId } : {}),
    ...(source.cutOffsetM !== undefined ? { cutOffsetM: source.cutOffsetM } : {}),
  };
}

/**
 * Cria uma vista opcional de seção horizontal de pilar (detalhe em 1:20 com cotas de cobrimento). A linha `a/b` fica
 * sobre o centro do pilar para compatibilidade com o modelo de vistas; o desenho real usa `columnId` e `cutOffsetM`.
 * Devolve `null` se o pilar não existir. Nome padrão editável pelo usuário.
 */
export function makeColumnSectionView(
  p: Pick<Project, 'elements' | 'views'>,
  columnId: Id,
  opts: { id?: Id; name?: string; cutOffsetM?: number; lang?: Lang } = {},
): SectionView | null {
  const col = p.elements[columnId];
  if (!isColumn(col)) return null;
  const nome = (opts.name ?? '').trim() || clean(t(opts.lang ?? 'pt', 'md_doc_column_section_default', { name: col.mark || columnId }));
  const used = new Set(p.views.map((v) => v.name));
  let nomeFinal = nome;
  for (let i = 2; used.has(nomeFinal); i++) nomeFinal = `${nome} ${i}`;
  return {
    id: opts.id ?? newId('v'),
    name: nomeFinal,
    kind: 'columnSection',
    columnId,
    ...(opts.cutOffsetM !== undefined ? { cutOffsetM: opts.cutOffsetM } : {}),
    a: { x: col.at.x - 0.5, y: col.at.y },
    b: { x: col.at.x + 0.5, y: col.at.y },
    depth: 1,
  };
}

/** Opções de duplicação de uma vista de corte/elevação. */
export interface DuplicateSectionViewOptions {
  /** Cria uma dependente que segue a geometria da origem em vez de uma cópia independente. */
  dependent?: boolean;
  /** Disciplina da cópia; ausente = a da vista de origem. */
  discipline?: Discipline;
  /** Nome pedido; ausente = "<origem> cópia" ou "<origem> - Dependente", já único. */
  name?: string;
  id?: Id;
  lang?: Lang;
}

/**
 * Comando que cria uma cópia da vista de corte/elevação. A cópia independente leva as anotações com ids novos (é outra
 * vista, nada é compartilhado). A dependente aponta para a origem (`dependentOf`) e recebe a geometria dela; a partir
 * daí, alterar a origem atualiza as dependentes no mesmo passo, e só disciplina/visibilidade são próprias.
 */
export function duplicateViewCommand(p: Pick<Project, 'views'> & Partial<Pick<Project, 'disciplines'>>, id: Id, opts: DuplicateSectionViewOptions = {}): Extract<Command, { type: 'addView' }> {
  const lang = opts.lang ?? 'pt';
  const src = p.views.find((v) => v.id === id);
  if (!src) throw new Error(t(lang, 'md_view_missing'));
  const dependent = opts.dependent === true;
  const parentId = dependent ? (src.dependentOf ?? src.id) : undefined;
  const parent = parentId === undefined ? undefined : p.views.find((v) => v.id === parentId);
  if (dependent && !parent) throw new Error(t(lang, 'md_view_missing'));
  const base = structuredClone(src);
  delete base.annotations;
  delete base.dependentOf;
  const copy: SectionView = {
    ...base,
    id: opts.id ?? newId('v'),
    name: opts.name?.trim() || (dependent ? dependentViewName(p.views, parent!.name, lang) : copyViewName(p.views, src.name, lang)),
    ...(opts.discipline !== undefined ? { discipline: opts.discipline } : {}),
  };
  if (dependent) {
    Object.assign(copy, dependentGeometryOf(parent!), { dependentOf: parent!.id });
    delete copy.role;
    delete copy.auto;
  } else if (src.annotations) {
    copy.annotations = copySectionAnnotationsWithNewIds(src.annotations);
  }
  return { type: 'addView', view: copy };
}

/**
 * Comandos que movem/gira/espelham as vistas de `ids`. Com `copy`, cria cópias com ids e nomes novos e sem papel de
 * elevação (duas elevações não podem disputar a mesma direção). Como nas cotas, a vista transformada perde as
 * referências às paredes: a posição passa a ser livre.
 */
export function viewTransformCommands(p: Pick<Project, 'views' | 'elements'>, ids: Id[], t: Transform, copy: boolean): Command[] {
  const want = new Set(ids);
  const out: Command[] = [];
  for (const v of p.views) {
    if (!want.has(v.id)) continue;
    const pts = sectionPoints(p, v);
    const a = applyTransform(t, pts.a);
    const b = applyTransform(t, pts.b);
    const vertices = v.vertices && v.vertices.length > 0 ? v.vertices.map((q) => applyTransform(t, q)) : undefined;
    if (copy) {
      const known = [...p.views, ...out.flatMap((c) => (c.type === 'addView' ? [c.view] : []))];
      out.push({ type: 'addView', view: { ...v, id: newId('v'), name: copyViewName(known, v.name), a, b, ...(vertices ? { vertices } : {}), refs: undefined, role: undefined, auto: undefined, dependentOf: undefined } });
    } else {
      out.push({ type: 'updateView', id: v.id, patch: { a, b, ...(vertices ? { vertices } : {}), refs: undefined } });
    }
  }
  return out;
}

/** Papel de cada direção de elevação, para nomes e mensagens, no idioma pedido. */
export function sectionRoleLabels(lang: Lang = 'pt'): Record<SectionRole, string> {
  return {
    north: t(lang, 'md_role_north'),
    south: t(lang, 'md_role_south'),
    east: t(lang, 'md_role_east'),
    west: t(lang, 'md_role_west'),
  };
}

/** Papel de cada direção em PT (compatibilidade). */
export const SECTION_ROLE_LABEL: Record<SectionRole, string> = sectionRoleLabels('pt');
