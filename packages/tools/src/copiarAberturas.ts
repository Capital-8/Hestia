import { dot, type Vec2 } from '@hestia/geom';
import { frameOfWall } from '@hestia/engine';
import { isOpening, newId, type Id } from '@hestia/model';
import type { ToolEnv } from './types.ts';

/** Copia portas e janelas soltas (sem a parede) deslizando a cópia `d` ao longo da própria parede. */
export function copiarAberturas(env: ToolEnv, ids: readonly Id[], d: Vec2): void {
  for (const id of ids) {
    const p = env.project();
    const o = p.elements[id];
    if (!isOpening(o)) continue;
    const f = frameOfWall(p, o.hostId);
    if (!f) continue;
    env.exec({ type: 'addOpening', opening: { ...structuredClone(o), id: newId(o.kind === 'door' ? 'dr' : 'wn'), mark: '', offset: o.offset + dot(d, f.u) } });
  }
}
