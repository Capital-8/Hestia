import type { ReactElement } from 'react';
import { CLASSE_PISO_ANTIDERRAPANTE_PADRAO, classePisoAntiderrapanteDe } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { Row } from '../fields.tsx';
import { Alternar, CampoTexto } from '../kit/index.ts';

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
  const campoCheck = `${idPrefix}-antislip`;
  const campoClasse = `${idPrefix}-classe`;
  return (
    <>
      <Row label={t('prv_piso_marcar')} htmlFor={campoCheck}>
        <Alternar
          id={campoCheck}
          checked={marcado}
          mixed={mixed}
          ariaLabel={t('prv_piso_marcar')}
          onChange={(v) => {
            if (!v) onChange(undefined);
            else onChange(marcado && value ? value : CLASSE_PISO_ANTIDERRAPANTE_PADRAO);
          }}
        />
      </Row>
      {marcado && !mixed ? (
        <Row label={t('prv_piso_classe')} htmlFor={campoClasse}>
          <CampoTexto
            id={campoClasse}
            value={value ?? ''}
            placeholder={t('prv_piso_classe_ph')}
            ariaLabel={t('prv_piso_classe')}
            onCommit={(v) => onChange(v.trim() === '' ? undefined : v)}
          />
        </Row>
      ) : null}
    </>
  );
}
