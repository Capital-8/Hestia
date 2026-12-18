import type { ReactElement } from 'react';
import { CLASSE_PISO_ANTIDERRAPANTE_PADRAO, classePisoAntiderrapanteDe } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { Alternar, CampoTexto, LinhaCampo } from '../kit/index.ts';

/*
 * Campos do piso antiderrapante nas propriedades de ambiente, rampa e escada: marca/desmarca e edita a classe como
 * texto. Valores típicos (conferir); o usuário altera livremente.
 */
export function CamposPisoAntiderrapante({
  value,
  mixed = false,
  idPrefix,
  onChange,
}: {
  value: string | undefined;
  mixed?: boolean;
  idPrefix: string;
  onChange: (valor: string | undefined) => void;
}): ReactElement {
  const { t } = useT();
  const marcado = classePisoAntiderrapanteDe({ pisoAntiderrapante: value }) !== undefined;
  return (
    <>
      <LinhaCampo rotulo={t('prv_piso_marcar')} id={`${idPrefix}-antislip`}>
        {(id) => (
          <Alternar
            id={id}
            checked={marcado}
            mixed={mixed}
            ariaLabel={t('prv_piso_marcar')}
            onChange={(v) => {
              if (!v) onChange(undefined);
              else onChange(marcado && value ? value : CLASSE_PISO_ANTIDERRAPANTE_PADRAO);
            }}
          />
        )}
      </LinhaCampo>
      {marcado && !mixed ? (
        <LinhaCampo rotulo={t('prv_piso_classe')} id={`${idPrefix}-classe`} dica={t('prv_piso_dica')}>
          {(id) => (
            <CampoTexto
              id={id}
              value={value ?? ''}
              placeholder={t('prv_piso_classe_ph')}
              ariaLabel={t('prv_piso_classe')}
              onCommit={(v) => onChange(v.trim() === '' ? undefined : v)}
            />
          )}
        </LinhaCampo>
      ) : null}
    </>
  );
}
