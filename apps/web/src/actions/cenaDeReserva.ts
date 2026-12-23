/**
 * Cena 3D de reserva para a captura/miniatura quando nenhuma `ViewportCanvas` está montada (ex.: aba da prancha,
 * detalhe ou estúdio da face ativos). Monta o MESMO `ModelScene` do 3D a partir do projeto, sem tocar na vista do
 * usuário nem precisar de canvas: a captura 3D continua funcionando em qualquer aba.
 */

import { resolveLevel } from '@hestia/engine';
import { view3dOf, type Project } from '@hestia/model';
import { ModelScene } from '@hestia/render';
import type { LiveScene3D } from './capture.ts';

export interface CenaDeReserva {
  readonly modelo: ModelScene;
  readonly viva: LiveScene3D;
}

/** Monta a cena 3D completa do projeto (todos os níveis) já enquadrada; o chamador libera com `modelo.dispose()`. */
export function criarCenaDeReserva(p: Project): CenaDeReserva {
  const v3 = view3dOf(p);
  const modelo = new ModelScene();
  modelo.update(
    p,
    p.levels.map((nivel) => resolveLevel(p, nivel.id)),
    { edges: v3.edges, shadows: false, dark: false },
  );
  modelo.fit();
  return { modelo, viva: { scene: modelo.scene, camera: modelo.orbit.camera } };
}
