/*
 * Fonte vetorial própria das placas: converte os traços dos glifos em polígonos e mede o avanço.
 * Sem nomes de normas ou de terceiros.
 */
import { circulo, traco } from './placaFaceGeom.ts';
import { ESPACO, ESPESSURA_FONTE, EXPANSOES, GLIFOS, H, normalizarTextoPlaca } from './placaFaceGlifos.ts';
import type { FormaFace, PontoFace } from './placaFaceTipos.ts';

export { ESPESSURA_FONTE, normalizarTextoPlaca, temGlifoPlaca } from './placaFaceGlifos.ts';

const FOLGA_ESQ: Record<string, number> = { I: 0.055, '1': 0.03, '.': 0.02, ',': 0.02, ':': 0.02, ';': 0.02, '!': 0.02, "'": 0.02, '"': 0.01 };
const FOLGA_DIR: Record<string, number> = { I: 0.055, '1': 0.03, L: 0.015, '.': 0.02, ',': 0.02, ':': 0.02, ';': 0.02, '!': 0.02, "'": 0.02, '"': 0.01 };

/** Uma linha de texto em unidades de fonte (altura de maiúscula = 1), com junções e pontas fechadas. */
export function formasDoTexto(texto: string, cor: string): FormaFace[] {
  const normalizado = normalizarTextoPlaca(texto).trim();
  const formas: FormaFace[] = [];
  let cursor = 0;
  let anterior: string | null = null;
  for (const original of normalizado) {
    const expandido = EXPANSOES[original] ?? original;
    for (const caractere of expandido) {
      if (caractere === ' ') {
        cursor += 0.28;
        anterior = ' ';
        continue;
      }
      const glifo = GLIFOS[caractere] ?? GLIFOS['?'];
      if (!glifo) continue;
      if (anterior !== null && anterior !== ' ') cursor += ESPACO + (FOLGA_DIR[anterior] ?? 0) + (FOLGA_ESQ[caractere] ?? 0);
      else if (anterior === ' ') cursor += FOLGA_ESQ[caractere] ?? 0;
      for (const tracoPontos of glifo.tracos) {
        if (tracoPontos.length === 0) continue;
        const deslocado = tracoPontos.map(([x, y]) => [x + cursor, y] as PontoFace);
        for (const forma of traco(deslocado, ESPESSURA_FONTE, cor, true)) formas.push(forma);
        // Pontas fechadas: o traço base não tem tampas, e sem elas as hastes do E, do D e do S abrem no fim.
        const primeiro = deslocado[0];
        const ultimo = deslocado[deslocado.length - 1];
        if (deslocado.length === 1 && primeiro) {
          formas.push(circulo(primeiro[0], primeiro[1], H, cor, 12));
        } else {
          if (primeiro) formas.push(circulo(primeiro[0], primeiro[1], H, cor, 12));
          if (ultimo) formas.push(circulo(ultimo[0], ultimo[1], H, cor, 12));
        }
      }
      cursor += glifo.largura;
      anterior = caractere;
    }
  }
  return formas;
}

/** Largura de uma linha em unidades de fonte (altura de maiúscula = 1), pelo mesmo avanço de `formasDoTexto`. */
export function larguraTextoPlaca(texto: string): number {
  const normalizado = normalizarTextoPlaca(texto).trim();
  let cursor = 0;
  let anterior: string | null = null;
  let largura = 0;
  for (const original of normalizado) {
    const expandido = EXPANSOES[original] ?? original;
    for (const caractere of expandido) {
      if (caractere === ' ') {
        cursor += 0.28;
        anterior = ' ';
        continue;
      }
      const glifo = GLIFOS[caractere] ?? GLIFOS['?'];
      if (!glifo) continue;
      if (anterior !== null && anterior !== ' ') cursor += ESPACO + (FOLGA_DIR[anterior] ?? 0) + (FOLGA_ESQ[caractere] ?? 0);
      else if (anterior === ' ') cursor += FOLGA_ESQ[caractere] ?? 0;
      cursor += glifo.largura;
      largura = cursor;
      anterior = caractere;
    }
  }
  return largura;
}

export function larguraGlifoPlaca(caractere: string): number | undefined {
  const c = caractere.normalize('NFC').toUpperCase();
  const glifo = GLIFOS[c];
  return glifo ? glifo.largura + ESPACO : undefined;
}

export { H as MEIA_ESPESSURA_FONTE };
