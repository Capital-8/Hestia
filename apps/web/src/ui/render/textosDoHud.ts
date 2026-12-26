import type { useT } from '../../editor/i18n.ts';
import type { RenderHudTextos } from './RenderHud.tsx';

/** Textos do HUD do palco no idioma atual. */
export function textosDoHud(t: ReturnType<typeof useT>['t']): RenderHudTextos {
  return {
    modos: { livre: t('rv_nav_livre'), orbit: t('rv_nav_orbit'), fly: t('rv_nav_fly'), caminhada: t('rv_nav_caminhada') },
    backends: { nativo: t('rv_status_backend_native'), wasm: t('rv_status_backend_wasm'), indisponivel: t('rv_status_backend_absent') },
    pausar: t('rv_session_pause'),
    retomar: t('rv_session_resume'),
    galeria: t('rv_gallery_open'),
    capturar: t('rv_capture_still'),
    hud: t('rv_aria_hud'),
    acoes: t('rv_aria_hud_actions'),
    norte: t('rv_aria_north'),
    palco: t('rv_aria_stage'),
    canvas: t('rv_aria_canvas'),
  };
}
