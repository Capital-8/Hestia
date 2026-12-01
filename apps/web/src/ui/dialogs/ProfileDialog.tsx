import { useState, type ReactElement } from 'react';
import { formatQuantity, getWall, profileError, profileMax, profileMean, wallHeight, wallLength, type Id, type ProfilePoint } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { NumField } from '../fields.tsx';
import { Aviso, Botao, Dica, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { ProfilePreview } from './ProfilePreview.tsx';
import { insertPoint, presetDegrau, presetEmpena, presetInclinado, profileRangeError, straightProfile } from './profilePresets.ts';
import { useUnits } from '../useUnits.ts';
import { useT } from '../../editor/i18n.ts';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';

/**
 * Editar perfil superior de uma parede reta (Revit: Editar perfil). `draft` null = topo reto por altura/nível;
 * a tabela mostra então o topo reto, e a primeira edição cria o perfil. Grava só no OK.
 */
export function ProfileDialog({ wallId, onClose }: { wallId: Id; onClose: () => void }): ReactElement | null {
  const { t, lang } = useT();
  const p = useProject();
  const units = useUnits();
  const wall = getWall(p, wallId);
  const [draft, setDraft] = useState<ProfilePoint[] | null>(wall?.topProfile ? wall.topProfile.map((q) => ({ ...q })) : null);
  if (!wall) return null;
  const L = wallLength(wall);
  const H = wallHeight(p, wall);
  const pts = draft ?? straightProfile(L, H);
  const err = profileError(pts) ?? profileRangeError(pts, L, lang);
  const setPts = (next: ProfilePoint[]): void => setDraft(next.map((q) => ({ t: q.t, h: q.h })));
  const edit = (i: number, patch: Partial<ProfilePoint>): void => setPts(pts.map((q, k) => (k === i ? { ...q, ...patch } : q)));
  const removeAt = (i: number): void => {
    if (pts.length > 2) setPts(pts.filter((_, k) => k !== i));
  };
  const ok = (): void => {
    if (err) return;
    editor.store.exec({ type: 'updateElements', ids: [wall.id], patch: { topProfile: draft } }, 'undo_edit_roof_profile');
    onClose();
  };
  return (
    <Dialog
      title={t('dlt_profile_title')}
      sub={t('dlt_profile_sub', { L: formatQuantity(units, 'length', L), H: formatQuantity(units, 'length', H) })}
      size="mid"
      onClose={onClose}
      footer={<Rodape onCancelar={onClose} onOk={ok} rotuloOk={t('stt_ok')} okDesabilitado={!!err} />}
    >
      <div className="profile-presets" role="group" aria-label={t('dlt_prof_presets')}>
        <Botao variante="small" id="pf-incl" onClick={() => setPts(presetInclinado(L, H, H + 0.5))}>{t('dlt_prof_sloped')}</Botao>
        <Botao variante="small" id="pf-empena" onClick={() => setPts(presetEmpena(L, H, H + 1.5))}>{t('dlt_prof_gable')}</Botao>
        <Botao variante="small" id="pf-degrau" onClick={() => setPts(presetDegrau(L, Math.max(0.1, H - 0.5), H))}>{t('dlt_prof_step')}</Botao>
        <Botao variante="small" id="pf-remover" onClick={() => setDraft(null)} disabled={draft === null}>{t('dlt_prof_remove')}</Botao>
      </div>
      <PreviaConfig
        minConfig={280}
        minPrevia={220}
        config={
          <>
            <div className="profile-edit">
              <table className="layers profile-table">
                <thead>
                  <tr><th>#</th><th>{t('dlt_col_position_t')}</th><th>{t('dlt_col_height_h')}</th><th /></tr>
                </thead>
                <tbody>
                  {pts.map((q, i) => (
                    <tr key={i}>
                      <td className="mono">{i + 1}</td>
                      <td><NumField id={`pf-t-${i}`} value={q.t} quantity="length" onCommit={(v) => edit(i, { t: v })} /></td>
                      <td><NumField id={`pf-h-${i}`} value={q.h} quantity="length" onCommit={(v) => edit(i, { h: v })} /></td>
                      <td>
                        <Botao variante="icon" icone="close" id={`pf-del-${i}`} onClick={() => removeAt(i)} disabled={pts.length <= 2} aria-label={t('dlt_a11y_delete_point', { n: i + 1 })} title={pts.length <= 2 ? t('dlt_profile_min_points') : t('dlt_delete_point')} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="profile-actions">
                <Botao variante="small" id="pf-add" onClick={() => setPts(insertPoint(pts, L))}>{t('dlt_profile_add_point')}</Botao>
              </div>
              {err ? <Aviso nivel="erro">{err}</Aviso> : null}
              {draft === null && <Dica>{t('dlt_profile_straight_hint')}</Dica>}
            </div>
          </>
        }
        previa={
          <>
            <ProfilePreview pts={pts} length={L} height={H} />
            <dl className="profile-stats">
              <div><dt>{t('dlt_profile_max_height')}</dt><dd>{formatQuantity(units, 'length', Math.max(0, profileMax(pts)))}</dd></div>
              <div><dt>{t('dlt_profile_mean_height')}</dt><dd>{formatQuantity(units, 'length', profileMean(pts, L))}</dd></div>
              <div><dt>{t('dlt_profile_length')}</dt><dd>{formatQuantity(units, 'length', L)}</dd></div>
            </dl>
          </>
        }
      />
    </Dialog>
  );
}
