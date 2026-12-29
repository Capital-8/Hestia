import type { ReactElement } from 'react';
import { formatQuantity } from '@hestia/model';
import { useProject } from '../editor/controller.ts';
import { renderViewAtiva, useRenderView } from '../editor/renderView.ts';
import { useUi } from '../editor/state.ts';
import { useAtalhos } from '../editor/shortcutConfig.ts';
import { resolveText, useT, type Dict } from '../editor/i18n.ts';
import { usePerimeter } from '../editor/perimeter.ts';
import { Icon } from './Icon.tsx';
import { IssuesButton } from './IssuesButton.tsx';
import { PluginJobs } from './PluginJobs.tsx';
import { FurnitureBudgetChip } from './FurnitureBudgetChip.tsx';
import { MudarParaDisciplinaBotao } from './MudarParaDisciplinaBotao.tsx';
import { SnapButton } from './SnapButton.tsx';
import { OrthoButton } from './OrthoButton.tsx';
import { GravidadeButton } from './GravidadeButton.tsx';
import { EncaixeButtons } from './EncaixeButtons.tsx';
import { useUnits } from './useUnits.ts';
import { useCotaDoTerreno } from './useCotaDoTerreno.ts';
import { editor } from '../editor/controller.ts';
import { textoDaCotaDoTerreno } from '../editor/terrenoVista.ts';
import './statusBar.css';

const SNAP: Record<string, keyof Dict> = {
  endpoint: 'shc_snap_endpoint',
  face: 'shc_snap_face',
  core: 'shc_snap_core',
  midpoint: 'shc_snap_midpoint',
  intersection: 'shc_snap_intersection',
  perpendicular: 'shc_snap_perpendicular',
  nearest: 'shc_snap_nearest',
  alignment: 'shc_snap_alignment',
  ortho: 'shc_snap_ortho',
  polar: 'shc_snap_polar',
  grid: 'shc_snap_grid',
};

/** Status da view Render (`UI §3.5`): mensagem, cena e backend; nada de coordenadas, snap ou edição. */
function RenderStatusBar(): ReactElement {
  const { t } = useT();
  const s = useRenderView();
  const p = useProject();
  const mensagem = s.message
    ?? (s.gallery
      ? t('rv_status_gallery')
      : s.state === 'preparing'
        ? t('rv_status_preparing')
        : s.state === 'rendering-still'
          ? t('rv_status_rendering')
          : s.state === 'paused'
            ? t('rv_status_paused')
            : s.state === 'preview'
              ? t('rv_status_live')
              : t('rv_status_idle'));
  const backendNome = s.backend === 'ready'
    ? s.capacidades.perfil === 'web' ? t('rv_status_backend_wasm') : t('rv_status_backend_native')
    : t('rv_status_backend_absent');
  const backend = t('rv_status_backend', { name: backendNome });
  const elementos = Object.keys(p.elements).length;
  return (
    <footer className="statusbar statusbar-render" role="status">
      <span className="msg" aria-live="polite" title={mensagem}>{mensagem}</span>
      <span className="mono">{backend}</span>
      {elementos > 0 ? <span className="mono">{t('rv_status_elements', { n: elementos })}</span> : null}
      <PluginJobs />
    </footer>
  );
}

export function StatusBar(): ReactElement {
  const renderAtivo = useUi((s) => renderViewAtiva(s));
  return renderAtivo ? <RenderStatusBar /> : <EditorStatusBar />;
}

/**
 * Coordenadas do cursor, cota do terreno e tipo de snap: o trecho da barra que muda a CADA movimento do mouse. Fica num
 * componente próprio para que só ele re-renderize por movimento (os botões da barra, que não leem o cursor, ficam parados).
 */
function CursorNaBarra(): ReactElement {
  const units = useUnits();
  const { t, lang } = useT();
  const cursor = useUi((s) => s.cursor);
  const snap = useUi((s) => s.snapKind);
  const view = useUi((s) => s.view);
  const snapKey = snap ? SNAP[snap] : undefined;
  const zTerreno = useCotaDoTerreno(() => editor.ocultosDaPlanta());
  return (
    <>
      {view === 'plan' && cursor ? <span className="mono sb-coords">x {formatQuantity(units, 'length', cursor.x, { lang })}  y {formatQuantity(units, 'length', cursor.y, { lang })}</span> : null}
      {zTerreno !== null ? <span className="mono sb-coords" title={t('ui_tn_sb_z_tip')}>{t('ui_tn_sb_z', { v: textoDaCotaDoTerreno(editor.project, units, zTerreno, lang) })}</span> : null}
      {/* Corte/elevação trabalham em (t,z): t é a distância ao longo da linha e z a cota. Não são x/y de planta. */}
      {view === 'section' && cursor ? <span className="mono sb-coords">t {formatQuantity(units, 'length', cursor.x, { lang })}  z {formatQuantity(units, 'length', cursor.y, { lang })}</span> : null}
      <span className="mono sb-snap">{snapKey ? t(snapKey) : view === 'section' && snap ? snap : ''}</span>
    </>
  );
}

function EditorStatusBar(): ReactElement {
  const { t, lang } = useT();
  const uiStatus = useUi((s) => s.status);
  const perim = usePerimeter();
  const status = perim.active && perim.status ? perim.status : uiStatus;
  const statusText = resolveText(status, lang);
  const pendente = useAtalhos((s) => s.pendente);
  const nSel = useUi((s) => s.selection.length);
  const gpu = useUi((s) => s.gpu);
  const engine = gpu === 'pending' ? '…' : gpu === 'cpu' ? 'CPU' : gpu === 'webgpu' ? 'WebGPU' : 'WebGL2';
  return (
    <footer className="statusbar" role="status">
      <span className="msg" title={statusText}>{statusText}</span>
      <MudarParaDisciplinaBotao />
      {pendente ? <span className="mono" aria-label={t('shc_sb_shortcut_pending')}>{pendente}…</span> : null}
      <CursorNaBarra />
      <SnapButton />
      <OrthoButton />
      <GravidadeButton />
      <EncaixeButtons />
      <span className="sb-filter" title={t(nSel === 1 ? 'shc_sb_filter_one' : 'shc_sb_filter_many', { n: nSel })}>
        <Icon name="funnel" size={12} />
        <span className="mono">:{nSel}</span>
      </span>
      <FurnitureBudgetChip />
      <IssuesButton />
      <PluginJobs />
      <span className={`badge sb-engine ${gpu === 'cpu' ? 'cpu' : 'gpu'}`} title={t('tip_engine')}>{engine}</span>
    </footer>
  );
}
