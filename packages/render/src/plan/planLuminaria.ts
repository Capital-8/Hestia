import type { Vec2 } from '@hestia/geom';
import type { PecaResolvida } from '@hestia/engine';
import type { Component, FonteDeLuz } from '@hestia/model';
import { pontoNoMundo } from './planComponentsGeo.ts';
import type { PlanTheme, StrokeOp } from './types.ts';

/*
 * Símbolo 2D de luminária na planta do projeto (ficha L5, `LUMINARIA §4`): círculo com raios, só para famílias que têm o
 * bloco `luz`. É marcação de projeto — não vai para o render 3D nem para o orçamento.
 *
 * O tamanho é fixo em PIXELS de tela (`deslocamentoPx` de `StrokeOp`): a luminária continua legível em qualquer zoom, como
 * o símbolo de tomada/tomada de uma prancha. A posição sai de `luz.posicaoLocalMm` (mm → m, com espelho e rotação do
 * componente) e, sem ela, do centro da pegada das peças.
 */

export const RAIO_CIRCULO_LUZ_PX = 7;
export const RAIO_RAIO_LUZ_PX = 13;
const LADOS_DO_CIRCULO = 24;

/** Centro do símbolo no mundo (m): posição local da luz ou centro da caixa das peças. */
export function centroDoSimbolo(c: Component, luz: FonteDeLuz, pecas: readonly PecaResolvida[]): Vec2 {
  const local = luz.posicaoLocalMm;
  if (local !== undefined && Number.isFinite(local.x) && Number.isFinite(local.y)) {
    return pontoNoMundo(c, local.x / 1000, local.y / 1000);
  }
  if (pecas.length === 0) return pontoNoMundo(c, 0, 0);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pecas) {
    minX = Math.min(minX, p.origem[0]);
    minY = Math.min(minY, p.origem[1]);
    maxX = Math.max(maxX, p.origem[0] + p.extensao[0]);
    maxY = Math.max(maxY, p.origem[1] + p.extensao[1]);
  }
  return pontoNoMundo(c, (minX + maxX) / 2, (minY + maxY) / 2);
}

/** Círculo com quatro raios diagonais, em pixels constantes na tela. Lista vazia quando a família não tem luz. */
export function simboloLuminariaEmPlanta(
  c: Component,
  luz: FonteDeLuz | undefined,
  pecas: readonly PecaResolvida[],
  theme: PlanTheme,
): StrokeOp[] {
  if (luz === undefined) return [];
  const centro = centroDoSimbolo(c, luz, pecas);
  const pontos: Vec2[] = [];
  const deslocamentoPx: Vec2[] = [];
  for (let i = 0; i < LADOS_DO_CIRCULO; i += 1) {
    const angulo = (2 * Math.PI * i) / LADOS_DO_CIRCULO;
    pontos.push(centro);
    deslocamentoPx.push({ x: RAIO_CIRCULO_LUZ_PX * Math.cos(angulo), y: RAIO_CIRCULO_LUZ_PX * Math.sin(angulo) });
  }
  const saida: StrokeOp[] = [{
    pts: pontos,
    closed: true,
    widthPx: 1,
    color: theme.ink,
    alpha: 0.9,
    deslocamentoPx,
    role: 'luminaria',
  }];
  for (const angulo of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) {
    const dx = Math.cos(angulo);
    const dy = Math.sin(angulo);
    saida.push({
      pts: [centro, centro],
      closed: false,
      widthPx: 1,
      color: theme.ink,
      alpha: 0.9,
      deslocamentoPx: [
        { x: RAIO_CIRCULO_LUZ_PX * dx, y: RAIO_CIRCULO_LUZ_PX * dy },
        { x: RAIO_RAIO_LUZ_PX * dx, y: RAIO_RAIO_LUZ_PX * dy },
      ],
      role: 'luminaria',
    });
  }
  return saida;
}
