import type { SceneCamera } from '@hestia/plugin-api';
import { passoDoZoom } from '@hestia/render';
import { zoomOrbita } from './orbit.ts';
import type { OpcoesPiso } from './piso.ts';

/** Executa `zoomOrbita` com `distanciaObstaculo` e registra log diagnóstico quando `__HESTIA_ZOOM_LOG__` ou `?zoomDiag=1` está ativo. */
export function aplicarZoomOrbita(
  antes: SceneCamera,
  deltaY: number,
  distanciaObstaculo: number | null,
  piso: OpcoesPiso,
): SceneCamera {
  const depois = zoomOrbita(antes, deltaY, { ...piso, distanciaObstaculo });
  const ativo =
    (globalThis as { __HESTIA_ZOOM_LOG__?: boolean }).__HESTIA_ZOOM_LOG__ === true ||
    (typeof location !== 'undefined' && new URLSearchParams(location.search).get('zoomDiag') === '1');
  if (ativo) {
    const temObst = typeof distanciaObstaculo === 'number' && Number.isFinite(distanciaObstaculo) && distanciaObstaculo > 0;
    const diag = temObst && deltaY !== 0 ? passoDoZoom(distanciaObstaculo, deltaY) : null;
    console.info(
      '[render:zoom-orbita]',
      JSON.stringify({
        deltaY,
        distanciaObstaculo,
        passo: diag?.passo ?? null,
        atravessou: diag?.atravessou ?? false,
        posAntes: antes.position,
        targetAntes: antes.target,
        posDepois: depois.position,
        targetDepois: depois.target,
      }),
    );
  }
  return depois;
}
