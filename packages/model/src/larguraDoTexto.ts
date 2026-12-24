/**
 * Larguras da Helvetica padrão para ASCII (32 a 126); letras acentuadas usam a largura da letra base; o resto usa 556.
 * É a medida do texto no PDF e a do vão que a paginação do piso deixa para ele.
 */
const ASCII_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, // espaço ... /
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, // 0 ... 9
  278, 278, 584, 584, 584, 556, 1015, // : ... @
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, // A ... Z
  278, 278, 278, 469, 556, 333, // [ ... `
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, // a ... z
  334, 260, 334, 584, // { | } ~
];

/** Largura de um caractere em milésimos de em. */
export function charWidth(ch: string): number {
  const c = ch.codePointAt(0) ?? 0;
  if (c >= 32 && c <= 126) return ASCII_WIDTHS[c - 32]!;
  const base = ch.normalize('NFD').charAt(0);
  const b = base.codePointAt(0) ?? 0;
  if (b >= 32 && b <= 126) return ASCII_WIDTHS[b - 32]!;
  return 556;
}

/** Largura do texto em mm, para o tamanho `sizeMm` (altura do corpo, como no CAD). */
export function textWidthMm(text: string, sizeMm: number): number {
  let em = 0;
  for (const ch of text) em += charWidth(ch);
  return (em / 1000) * sizeMm;
}
