import { membrosDoSistema } from '@hestia/engine';
import { isComponent, type Id } from '@hestia/model';
import { editor } from './controller.ts';
import { alternarAdicionando, concluirEdicaoSistema, entrarEdicaoSistema } from './edicaoSistema.ts';
import { useUi } from './state.ts';

/*
 * Ações do modo de edição do sistema. Cada gesto é UMA transação (um Ctrl+Z desfaz só ele): acrescentar ou tirar as peças
 * escolhidas das conexões do sistema. Mover a origem e as pontas usa o arraste de componentes, que já leva a rede junto.
 */

/** Peças selecionadas que podem entrar no sistema: componentes conectados e que ainda não estão nele. */
function selecionadasParaAcrescentar(sistemaId: Id): Id[] {
  const p = editor.project;
  const membros = membrosDoSistema(p, sistemaId);
  return useUi.getState().selection.filter((id) => {
    const e = p.elements[id];
    return isComponent(e) && !membros.has(id) && Object.keys(e.ligacoes ?? {}).length > 0;
  });
}

/** Peças selecionadas que já estão no sistema. */
function selecionadasParaRemover(sistemaId: Id): Id[] {
  const membros = membrosDoSistema(editor.project, sistemaId);
  return useUi.getState().selection.filter((id) => membros.has(id));
}

/** Acrescenta a seleção ao sistema em edição (uma transação). */
export function acrescentarSelecionadasAoSistema(): void {
  const sessao = useUi.getState().edicaoSistema;
  if (!sessao) return;
  const ids = selecionadasParaAcrescentar(sessao.sistemaId);
  if (ids.length === 0) {
    useUi.setState({ status: { key: 'sis_modo_nada_adicionar' } });
    return;
  }
  try {
    editor.store.transaction('sis_undo_acrescentar', () => {
      editor.store.exec({ type: 'setSistemaDasConexoes', sistemaId: sessao.sistemaId, ids, incluir: true });
    });
  } catch {
    // O comando recusa portas de outro domínio (e sistema inexistente); o projeto fica como estava.
    useUi.setState({ status: { key: 'sis_modo_dominio' } });
    return;
  }
  useUi.setState((s) => ({
    edicaoSistema: s.edicaoSistema ? { ...s.edicaoSistema, adicionando: false } : null,
    status: { key: 'sis_modo_adicionado', args: { n: ids.length } },
    previewTick: s.previewTick + 1,
  }));
}

/** Tira a seleção do sistema em edição (uma transação); a geometria das ligações não muda. */
export function removerSelecionadasDoSistema(): void {
  const sessao = useUi.getState().edicaoSistema;
  if (!sessao) return;
  const ids = selecionadasParaRemover(sessao.sistemaId);
  if (ids.length === 0) {
    useUi.setState({ status: { key: 'sis_modo_nada_remover' } });
    return;
  }
  editor.store.transaction('sis_undo_remover', () => {
    editor.store.exec({ type: 'setSistemaDasConexoes', sistemaId: sessao.sistemaId, ids, incluir: false });
  });
  useUi.setState((s) => ({
    selection: s.selection.filter((id) => !ids.includes(id)),
    status: { key: 'sis_modo_removido', args: { n: ids.length } },
    previewTick: s.previewTick + 1,
  }));
}

/** Entra no modo de edição do sistema `sistemaId` (usado pelo navegador de sistemas). */
export function entrarNoSistema(sistemaId: Id): boolean {
  return entrarEdicaoSistema(editor.project, sistemaId);
}

/** Liga/desliga o submodo de escolher peças fora do sistema. */
export function alternarEscolhaDePecas(): void {
  alternarAdicionando(editor.project);
}

/** "Concluir": sai do modo e guarda o resumo. */
export function concluirModoDoSistema(): void {
  concluirEdicaoSistema(editor.project);
}
