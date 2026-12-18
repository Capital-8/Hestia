/*
 * Fonte vetorial própria das placas: converte os traços dos glifos em polígonos e mede o avanço.
 * Sem nomes de normas ou de terceiros.
 */
import { poligono } from './placaFaceGeom.ts';
import { ESPACO, EXPANSOES, GLIFOS, normalizarTextoPlaca } from './placaFaceGlifos.ts';
import type { FormaFace, PontoFace } from './placaFaceTipos.ts';

export { ESPESSURA_FONTE, normalizarTextoPlaca, temGlifoPlaca } from './placaFaceGlifos.ts';

/** Avanço do espaço entre palavras (bem maior que o espaço entre letras). */
const ESPACO_PALAVRA = 0.42;

const FOLGA_ESQ: Record<string, number> = { I: 0.055, '1': 0.03, '.': 0.02, ',': 0.02, ':': 0.02, ';': 0.02, '!': 0.02, "'": 0.02, '"': 0.01 };
const FOLGA_DIR: Record<string, number> = { I: 0.055, '1': 0.03, L: 0.015, '.': 0.02, ',': 0.02, ':': 0.02, ';': 0.02, '!': 0.02, "'": 0.02, '"': 0.01 };

/** Uma linha de texto em unidades de fonte (altura de maiúscula = 1). */
export function formasDoTexto(texto: string, cor: string): FormaFace[] {
  const normalizado = normalizarTextoPlaca(texto).trim();
  const formas: FormaFace[] = [];
  let cursor = 0;
  let anterior: string | null = null;
  for (const original of normalizado) {
    const expandido = EXPANSOES[original] ?? original;
    for (const caractere of expandido) {
      if (caractere === ' ') {
        cursor += ESPACO_PALAVRA;
        anterior = ' ';
        continue;
      }
      const glifo = GLIFOS[caractere] ?? GLIFOS['?'];
      if (!glifo) continue;
      if (anterior !== null && anterior !== ' ') cursor += ESPACO + (FOLGA_DIR[anterior] ?? 0) + (FOLGA_ESQ[caractere] ?? 0);
      else if (anterior === ' ') cursor += FOLGA_ESQ[caractere] ?? 0;
      for (const forma of glifo.formas) {
        const levar = (pts: PontoFace[]): PontoFace[] => pts.map(([x, y]) => [x + cursor, y] as PontoFace);
        formas.push(poligono(levar(forma.pontos), cor, forma.furos?.map(levar)));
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
        cursor += ESPACO_PALAVRA;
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

