import type { Vec2 } from '@hestia/geom';
import { cobre, oclusor, recortar, type Oclusor } from '../../packages/render/src/vegetacao/desenho2d/recorte.ts';

/** Um elemento do desenho (copa, fronde, tufo, tronco) com a distância a quem olha: o mais perto esconde o resto. */
export interface Camada {
  d: number;
  mascaras: Vec2[][];
  /** Contornos (pena "em vista"). */
  linhas: Vec2[][];
  /** Marcas internas (pena "linhas de dentro"). */
  internas?: Vec2[][];
}

export interface Desenho {
  /** Anéis que formam o fundo opaco da planta. */
  m: Vec2[][];
  /** Contornos visíveis (anel fechado repete o primeiro ponto). */
  l: Vec2[][];
  /** Linhas de dentro visíveis. */
  i: Vec2[][];
}

/** Remove de cada camada o que as camadas da frente escondem. */
export function compor(camadas: Camada[]): Desenho {
  const ordem = [...camadas].sort((a, b) => a.d - b.d);
  const frente: Oclusor[] = [];
  const l: Vec2[][] = [];
  const i: Vec2[][] = [];
  const m: Vec2[][] = [];
  const visiveis = (linhas: Vec2[][]): Vec2[][] => linhas.flatMap((linha) => recortar(linha, false, frente, (x, y) => frente.some((o) => cobre(o, x, y))) ?? [linha]);
  for (const c of ordem) {
    l.push(...visiveis(c.linhas));
    i.push(...visiveis(c.internas ?? []));
    for (const r of c.mascaras) {
      frente.push(oclusor([r]));
      m.push(r);
    }
  }
  return { m, l, i };
}

export const fechar = (anel: readonly Vec2[]): Vec2[] => [...anel, anel[0]!];
