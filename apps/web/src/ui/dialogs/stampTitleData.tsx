import { useState, type ReactElement } from 'react';
import { stampImageIssue, type ProjectTitleData, type ProjectTitleKey } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Aviso, Botao, CampoTexto, LinhaCampo, Secao } from '../kit/index.ts';
import { StampFieldList } from './StampFields.tsx';

const GROUPS: readonly { title: keyof Dict; fields: readonly [ProjectTitleKey, keyof Dict][] }[] = [
  {
    title: 'selo_group_work',
    fields: [['project', 'dlc_project'], ['client', 'dlc_client'], ['address', 'prn29_f_address'], ['builtArea', 'selo_f_built_area'], ['status', 'prn29_f_status']],
  },
  {
    title: 'selo_group_people',
    fields: [['author', 'dlc_author'], ['responsible', 'prn29_f_responsible'], ['responsibleRegistration', 'prevp_f_responsible_reg'], ['responsible2', 'prevp_f_responsible2'], ['responsible2Registration', 'prevp_f_responsible2_reg']],
  },
  { title: 'selo_group_office', fields: [['officeName', 'selo_f_office'], ['officeContact', 'selo_f_office_contact']] },
];

/** Campos dos dados da obra e do escritório, o logotipo e os valores dos campos criados. */
export function StampTitleData({ idPrefix }: { idPrefix: string }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const data = p.titleData ?? {};
  const [err, setErr] = useState('');
  const save = (patch: ProjectTitleData): void => {
    try {
      editor.store.exec({ type: 'setTitleData', data: { ...(editor.store.project.titleData ?? {}), ...patch } }, t('selo_undo_data'));
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('dlc_err_change_refused'));
    }
  };
  const readLogo = (file: File | undefined): void => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      const issue = stampImageIssue(src, lang);
      if (issue) setErr(issue);
      else save({ logo: src });
    };
    reader.onerror = () => setErr(t('prn29_err_image'));
    reader.readAsDataURL(file);
  };
  return (
    <>
      <Aviso>{t('selo_inherit_hint')}</Aviso>
      {GROUPS.map((g) => (
        <Secao key={g.title} titulo={t(g.title)}>
          {g.fields.map(([key, rotulo]) => (
            <LinhaCampo key={key} rotulo={t(rotulo)} id={`${idPrefix}-${key}`}>
              <CampoTexto id={`${idPrefix}-${key}`} value={data[key] ?? ''} placeholder={key === 'project' ? p.name : undefined} onCommit={(v) => save({ [key]: v })} />
            </LinhaCampo>
          ))}
          {g.title === 'selo_group_office' ? (
            <>
              <LinhaCampo rotulo={t('selo_logo')} id={`${idPrefix}-logo`}>
                <input id={`${idPrefix}-logo`} type="file" accept="image/png,image/jpeg" onChange={(e) => readLogo(e.target.files?.[0])} />
              </LinhaCampo>
              {data.logo ? (
                <div className="km-row">
                  <img className="selo-logo-previa" src={data.logo} alt={t('selo_logo')} />
                  <Botao variante="small" onClick={() => save({ logo: '' })}>{t('prn29_remove_image')}</Botao>
                </div>
              ) : null}
            </>
          ) : null}
        </Secao>
      ))}
      <Secao titulo={t('carimbo_fields')}>
        <StampFieldList idPrefix={`${idPrefix}-f`} withValues />
      </Secao>
      {err ? <Aviso nivel="erro">{err}</Aviso> : null}
    </>
  );
}
