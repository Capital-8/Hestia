import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { formatBytes, type DataSpaceInfo } from '../../plugins/supManage.ts';
import { Botao, Dica, Vazio } from '../kit/index.ts';
import './kitMigrados.css';

/**
 * Espaço de dados do suplemento no projeto, SOMENTE LEITURA: tamanho em bytes, chaves e prévia. Quando o projeto traz um
 * `dataSchema` maior que o instalado, o espaço fica somente leitura para o suplemento e a tela avisa.
 */
export function SupplementData({ read, schema }: { read: () => DataSpaceInfo; schema: number }): ReactElement {
  const { t } = useT();
  const [info, setInfo] = useState<DataSpaceInfo>(read);
  return (
    <div role="group" aria-label={t('supj_data_title')} className="sup-data">
      <Dica>{t('supj_data_schema', { schema })}</Dica>
      <div role="status">{t('supj_data_size', { size: formatBytes(info.totalBytes), bytes: info.totalBytes, limit: formatBytes(info.limitBytes), n: info.entries.length })}</div>
      {info.readOnly ? <p role="alert" className="km-warn-text">{t('supj_data_readonly', { schema })}</p> : null}
      {info.entries.length === 0 ? <Vazio>{t('supj_data_empty')}</Vazio> : (
        <table className="sup-table">
          <caption className="hint">{t('supj_data_note')}</caption>
          <thead><tr><th scope="col" className="left">{t('supj_data_key')}</th><th scope="col" className="right">{t('supj_data_bytes')}</th><th scope="col" className="left">{t('supj_data_value')}</th></tr></thead>
          <tbody>
            {info.entries.map((e) => (
              <tr key={e.key}>
                <td><code>{e.key}</code></td>
                <td className="num">{e.bytes}</td>
                <td className="sup-preview-cell" title={e.preview}><code>{e.preview}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Botao onClick={() => setInfo(read())}>{t('supj_data_refresh')}</Botao>
    </div>
  );
}
