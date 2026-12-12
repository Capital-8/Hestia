import { membrosDoSistema, resumoDoSistema, type ResumoSistema } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { useUi } from './state.ts';

/*
 * MODO DE EDIÇÃO DO SISTEMA: estado de sessão (não vai para o projeto). Entrar isola a rede no desenho e abre o navegador de
 * sistemas (onde ficam os botões e o resumo); "Concluir" ou Esc saem e guardam o resumo de `resumoDoSistema`. As edições em si
 * (acrescentar/remover peças e mover com a rede acompanhando) são comandos e arrastes já existentes, cada um numa transação.
 */

/** Entra no modo de edição do sistema `sistemaId`. Falso, sem mudar nada, se o sistema não existe. */
export function entrarEdicaoSistema(p: Project, sistemaId: Id): boolean {
  const sistema = p.sistemasMep?.[sistemaId];
  if (!sistema) return false;
  const membros = membrosDoSistema(p, sistemaId);
  // Só a rede em edição continua selecionada; peças de fora saem da seleção.
  const selecao = useUi.getState().selection.filter((id) => membros.has(id));
  useUi.setState({
    edicaoSistema: { sistemaId, adicionando: false },
    resumoSistema: null,
    selection: selecao,
    selectedLevel: null,
    dialog: 'sistemas',
    status: { key: 'sis_modo_status', args: { nome: sistema.nome } },
  });
  return true;
}

/**
 * Sai do modo pelo "Concluir" (ou Esc): guarda o resumo do sistema no estado para o navegador mostrar e limpa a seleção. Sem
 * modo ativo não faz nada e devolve `null`.
 */
export function concluirEdicaoSistema(p: Project): ResumoSistema | null {
  const atual = useUi.getState().edicaoSistema;
  if (!atual) return null;
  const resumo = resumoDoSistema(p, atual.sistemaId);
  useUi.setState({ edicaoSistema: null, resumoSistema: resumo, selection: [], selectedLevel: null, status: '' });
  return resumo;
}

/** Fecha o resumo do último "Concluir" (o modo já está desligado). */
export function fecharResumoSistema(): void {
  if (useUi.getState().resumoSistema) useUi.setState({ resumoSistema: null });
}

/** Liga/desliga a escolha de peças fora do sistema: ligada, o resto do desenho volta a ser selecionável (continua em meio-tom). */
export function alternarAdicionando(p: Project): void {
  const atual = useUi.getState().edicaoSistema;
  if (!atual) return;
  const adicionando = !atual.adicionando;
  if (adicionando) {
    useUi.setState({ edicaoSistema: { ...atual, adicionando } });
    return;
  }
  // Ao sair da escolha, o que foi selecionado fora do sistema deixa de ser selecionável e sai da seleção.
  const membros = membrosDoSistema(p, atual.sistemaId);
  const selection = useUi.getState().selection.filter((id) => membros.has(id));
  useUi.setState({ edicaoSistema: { ...atual, adicionando }, selection });
}
