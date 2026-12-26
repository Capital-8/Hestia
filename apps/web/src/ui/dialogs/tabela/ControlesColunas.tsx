import { useState, type ReactElement } from 'react';
import { t as translate, useI18n } from '../../../editor/i18n.ts';
import { Alternar, Botao } from '../../kit/index.ts';

/** Botão "Colunas" e a lista de caixas de marcação; a última coluna visível fica travada. */
export function ControlesColunas({ colunas, ocultas, onAlternar }: { colunas: readonly { id: string; titulo: string }[]; ocultas: ReadonlySet<string>; onAlternar: (id: string, todas: readonly string[]) => void }): ReactElement {
  const lang = useI18n((s) => s.lang);
  const [aberto, setAberto] = useState(false);
  const ids = colunas.map((c) => c.id);
  const marcadas = ids.filter((id) => !ocultas.has(id)).length;
  return (
    <>
      <Botao ligado={aberto} onClick={() => setAberto((v) => !v)}>
        {translate(lang, 'tab31_columns')}
      </Botao>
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
