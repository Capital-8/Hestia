import type { Vec2 } from '@hestia/geom';
import { cobre, oclusor, recortar, type Oclusor } from '../../packages/render/src/vegetacao/desenho2d/recorte.ts';

/** Um elemento do desenho (copa, fronde, tufo, tronco) com a distância a quem olha: o mais perto esconde o resto. */
export interface Camada {
  d: number;
  mascaras: Vec2[][];
  linhas: Vec2[][];
}

export interface Desenho {
  /** Anéis que formam o fundo opaco da planta. */
  m: Vec2[][];
  /** Traços visíveis (anel fechado repete o primeiro ponto). */
  l: Vec2[][];
}

/** Remove de cada camada o que as camadas da frente escondem. */
export function compor(camadas: Camada[]): Desenho {
  const ordem = [...camadas].sort((a, b) => a.d - b.d);
  const frente: Oclusor[] = [];
  const l: Vec2[][] = [];
  const m: Vec2[][] = [];
  for (const c of ordem) {
    for (const linha of c.linhas) {
      const partes = recortar(linha, false, frente, (x, y) => frente.some((o) => cobre(o, x, y)));
      l.push(...(partes ?? [linha]));
    }
    for (const r of c.mascaras) {
      frente.push(oclusor([r]));
      m.push(r);
    }
  }
  return { m, l };
}

export const fechar = (anel: readonly Vec2[]): Vec2[] => [...anel, anel[0]!];
