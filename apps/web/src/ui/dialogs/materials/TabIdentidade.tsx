import type { ReactElement } from 'react';
import type { Material } from '@hestia/model';
import { useT } from '../../../editor/i18n.ts';
import { TextField } from '../../fields.tsx';
import { Dica, LinhaCampo } from '../../kit/index.ts';
import { formatPalavrasChave, parsePalavrasChave, type Editar } from './materialsLogic.ts';

/** Aba Identidade: textos de identificação do material (bloco `identidade`). */
export function TabIdentidade({ m, editar }: { m: Material; editar: Editar }): ReactElement {
  const { t } = useT();
  const id = m.identidade;
  const campo = (key: 'descricao' | 'classe' | 'comentarios' | 'fabricante' | 'modelo' | 'url', rotulo: string): ReactElement => (
    <LinhaCampo key={key} rotulo={rotulo} id={`mat-id-${key}`}>
      <TextField id={`mat-id-${key}`} value={id?.[key] ?? ''} onCommit={(v) => editar('identidade', [key], v, true)} />
    </LinhaCampo>
  );
  return (
    <>
      {campo('descricao', t('dlt_mat_fld_desc'))}
      {campo('classe', t('dlt_mat_fld_class'))}
      {campo('fabricante', t('dlt_mat_fld_maker'))}
      {campo('modelo', t('dlt_mat_fld_model'))}
      {campo('url', t('dlt_mat_fld_url'))}
      {campo('comentarios', t('dlt_mat_fld_comments'))}
      <LinhaCampo rotulo={t('dlt_mat_fld_keywords')} id="mat-id-palavras">
        <TextField
          id="mat-id-palavras"
          value={formatPalavrasChave(id?.palavrasChave)}
          placeholder={t('dlt_mat_keywords_hint')}
          onCommit={(v) => editar('identidade', ['palavrasChave'], parsePalavrasChave(v), true)}
        />
      </LinhaCampo>
      <Dica>{t('dlt_mat_keywords_hint')}</Dica>
    </>
  );
}
