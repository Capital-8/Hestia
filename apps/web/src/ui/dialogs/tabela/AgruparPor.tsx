import type { ReactElement } from 'react';
import { t as translate, useI18n } from '../../../editor/i18n.ts';
import { Lista } from '../../kit/index.ts';
import type { CamposDeGrupo } from './agrupar.ts';
import type { Agrupamento } from './modelo.ts';

/** Lista "Agrupar por", só com os agrupamentos que a tabela oferece. */
export function AgruparPor<R>({ campos, valor, onChange }: { campos: CamposDeGrupo<R>; valor: Agrupamento; onChange: (v: Agrupamento) => void }): ReactElement {
  const lang = useI18n((s) => s.lang);
  return (
    <>
      <label htmlFor="tab-agrupar">{translate(lang, 'tab31_group_by')}</label>
      <Lista
        id="tab-agrupar"
        value={valor}
        opcoes={[
          { valor: '', rotulo: translate(lang, 'tab31_group_none') },
          ...(campos.tipo ? [{ valor: 'tipo', rotulo: translate(lang, 'col_type') }] : []),
          ...(campos.nivel ? [{ valor: 'nivel', rotulo: translate(lang, 'col_level') }] : []),
        ]}
        onChange={(v) => onChange(v as Agrupamento)}
      />
    </>
  );
}
