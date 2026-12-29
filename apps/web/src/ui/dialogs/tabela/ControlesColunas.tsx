import { useState, type ReactElement } from 'react';
import { t as translate, useI18n } from '../../../editor/i18n.ts';
import { Alternar, Botao } from '../../kit/index.ts';
import type { EstadoTabela } from './useEstadoTabela.ts';

/** Botão "Colunas" e a lista de caixas de marcação (a última coluna visível fica travada); "Restaurar padrão" só aparece com algo alterado. */
export function ControlesColunas({ colunas, tabela }: { colunas: readonly { id: string; titulo: string }[]; tabela: Pick<EstadoTabela, 'ocultas' | 'alternar' | 'alterada' | 'restaurar'> }): ReactElement {
  const { ocultas, alternar: onAlternar, alterada, restaurar } = tabela;
  const lang = useI18n((s) => s.lang);
  const [aberto, setAberto] = useState(false);
  const ids = colunas.map((c) => c.id);
  const marcadas = ids.filter((id) => !ocultas.has(id)).length;
  return (
    <>
      <Botao ligado={aberto} onClick={() => setAberto((v) => !v)}>
        {translate(lang, 'tab31_columns')}
      </Botao>
      {alterada && (
        <Botao variante="small" onClick={restaurar}>
          {translate(lang, 'tab31_reset')}
        </Botao>
      )}
      {aberto && (
        <fieldset className="wsched-opt">
          <legend>{translate(lang, 'tab31_columns_visible')}</legend>
          {colunas.map((c) => (
            <Alternar key={c.id} checked={!ocultas.has(c.id)} disabled={marcadas <= 1 && !ocultas.has(c.id)} onChange={() => onAlternar(c.id, ids)}>
              {c.titulo}
            </Alternar>
          ))}
        </fieldset>
      )}
    </>
  );
}
