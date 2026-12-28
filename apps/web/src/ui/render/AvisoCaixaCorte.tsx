import type { ReactElement } from 'react';
import { view3dViewsOf } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';

/** Uma linha no render ao vivo quando há caixa de corte ligada em alguma vista 3D (o render mostra o modelo inteiro). */
export function AvisoCaixaCorte(): ReactElement | null {
  const { t } = useT();
  const p = useProject();
  const ligada = p.view3d?.caixaCorte?.ativa === true || view3dViewsOf(p).some((v) => v.settings.caixaCorte?.ativa === true);
  if (!ligada) return null;
  return (
    <div role="status" style={{ position: 'absolute', left: '50%', top: 8, transform: 'translateX(-50%)', zIndex: 3, padding: '2px 10px', fontSize: 12, borderRadius: 4, background: 'rgba(20,20,20,0.7)', color: '#f4f2ee', pointerEvents: 'none', whiteSpace: 'nowrap' }}>
      {t('cc_render_note')}
    </div>
  );
}
