import type { PlantaDoProjeto } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { direcaoDaVista, vistaDoDesenho, type VistaDoDesenho } from './dados.ts';

/** Desenho de uma planta já em coordenadas da vista (planta: mundo; corte: `(t, z)`). */
export interface PlantaColocada {
  fundo: Vec2[][];
  linhas: Vec2[][];
  internas: Vec2[][];
}

const transformar = (v: VistaDoDesenho, f: (q: Vec2) => Vec2): PlantaColocada => ({
  fundo: v.m.map((a) => a.map(f)),
  linhas: v.l.map((a) => a.map(f)),
  internas: v.i.map((a) => a.map(f)),
});

const EM_PLANTA = new WeakMap<PlantaDoProjeto, [PlantaColocada?, PlantaColocada?]>();

/** Em planta: escala pela copa, gira com a planta e leva ao ponto. Memoizado por planta (objeto imutável). */
export function colocarEmPlanta(q: PlantaDoProjeto, reduzido: boolean): PlantaColocada {
  let niveis = EM_PLANTA.get(q);
  if (!niveis) EM_PLANTA.set(q, (niveis = [undefined, undefined]));
  const i = reduzido ? 1 : 0;
  let g = niveis[i];
  if (!g) {
    const c = Math.cos(q.giro) * q.copa;
    const s = Math.sin(q.giro) * q.copa;
    g = transformar(vistaDoDesenho(q.especieId, 'topo', reduzido), (p) => ({ x: q.at.x + p.x * c - p.y * s, y: q.at.y + p.x * s + p.y * c }));
    niveis[i] = g;
  }
  return g;
}

const EM_VISTA = new WeakMap<PlantaDoProjeto, Map<string, PlantaColocada>>();

/**
 * No corte e na fachada: a vista lateral mais próxima do ângulo entre o olhar e o giro, com a altura e a copa reais,
 * centrada em `t` e apoiada em `base`.
 */
export function colocarEmVista(q: PlantaDoProjeto, t: number, base: number, azimute: number, reduzido: boolean): PlantaColocada {
  const k = direcaoDaVista(azimute, q.giro);
  const chave = `${t}|${base}|${k}|${reduzido ? 1 : 0}`;
  let mapa = EM_VISTA.get(q);
  if (!mapa) EM_VISTA.set(q, (mapa = new Map()));
  let g = mapa.get(chave);
  if (!g) {
    g = transformar(vistaDoDesenho(q.especieId, k, reduzido), (p) => ({ x: t + p.x * q.copa, y: base + p.y * q.altura }));
    // Só as últimas vistas (planta, dois níveis, alguns cortes).
    if (mapa.size >= 8) mapa.delete(mapa.keys().next().value!);
    mapa.set(chave, g);
  }
  return g;
}
