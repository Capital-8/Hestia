import { annotationRemovals, areaPlanOf, isColumn, isFooting, isRoom, levelRoomSeparators, pecasSoltasNaExclusao, projectGrids, viewRemovals, type Command, type Id, type ProjectStore } from '@hestia/model';
import { excluirElementosComEmenda, removerItensDeTerreno, itemDeTerrenoDoId, type ResultadoExclusaoEmLinha } from '@hestia/tools';
import { areaMergePreview, removesCircuit, roomsToRemove } from './areaMerge.ts';
import { pedirConfirmacaoAreaMerge } from './areaMergePrompt.ts';
import { useUi } from './state.ts';
import { normalizaPlanViewId, planViewIdDe } from './viewIdentity.ts';

/**
 * Executa as remoções num passo de desfazer. Os elementos de `elems` saem pelo caminho geral de exclusão, que emenda
 * os tubos de uma peça em linha alinhada na MESMA transação; os demais comandos (anotações, vistas, grades, ambientes
 * da fusão de áreas) entram no mesmo passo. A regra de áreas só entra quando `areaMergePreview` encontra uma fusão;
 * sem fusão, a exclusão continua síncrona (o Delete responde na hora, como nas demais vistas).
 */
function executar(store: ProjectStore, commands: readonly Command[], elems: readonly Id[] = []): ResultadoExclusaoEmLinha {
  let resultado: ResultadoExclusaoEmLinha = { removidos: [], emendados: [], separadas: [] };
  store.transaction('eds_undo_delete', () => {
    if (elems.length > 0) resultado = excluirElementosComEmenda(store, elems);
    for (const c of commands) store.exec(c);
  });
  useUi.setState({ selection: [] });
  return resultado;
}

/**
 * Na planta de área, a exclusão alcança as anotações da vista (cotas, textos, detalhes e etiquetas), os ambientes
 * (áreas) e as linhas de separação de ambiente/área. Paredes, portas, pisos e demais elementos de modelo continuam
 * bloqueados nela.
 */
function deletePlanSelectionIn(store: ProjectStore, planId: Id, ids: Id[]): void | Promise<void> {
  const plan = areaPlanOf(store.project, planId);
  if (!plan) return;
  // Todas as anotações da planta de área (cotas, textos, detalhes, etiquetas, cotas de ponto, nuvens e símbolos) saem pelos
  // comandos por item, com `planId`: o mesmo caminho da planta de piso e do corte, um passo de desfazer.
  const want = new Set(ids);
  const removedNotes = annotationRemovals(store.project, plan.levelId, ids, planId).filter((c) => 'planId' in c && c.planId === planId);
  const removedAnnotations = removedNotes.length;
  // Etiquetas de ambiente (RoomTag) são da vista e ficam em `plan.tags`, fora de `annotations`.
  const tags = plan.tags.filter((t) => want.has(t.id)).map((t) => t.id);
  const rooms = ids.filter((id) => isRoom(store.project.elements[id]));
  const separators = levelRoomSeparators(store.project, plan.levelId).filter((r) => want.has(r.id)).map((r) => r.id);
  if (removedAnnotations === 0 && tags.length === 0 && rooms.length === 0 && separators.length === 0) {
    useUi.setState({ status: { key: 'eds_msg_area_delete_blocked' } });
    return;
  }
  const commands: Command[] = [];
  commands.push(...removedNotes);
  for (const id of tags) commands.push({ type: 'removeRoomTag', planId, id });
  if (rooms.length > 0) commands.push({ type: 'deleteElements', ids: rooms });
  for (const id of separators) commands.push({ type: 'removeRoomSeparator', levelId: plan.levelId, id });
  const preview = areaMergePreview(store.project, plan.levelId, commands, removesCircuit(store.project, plan.levelId, ids));
  if (!preview) {
    executar(store, commands);
    useUi.setState({
      status: rooms.length > 0
        ? { key: 'eds_msg_area_deleted_room' }
        : separators.length > 0
          ? { key: 'eds_msg_area_deleted_separator' }
          : tags.length > 0
            ? { key: 'eds_msg_area_deleted_tag' }
            : { key: 'eds_msg_area_deleted_annotations' },
    });
    return;
  }
  return (async () => {
    if (!(await pedirConfirmacaoAreaMerge(preview))) return;
    const extras = roomsToRemove(preview);
    const allRooms = [...new Set([...rooms, ...extras])];
    const finalCommands = commands.filter((c) => c.type !== 'deleteElements') as Command[];
    if (allRooms.length > 0) finalCommands.push({ type: 'deleteElements', ids: allRooms });
    executar(store, finalCommands);
    useUi.setState({ status: { key: 'eds_msg_area_merged_deleted' } });
  })();
}

/**
 * Exclui a seleção: elementos por `deleteElements`; cotas e textos de anotação (decisão 0019) e linhas de separação de
 * ambiente (guardados no nível, fora de project.elements) pelos próprios comandos. Tudo num único passo de desfazer.
 */
export function deleteSelectionIn(store: ProjectStore): void | Promise<void> {
  const st = useUi.getState();
  const { selection: ids, levelId, view, planKind, areaPlanId } = st;
  if (!ids.length) return;
  if (view === 'plan' && planKind === 'area' && areaPlanId) return deletePlanSelectionIn(store, areaPlanId, ids);
  // Planta de disciplina: as anotações a excluir são as da própria planta (dona), nunca as do nível (0060 §5).
  const notes = annotationRemovals(store.project, levelId, ids, normalizaPlanViewId(store.project, levelId, planKind, planViewIdDe(st)) ?? undefined);
  const views = viewRemovals(store.project, ids);
  const separators = levelRoomSeparators(store.project, levelId).filter((r) => ids.includes(r.id)).map((r) => r.id);
  // Grades pertencem ao projeto (fora de project.elements e dos níveis): removeGrid.
  const grids = projectGrids(store.project).filter((g) => ids.includes(g.id)).map((g) => g.id);
  const gridIds = new Set(grids);
  const noteIds = new Set(notes.map((c) => c.id));
  const viewIds = new Set(views.map((c) => c.id));
  const sepIds = new Set(separators);
  // Cotas de ponto e linhas de rótulo do terreno (itens sem id próprio, `<terreno>#cotado:<i>`): editTerrainFontes.
  const terrainItems = removerItensDeTerreno(store.project, ids);
  const elems = ids.filter((id) => !noteIds.has(id) && !viewIds.has(id) && !sepIds.has(id) && !gridIds.has(id) && !itemDeTerrenoDoId(id));
  const deletedColIds = new Set(elems.filter((id) => isColumn(store.project.elements[id])));
  const unlinkedFootings = deletedColIds.size > 0
    ? Object.values(store.project.elements)
        .filter((e) => isFooting(e) && e.columnId && deletedColIds.has(e.columnId))
        .map((e) => e.id)
    : [];
  const commands: Command[] = [
    ...notes,
    ...terrainItems,
    ...(elems.length ? [{ type: 'deleteElements' as const, ids: elems }] : []),
    ...(unlinkedFootings.length ? [{ type: 'updateElements' as const, ids: unlinkedFootings, patch: { columnId: null } }] : []),
    ...views,
    ...separators.map((id): Command => ({ type: 'removeRoomSeparator', levelId, id })),
    ...grids.map((id): Command => ({ type: 'removeGrid', id })),
  ];
  const preview = areaMergePreview(store.project, levelId, commands, removesCircuit(store.project, levelId, ids));
  if (!preview) {
    const soltas = pecasSoltasNaExclusao(store.project, elems);
    const resultado = executar(store, commands, elems);
    if (soltas.length > 0) useUi.setState({ status: { key: 's_hosped_status_soltas', args: { n: soltas.length } } });
    else if (resultado.separadas.length > 0) useUi.setState({ status: { key: 'eds_msg_selection_deleted_tubos_separados' } });
    else if (resultado.emendados.length > 0) useUi.setState({ status: { key: 'eds_msg_selection_deleted_tubos_emendados' } });
    else useUi.setState({ status: { key: 'eds_msg_selection_deleted' } });
    return;
  }
  return (async () => {
    if (!(await pedirConfirmacaoAreaMerge(preview))) return;
    const extras = roomsToRemove(preview);
    const allElems = [...new Set([...elems, ...extras])];
    const finalCommands = commands.filter((c) => c.type !== 'deleteElements') as Command[];
    if (allElems.length > 0) finalCommands.push({ type: 'deleteElements', ids: allElems });
    const soltas = pecasSoltasNaExclusao(store.project, allElems);
    const resultado = executar(store, finalCommands, allElems);
    if (soltas.length > 0) useUi.setState({ status: { key: 's_hosped_status_soltas', args: { n: soltas.length } } });
    else if (resultado.separadas.length > 0) useUi.setState({ status: { key: 'eds_msg_selection_deleted_tubos_separados' } });
    else if (resultado.emendados.length > 0) useUi.setState({ status: { key: 'eds_msg_selection_deleted_tubos_emendados' } });
    else useUi.setState({ status: { key: 'eds_msg_selection_deleted_merged' } });
  })();
}
