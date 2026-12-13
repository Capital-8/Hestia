import { sistemasDoComponente, tipoDaFamiliaDeTubo } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent } from '@hestia/model';
import { aplicarBitolasHidraulicas, aplicarPlanoPecaEmLinha, planejarPecaEmLinha, type AmbienteTroca } from '@hestia/tools';
import { editor } from '../../../editor/controller.ts';
import { entrarEdicaoSistema } from '../../../editor/edicaoSistema.ts';
import { useUi } from '../../../editor/state.ts';
import { envDeStore, reaplicarTipoPeloPainel } from '../../componentPropPeca.ts';
import { FAMILIA_CAIXA_PASSAGEM } from '../../componenteMenu.ts';
import { t } from '../model.ts';
import type { ActionDef } from './ctx.ts';

/*
 * Ações da faixa de Sistemas por disciplina (decisão do dono, 12/12): a aba Analisar e a aba contextual de Tubo/Eletroduto.
 * Todas reusam os caminhos já existentes (dimensionamento hidráulico, edição de sistema, reaplicação de tipo e caixa de
 * passagem em linha); nenhuma regra de projeto nova mora aqui.
 */

const ambienteDeTroca = (): AmbienteTroca => ({
  project: () => editor.project,
  exec: (c) => editor.store.exec(c),
  transaction: (rotulo, fn) => editor.store.transaction(rotulo, fn),
});

/** O componente único da seleção, quando ele é uma peça de rede (tubo, conexão ou eletroduto). */
function selecionarComponente() {
  const sel = useUi.getState().selection;
  if (sel.length !== 1) return null;
  const e = editor.project.elements[sel[0]!];
  return e && isComponent(e) ? e : null;
}

/** O componente é eletroduto (família do projeto ou da biblioteca, pelo tipo de tubulação)? */
function ehEletroduto(c: ReturnType<typeof selecionarComponente>): boolean {
  if (!c) return false;
  const familia = editor.project.componentFamilies?.[c.familyId] ?? familiaDaBiblioteca(c.familyId);
  return familia?.categoria === 'eletroduto' || tipoDaFamiliaDeTubo(c.familyId)?.dominio === 'eletroduto';
}

export const mepActions = {
  diagramaUnifilar: {
    label: t('Diagrama unifilar', 'Single-line diagram'),
    icon: 'mepCircuito',
    run: () => { useUi.setState({ dialog: 'diagramaUnifilar', dialogArg: 'sem-quadro' }); },
  },
  /**
   * Aplica as bitolas sugeridas pelo dimensionamento hidráulico básico, numa transação (um Ctrl+Z desfaz).
   * O aviso de conferência por responsável técnico continua no diálogo e nas notas de projeto.
   */
  aplicarBitola: {
    label: t('Aplicar bitola', 'Apply size'),
    icon: 'mepQuantitativosHidraulicos',
    run: () => {
      const r = aplicarBitolasHidraulicas(ambienteDeTroca());
      useUi.setState({
        status: r.alterados > 0
          ? { key: 'cdim_status_aplicado', args: { n: r.alterados } }
          : { key: 'cdim_status_nada' },
      });
    },
    disabled: (c) => (c.view === 'plan' || c.view === '3d' ? false : t('Só em planta ou 3D.', 'Plan or 3D views only.')),
  },
  /** Entra no modo de edição do sistema da peça selecionada (o mesmo "Editar sistema" do menu de contexto). */
  editarSistemaMep: {
    label: t('Editar sistema', 'Edit system'),
    icon: 'mepNavegadorSistemas',
    run: () => {
      const c = selecionarComponente();
      if (!c) return;
      const sistema = sistemasDoComponente(editor.project, c)[0];
      if (sistema) entrarEdicaoSistema(editor.project, sistema.id);
    },
    disabled: (c) => {
      if (c.view !== 'plan' && c.view !== '3d') return t('Só em planta ou 3D.', 'Plan or 3D views only.');
      const e = c.selection.length === 1 ? c.p.elements[c.selection[0]!] : undefined;
      if (!e || !isComponent(e)) return t('Selecione um tubo ou eletroduto.', 'Select a pipe or conduit.');
      return sistemasDoComponente(c.p, e).length > 0 ? false : t('A peça selecionada não está em um sistema.', 'The selected part is not in a system.');
    },
  },
  /** Reaplica as regras do tipo do elemento selecionado sobre a rede (o mesmo botão do painel de propriedades). */
  reaplicarTipo: {
    label: t('Reaplicar tipo', 'Reapply type'),
    icon: 'mepPecaLinha',
    run: () => {
      const c = selecionarComponente();
      if (!c) return;
      const r = reaplicarTipoPeloPainel(editor.store, c.id);
      useUi.setState({
        status: r.ok
          ? (r.trocadas > 0 ? { key: 'm11_reaplicadas', args: { n: r.trocadas } } : { key: 'm11_reaplicar_nada' })
          : { key: 'm11_reaplicar_nada' },
      });
    },
    disabled: (c) => (c.selection.length === 1 ? false : t('Selecione elementos primeiro.', 'Select elements first.')),
  },
  /** Caixa de passagem no eletroduto selecionado, pelo mesmo planejador da peça em linha. */
  caixaPassagem: {
    label: t('Caixa de passagem', 'Junction box'),
    icon: 'mepCaixaLuz',
    run: () => {
      const c = selecionarComponente();
      if (!c || !ehEletroduto(c)) return;
      const plano = planejarPecaEmLinha(editor.project, c.id, FAMILIA_CAIXA_PASSAGEM);
      if (plano.bloqueado !== undefined) {
        useUi.setState({ status: plano.bloqueado + (plano.sugestao ? ` ${plano.sugestao}` : '') });
        return;
      }
      const r = aplicarPlanoPecaEmLinha(envDeStore(editor.store), plano, 'Inserir caixa de passagem');
      if (!r.ok) useUi.setState({ status: r.motivo ?? '' });
    },
    disabled: (c) => {
      if (c.view !== 'plan' && c.view !== '3d') return t('Só em planta ou 3D.', 'Plan or 3D views only.');
      const e = c.selection.length === 1 ? c.p.elements[c.selection[0]!] : undefined;
      if (!e || !isComponent(e)) return t('Selecione um eletroduto.', 'Select a conduit.');
      const familia = c.p.componentFamilies?.[e.familyId] ?? familiaDaBiblioteca(e.familyId);
      return familia?.categoria === 'eletroduto' || tipoDaFamiliaDeTubo(e.familyId)?.dominio === 'eletroduto'
        ? false
        : t('Selecione um eletroduto.', 'Select a conduit.');
    },
  },
} satisfies Record<'diagramaUnifilar' | 'aplicarBitola' | 'editarSistemaMep' | 'reaplicarTipo' | 'caixaPassagem', ActionDef>;
