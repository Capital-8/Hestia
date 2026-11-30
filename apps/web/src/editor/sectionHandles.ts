import { dot, len, sub, type Vec2 } from '@hestia/geom';
import {
  DIM_MIN_LENGTH,
  type Command,
  type Dimension,
  type Id,
  type Project,
  type ProjectStore,
  isOpening,
  isWall,
  openingHeight,
  openingSill,
  openingType,
  sectionAnnotationsOf,
  wallBaseElevation,
} from '@hestia/model';
import type { SectionResult } from '@hestia/engine';
import { dimLeaderPath, distToSegment, textAtAcompanhando } from '@hestia/tools';
import { pickSectionDimensionGrip, pickSectionHandle, sectionDimensionPoints, type SectionDimensionGrip, type SectionHandle } from '@hestia/render';
import { useUi } from './state.ts';

/** Alça de abertura sob o ponto, restrita à seleção quando ela existe. */
export function sectionHandleAt(result: SectionResult, point: { x: number; y: number }, tolerance: number, selected: readonly Id[]): SectionHandle | null {
  const selectedOpening = selected.find((id) => result.openings.some((o) => o.openingId === id));
  if (!selectedOpening) return null;
  const handle = pickSectionHandle(result, point, tolerance, selectedOpening);
  // As alças laterais ficam para o movimento horizontal (SectionMoveTool); o arraste direto aqui é vertical.
  return handle && (handle.kind === 'sill' || handle.kind === 'head') ? handle : null;
}

/**
 * Converte a posição vertical (z absoluto) da alça em um patch de abertura. Só peitoril/topo; as laterais ficam para o
 * movimento horizontal, que precisa da direção da parede. Devolve null quando a alça não altera o modelo.
 */
export function sectionHandleCommand(p: Project, handle: SectionHandle, z: number): Command | null {
  const opening = p.elements[handle.openingId];
  if (!isOpening(opening)) return null;
  const wall = p.elements[opening.hostId];
  if (!isWall(wall)) return null;
  const type = openingType(p, opening);
  const base = wallBaseElevation(p, wall);
  if (handle.kind === 'sill') {
    if (opening.kind !== 'window') return null;
    const sill = Math.max(0, Math.round((z - base) * 1000) / 1000);
    const novo = valorDoOverride(sill, openingSill(type, opening), type.sill);
    return novo === undefined ? null : { type: 'updateElements', ids: [opening.id], patch: { sillOverride: novo } };
  }
  if (handle.kind === 'head') {
    const sill = openingSill(type, opening);
    const height = Math.max(0.1, Math.round((z - base - sill) * 1000) / 1000);
    const novo = valorDoOverride(height, openingHeight(type, opening), type.height);
    return novo === undefined ? null : { type: 'updateElements', ids: [opening.id], patch: { heightOverride: novo } };
  }
  return null;
}

/**
 * Valor do override a gravar a partir do valor arrastado: `undefined` quando nada muda (o override não é gravado, nada entra
 * no desfazer); `null` quando o valor é igual ao do tipo (tira o override que houver, a instância volta a seguir o tipo);
 * o próprio número quando difere do tipo.
 */
function valorDoOverride(valor: number, atual: number, doTipo: number): number | null | undefined {
  if (Math.abs(valor - atual) < 1e-9) return undefined;
  return Math.abs(valor - doTipo) < 1e-6 ? null : valor;
}

/** Altura efetiva e peitoril atuais, para a barra de status/prévia. */
export function sectionOpeningValues(p: Project, openingId: Id): { sill: number; height: number } | null {
  const opening = p.elements[openingId];
  if (!isOpening(opening)) return null;
  const type = openingType(p, opening);
  return { sill: openingSill(type, opening), height: openingHeight(type, opening) };
}

/** Ids de todas as anotações de todas as vistas de corte/elevação (cotas, textos, detalhes e etiquetas). */
export function sectionAnnotationIdsIn(p: Project): Set<Id> {
  const ids = new Set<Id>();
  for (const v of p.views) {
    const a = sectionAnnotationsOf(v);
    for (const list of [a.dimensions, a.texts, a.detailLines, a.detailRegions, a.tags, a.spots ?? [], a.revisionClouds ?? [], a.symbols ?? []]) for (const x of list) ids.add(x.id);
  }
  return ids;
}

/** Cotovelo da linha de chamada da cota do corte (sem `refs`, que a seção não resolve) para a escala da vista. */
function caminhoDaChamadaNoCorte(p: Project, d: Dimension, scale: number): Vec2[] | null {
  if (d.angular) return null;
  const sd = { ...d, refs: undefined };
  const { a, b } = sectionDimensionPoints(sd);
  return dimLeaderPath(p, sd, a, b, scale);
}

/** Alça de anotação (cota ou texto) no corte sob o ponto (só com uma anotação selecionada), na escala da vista. */
export function sectionDimensionGripAt(p: Project, sectionId: Id | null, selected: readonly Id[], point: Vec2, tolerance: number, textTolerance: number, viewScale = 100): SectionDimensionGrip | null {
  const view = p.views.find((v) => v.id === sectionId);
  const annotations = sectionAnnotationsOf(view);
  // Cotovelo da chamada: tem prioridade sobre o texto e o meio da linha (fica entre os dois).
  const dim = selected.length === 1 ? annotations.dimensions.find((x) => x.id === selected[0]) : undefined;
  const cotovelo = dim && !dim.locked ? caminhoDaChamadaNoCorte(p, dim, viewScale)?.[1] : undefined;
  if (dim && cotovelo && Math.hypot(point.x - cotovelo.x, point.y - cotovelo.y) <= textTolerance) return { id: dim.id, kind: 'elbow', at: cotovelo };
  return pickSectionDimensionGrip(annotations, selected, point, tolerance, textTolerance, viewScale);
}

/**
 * Comando que grava a alça arrastada até `point` (em `(t,z)`): o meio da linha muda o `offset` (distância com sinal da
 * linha de cota ao ponto, no lado do cursor), o texto do valor muda o `textAt` e a alça do TextNote muda o `at`. Usa o
 * MESMO comando por item da planta, com `sectionId` — validação e rótulo de desfazer iguais aos da planta. Null quando o
 * arrasto não altera nada (cota degenerada ou offset nulo).
 */
export function sectionDimensionGripCommand(p: Project, sectionId: Id, grip: SectionDimensionGrip, point: Vec2, viewScale = 100): Command | null {
  const view = p.views.find((v) => v.id === sectionId);
  if (!view) return null;
  const annotations = sectionAnnotationsOf(view);
  const levelId = useUi.getState().levelId;
  if (grip.kind === 'noteText') {
    const t = annotations.texts.find((x) => x.id === grip.id);
    if (!t) return null;
    return { type: 'updateText', levelId, sectionId, id: t.id, patch: { at: { ...point } } };
  }
  const d = annotations.dimensions.find((x) => x.id === grip.id);
  if (!d) return null;
  if (grip.kind === 'elbow') {
    // Solto sobre a chamada reta (a menos de 2 mm de papel), o cotovelo some; senão, vira o cotovelo da chamada.
    const reta = caminhoDaChamadaNoCorte(p, { ...d, leaderElbow: undefined }, viewScale);
    const sobreReta = reta ? distToSegment(point, reta[0]!, reta[1]!) <= (2 * viewScale) / 1000 : false;
    return { type: 'updateDimension', levelId, sectionId, id: d.id, patch: { leaderElbow: sobreReta ? undefined : { x: point.x, y: point.y } } };
  }
  if (grip.kind === 'text') return { type: 'updateDimension', levelId, sectionId, id: d.id, patch: { textAt: { x: point.x, y: point.y } } };
  if (d.angular) return null;
  const { a, b } = sectionDimensionPoints(d);
  const dir = sub(b, a);
  const l = len(dir);
  if (l < DIM_MIN_LENGTH) return null;
  const n: Vec2 = { x: -dir.y / l, y: dir.x / l };
  const offset = dot(sub(point, a), n);
  if (Math.abs(offset) < DIM_MIN_LENGTH) return null;
  // O texto puxado (`textAt`) acompanha o afastamento no mesmo comando (um só desfazer), como na planta.
  const ta = textAtAcompanhando(a, b, d.offset, offset, d.textAt);
  const cot = textAtAcompanhando(a, b, d.offset, offset, d.leaderElbow);
  return { type: 'updateDimension', levelId, sectionId, id: d.id, patch: { offset, ...(ta ? { textAt: ta } : {}), ...(cot ? { leaderElbow: cot } : {}) } };
}

/**
 * Exclui da vista de corte as anotações da seleção (cotas, textos, detalhes e etiquetas) com os comandos por item da
 * planta, num único passo de desfazer. Devolve quantos ids da seleção sobram (os de elementos, que o chamador exclui
 * pelo caminho comum). Fora do corte, ou sem anotação na seleção, não mexe em nada e devolve o tamanho da seleção.
 */
export function deleteSectionAnnotationsIn(store: ProjectStore): number {
  const st = useUi.getState();
  const sel = st.selection;
  if (st.view !== 'section' || !st.sectionId || sel.length === 0) return sel.length;
  const sectionId = st.sectionId;
  const levelId = st.levelId;
  const view = store.project.views.find((v) => v.id === sectionId);
  const a = sectionAnnotationsOf(view);
  const want = new Set(sel);
  const commands: Command[] = [];
  for (const x of a.dimensions) if (want.has(x.id)) commands.push({ type: 'removeDimension', levelId, sectionId, id: x.id });
  for (const x of a.texts) if (want.has(x.id)) commands.push({ type: 'removeText', levelId, sectionId, id: x.id });
  for (const x of a.detailLines) if (want.has(x.id)) commands.push({ type: 'removeDetailLine', levelId, sectionId, id: x.id });
  for (const x of a.detailRegions) if (want.has(x.id)) commands.push({ type: 'removeDetailRegion', levelId, sectionId, id: x.id });
  for (const x of a.tags) if (want.has(x.id)) commands.push({ type: 'removeTag', levelId, sectionId, id: x.id });
  for (const x of a.spots ?? []) if (want.has(x.id)) commands.push({ type: 'removeSpot', levelId, sectionId, id: x.id });
  for (const x of a.revisionClouds ?? []) if (want.has(x.id)) commands.push({ type: 'removeRevisionCloud', levelId, sectionId, id: x.id });
  for (const x of a.symbols ?? []) if (want.has(x.id)) commands.push({ type: 'removeSymbol', levelId, sectionId, id: x.id });
  if (commands.length === 0) return sel.length;
  store.transaction('edc_undo_delete_section_annotations', () => { for (const c of commands) store.exec(c); });
  const removed = new Set(commands.map((c) => ('id' in c ? c.id : '')));
  const rest = sel.filter((id) => !removed.has(id));
  useUi.setState({ selection: rest, status: { key: 'edc_section_annotations_deleted' } });
  return rest.length;
}
