import { useId, type ReactElement, type ReactNode } from 'react';

export interface LinhaCampoProps {
  rotulo: string;
  /** Unidade de um controle que não mostra a sua (`CampoNumero` já mostra a dele): "m", "%", "°". */
  unidade?: string;
  /** Dica curta abaixo do controle (faixa aceita, explicação). */
  dica?: string;
  /** Mensagem de erro abaixo do controle (`role="alert"`); marca o campo como inválido. */
  erro?: string;
  /** Selo "valor vem do tipo". */
  doTipo?: boolean;
  /** Controle: um elemento, ou uma função que recebe o `id` (para `htmlFor`) e o `descritoPor` (para `aria-describedby`). */
  children: ReactNode | ((id: string, descritoPor: string | undefined) => ReactNode);
  /** Id do controle, quando ele já tem um. */
  id?: string;
}

/**
 * Linha rótulo + controle (+ unidade, dica, erro). A coluna do rótulo tem sempre a mesma largura
 * (`--kit-rotulo`, 160 px; em tela estreita o rótulo vai acima). Liga rótulo e controle por `htmlFor`.
 */
export function LinhaCampo({ rotulo, unidade, dica, erro, doTipo, children, id }: LinhaCampoProps): ReactElement {
  const auto = useId();
  const idCampo = id ?? auto;
  const idMsg = erro || dica ? `${idCampo}-msg` : undefined;
  return (
    <div className={`kit-linha${erro ? ' erro' : ''}`}>
      <label className="kit-linha-rotulo" htmlFor={idCampo} title={rotulo}>
        {rotulo}
        {doTipo ? <span className="kit-selo">tipo</span> : null}
      </label>
      <div className="kit-linha-ctl">
        {typeof children === 'function' ? children(idCampo, idMsg) : children}
        {unidade ? <span className="unit">{unidade}</span> : null}
      </div>
      {erro ? <div id={idMsg} className="kit-linha-msg kit-erro" role="alert">{erro}</div> : dica ? <div id={idMsg} className="kit-linha-msg kit-dica">{dica}</div> : null}
    </div>
  );
}
