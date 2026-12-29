import type { ReactElement } from 'react';
import type { Contorno } from '@hestia/tools';
import type { Projetor, Pt } from './projecao.ts';

/** `M x y L …` dos pontos projetados (null interrompe o traço). */
export function caminho(pts: ReadonlyArray<Pt | null>, fechado: boolean): string {
  let d = '';
  let aberto = false;
  for (const p of pts) {
    if (!p) {
      aberto = false;
      continue;
    }
    d += `${aberto ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`; // units-ok: coordenada de tela no SVG
    aberto = true;
  }
  return fechado && pts.every(Boolean) ? `${d}Z` : d;
}

/** Contorno dos prismas, opcionalmente transportados (deslocados ou girados). */
export function Fantasma({ projetor, contornos, levar, classe }: { projetor: Projetor; contornos: readonly Contorno[]; levar?: (p: Pt) => Pt; classe: string }): ReactElement {
  const d = contornos
    .map((c) => {
      const ring = levar ? c.ring.map(levar) : c.ring;
      const base = ring.map((q) => projetor.tela(q, c.z0));
      if (!projetor.em3d) return caminho(base, true);
      const topo = ring.map((q) => projetor.tela(q, c.z1));
      return caminho(base, true) + caminho(topo, true) + base.map((b, i) => caminho([b, topo[i] ?? null], false)).join('');
    })
    .join('');
  return <path className={classe} d={d} />;
}
