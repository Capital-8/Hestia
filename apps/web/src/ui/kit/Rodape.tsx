import type { ReactElement, ReactNode } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Botao } from './Botao.tsx';

export interface RodapeProps {
  /** Ações destrutivas/secundárias, sempre à ESQUERDA, nesta ordem: Excluir, Duplicar, Novo. */
  onExcluir?: () => void;
  onDuplicar?: () => void;
  onNovo?: () => void;
  /** Outros botões da esquerda (depois dos três acima). */
  esquerda?: ReactNode;
  /** Botões extras da direita, ANTES de Cancelar. */
  extras?: ReactNode;
  /** Direita, nesta ordem: Cancelar, Aplicar (opcional), principal (sempre o último). */
  onCancelar?: () => void;
  onAplicar?: () => void;
  /** Ação principal (OK, ou o rótulo de `rotuloOk`). Sempre o botão mais à direita. */
  onOk?: () => void;
  /** Rótulo da ação principal: "Criar", "Salvar"... Padrão: OK. */
  rotuloOk?: string;
  okDesabilitado?: boolean;
  aplicarDesabilitado?: boolean;
  /** Janela só informativa: um único "Fechar" como botão principal (use no lugar de onOk/onCancelar). */
  onFechar?: () => void;
  /** Ação principal destrutiva (ex.: "Excluir tudo"): pinta o botão principal de perigo. */
  perigo?: boolean;
}

/**
 * Rodapé padrão de janela: à esquerda as ações destrutivas/secundárias (Excluir, Duplicar, Novo), à direita
 * Cancelar, Aplicar e a ação principal, SEMPRE por último. Passe como `rodape` da `Janela` (ou `footer` do `Dialog`).
 */
export function Rodape({ onExcluir, onDuplicar, onNovo, esquerda, extras, onCancelar, onAplicar, onOk, rotuloOk, okDesabilitado, aplicarDesabilitado, onFechar, perigo }: RodapeProps): ReactElement {
  const { t } = useT();
  return (
    <div className="kit-rodape">
      <div className="kit-rodape-esq">
        {onExcluir ? <Botao variante="danger" data-acao="excluir" onClick={onExcluir}>{t('kit_excluir')}</Botao> : null}
        {onDuplicar ? <Botao data-acao="duplicar" onClick={onDuplicar}>{t('kit_duplicar')}</Botao> : null}
        {onNovo ? <Botao data-acao="novo" onClick={onNovo}>{t('kit_novo')}</Botao> : null}
        {esquerda}
      </div>
      <div className="kit-rodape-dir">
        {extras}
        {onCancelar ? <Botao data-acao="cancelar" onClick={onCancelar}>{t('kit_cancelar')}</Botao> : null}
        {onAplicar ? <Botao data-acao="aplicar" disabled={aplicarDesabilitado} onClick={onAplicar}>{t('kit_aplicar')}</Botao> : null}
        {onOk ? <Botao variante={perigo ? 'danger' : 'primary'} data-acao="ok" disabled={okDesabilitado} onClick={onOk}>{rotuloOk ?? t('kit_ok')}</Botao> : null}
        {onFechar ? <Botao variante="primary" data-acao="fechar" onClick={onFechar}>{t('kit_fechar')}</Botao> : null}
      </div>
    </div>
  );
}
