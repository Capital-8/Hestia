import type { ReactElement, RefObject } from 'react';
import type { Id } from '@hestia/model';
import type { Backend, ModelScene } from '@hestia/render';
import { editor } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import type { PaneId } from '../editor/panes.ts';
import type { ViewKind } from '../editor/state.ts';
import { SectionBadge } from './SectionCanvas.tsx';
import { ViewCube } from './ViewCube.tsx';
import { OpeningFlipGrips } from './OpeningFlipGrips.tsx';
import { TempDimsOverlay } from './dims/TempDimsOverlay.tsx';
import { DimValueEditor } from './dims/DimValueEditor.tsx';
import { NavBar } from './NavBar.tsx';
import { CanvasContextMenu } from './CanvasContextMenu.tsx';
import { FurniturePlanOverlay } from './FurniturePlanOverlay.tsx';
import { AgentLayer } from './agent/AgentLayer.tsx';
import { CaixaCorteOverlay } from './CaixaCorteOverlay.tsx';
import { CaixaDeValor } from './selecao/CaixaDeValor.tsx';
import { SelecaoOverlay } from './selecao/SelecaoOverlay.tsx';

/** Sobreposições HTML do canvas, na mesma ordem em que entram na árvore da vista. */
export function ViewportOverlays({
  host,
  model,
  selection,
  ui,
  paneId,
}: {
  host: RefObject<HTMLDivElement | null>;
  model: ModelScene;
  selection: Id[];
  paneId?: PaneId;
  ui: { view: ViewKind; gpu: Backend | 'cpu' | 'pending'; prompt: string | null; typed: string; tool?: string; selectedLevel?: string | null };
}): ReactElement {
  const { t } = useT();
  const only = selection.length === 1 ? editor.project.elements[selection[0]!] : undefined;
  const selectedOpeningId = only && (only.kind === 'door' || only.kind === 'window') ? only.id : null;
  const center = (): { x: number; y: number } => {
    const r = host.current?.getBoundingClientRect();
    return { x: (r?.width ?? 0) / 2, y: (r?.height ?? 0) / 2 };
  };
  return (
    <>
      {ui.view === 'plan' && selectedOpeningId ? <OpeningFlipGrips openingId={selectedOpeningId} /> : null}
      {ui.view === 'plan' ? <FurniturePlanOverlay /> : null}
      {/* No corte e na elevação, o Mover e o Copiar mostram a cota dinâmica do deslocamento e o nível selecionado mostra as cotas até os vizinhos (as cotas da seleção de elementos são de planta). */}
      {ui.view === 'plan' || (ui.view === 'section' && (ui.tool === 'move' || ui.tool === 'copy' || (ui.tool === 'select' && !!ui.selectedLevel))) ? <TempDimsOverlay /> : null}
      {ui.view === 'plan' || ui.view === 'section' ? <DimValueEditor /> : null}
      {ui.gpu === 'cpu' && <div className="cpu-note">{t('cvv_cpu_note')}</div>}
      {ui.gpu === 'cpu' && ui.view === '3d' && (
        <div className="hint" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'var(--sheet)' }}>
          {t('cvv_no_webgl')}
        </div>
      )}
      {ui.view === '3d' && ui.gpu !== 'cpu' ? <CaixaCorteOverlay host={host} model={model} /> : null}
      {ui.view === 'plan' || ui.view === '3d' ? <SelecaoOverlay host={host} model={model} paneId={paneId} /> : null}
      <NavBar model={model} center={center} view={ui.view} paneId={paneId} />
      <CanvasContextMenu model={model} host={host} />
      {ui.view === '3d' && ui.gpu !== 'cpu' ? <ViewCube model={model} /> : null}
      {ui.view === 'section' ? <SectionBadge /> : null}
      <AgentLayer />
      {(ui.view === 'plan' || ui.view === 'section') && ui.prompt ? <CaixaDeValor prompt={ui.prompt} typed={ui.typed} host={host} model={model} /> : null}
    </>
  );
}
