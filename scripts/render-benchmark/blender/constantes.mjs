// W23a — constantes da curva qualidade × tempo da bancada do Blender.
//
// A curva usa a imagem de 512 amostras como referência "convergida" e mede o ΔE00 de cada
// ponto (mesmo denoise, mesma cena/câmera/sol). Lista fixa e ordenada: determinismo do relatório.

/** Amostras da referência convergida do Cycles. */
export const AMOSTRAS_REFERENCIA = 512;

/** Pontos da curva, em ordem crescente. */
export const AMOSTRAS_CURVA = Object.freeze([8, 16, 32, 64, 128]);
