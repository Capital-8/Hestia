/*
 * Desenho do "você está aqui": planta esquemática genérica, caminho até a saída e marcador de posição, em polígonos.
 */
import { setaDivisa } from './placaFaceFiguras.ts';
import { anel, circulo, poligono, retangulo, traco } from './placaFaceGeom.ts';
import type { FormaFace, PontoFace } from './placaFaceTipos.ts';

/** Largura e altura do quadro local da planta do "você está aqui". */
export const QUADRO_PLANTA_VOCE_AQUI = { largura: 140, altura: 90 } as const;

/**
 * Planta esquemática genérica (não é calculada do projeto), com o caminho até a saída e o marcador de posição,
 * em quadro local 140 × 90.
 */
export function plantaEsquematicaVoceAqui(planta: string, caminho: string, marcador: string): FormaFace[] {
  const formas: FormaFace[] = [];
  // Paredes externas com o vão da saída à direita.
  formas.push(
    poligono(
      [
        [0, 0], [140, 0], [140, 33], [137, 33], [137, 3], [3, 3], [3, 87], [137, 87], [137, 57], [140, 57], [140, 90], [0, 90],
      ],
      planta,
    ),
  );
  // Paredes internas com vãos de porta: três ambientes em cima, dois embaixo e o corredor entre eles.
  const paredes: PontoFace[][] = [
    [[3, 57], [20, 57]], [[32, 57], [66, 57]], [[78, 57], [112, 57]], [[124, 57], [137, 57]],
    [[46, 57], [46, 87]], [[94, 57], [94, 87]],
    [[3, 33], [46, 33]], [[58, 33], [104, 33]], [[116, 33], [137, 33]],
    [[70, 3], [70, 33]],
  ];
  for (const p of paredes) formas.push(...traco(p, 1.8, planta, false));
  // Caminho tracejado do marcador até a saída, com a ponta.
  for (let x = 44; x < 120; x += 11) formas.push(retangulo(x, 43.2, x + 7, 46.8, caminho));
  formas.push(setaDivisa(129, 45, 0.055, 0, caminho));
  // Marcador de posição: anel e ponto no corredor.
  formas.push(anel(28, 45, 9.5, 6.5, marcador, 32));
  formas.push(circulo(28, 45, 4, marcador, 20));
  return formas;
}
