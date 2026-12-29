import { useCallback, useRef, useState, type ReactElement } from 'react';
import type { PaneId } from '../editor/panes.ts';
import { ViewportCanvas } from './ViewportCanvas.tsx';
import {
  atualizarKeepAliveViewport,
  avaliarPressaoMemoria3d,
  lerMemoriaJsAtual,
  type EstadoKeepAliveViewport,
  type ViewKindPainel,
} from './viewportKeepAlivePolitica.ts';

export interface ViewportKeepAliveProps {
  paneId: PaneId;
  viewKind: ViewKindPainel;
  geracao: number;
  oculto: boolean;
  onActivate: (paneId: PaneId) => void;
}

/**
 * Mantém no máximo um `ViewportCanvas` por painel ao trocar entre 3D e prancha/detalhamento/face.
 *
 * Quando escondido, o canvas fica em `display: none` (via classe CSS, sem estilo inline) e com
 * `visible={false}` para zerar desenhos, eventos, teclado, status e barra de progresso.
 * Descarta ao trocar/recarregar o projeto (`geracao`), ao fechar o painel (unmount), ao perder o
 * contexto WebGL enquanto escondido ou ao ultrapassar os limites de memória documentados.
 */
export function ViewportKeepAlive({
  paneId,
  viewKind,
  geracao,
  oculto,
  onActivate,
}: ViewportKeepAliveProps): ReactElement | null {
  const estadoRef = useRef<EstadoKeepAliveViewport>({ geracao, montado3d: false, despejado: false });
  const [, setVersaoDespejo] = useState(0);
  const gpuMemRef = useRef<{ geometries: number; textures: number } | null>(null);

  const reportarMemoriaGpu = useCallback((mem: { geometries: number; textures: number }): void => {
    gpuMemRef.current = mem;
    const aval = avaliarPressaoMemoria3d({ ...lerMemoriaJsAtual(), ...mem });
    if (aval.excedeu && !estadoRef.current.despejado && (viewKind === 'sheet' || viewKind === 'detalhe' || viewKind === 'face')) {
      estadoRef.current = { ...estadoRef.current, despejado: true };
      setVersaoDespejo((v) => v + 1);
    }
  }, [viewKind]);

  const aoPerderContextoOculto = useCallback((): void => {
    estadoRef.current = { ...estadoRef.current, despejado: true };
    gpuMemRef.current = null;
    setVersaoDespejo((v) => v + 1);
  }, []);

  const memoriaExcedida = (viewKind === 'sheet' || viewKind === 'detalhe' || viewKind === 'face')
    ? avaliarPressaoMemoria3d({ ...lerMemoriaJsAtual(), ...(gpuMemRef.current ?? {}) }).excedeu
    : false;

  const decisao = atualizarKeepAliveViewport(estadoRef.current, {
    viewKind,
    geracao,
    oculto,
    memoriaExcedida,
  });
  estadoRef.current = decisao.estado;

  if (!decisao.renderizar) return null;
  return (
    <div className={decisao.visivel ? 'pane-viewport-slot' : 'pane-viewport-slot is-hidden'}>
      <ViewportCanvas
        key={geracao}
        paneId={paneId}
        onActivate={onActivate}
        visible={decisao.visivel}
        onContextLostHidden={aoPerderContextoOculto}
        onReportGpuMemory={reportarMemoriaGpu}
      />
    </div>
  );
}
