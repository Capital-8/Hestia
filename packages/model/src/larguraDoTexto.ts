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

/** Larguras da Helvetica em negrito, na mesma ordem (32 a 126). */
const BOLD_WIDTHS = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  333, 333, 584, 584, 584, 611, 975,
  722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
  333, 278, 333, 584, 556, 333,
  556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500,
  389, 280, 389, 584,
];

/** Largura de um caractere em milésimos de em. */
export function charWidth(ch: string, bold = false): number {
  const table = bold ? BOLD_WIDTHS : ASCII_WIDTHS;
  const c = ch.codePointAt(0) ?? 0;
  if (c >= 32 && c <= 126) return table[c - 32]!;
  const base = ch.normalize('NFD').charAt(0);
  const b = base.codePointAt(0) ?? 0;
  if (b >= 32 && b <= 126) return table[b - 32]!;
  return 556;
}

/** Largura do texto em mm, para o tamanho `sizeMm` (altura do corpo, como no CAD). */
export function textWidthMm(text: string, sizeMm: number, bold = false): number {
  let em = 0;
  for (const ch of text) em += charWidth(ch, bold);
  return (em / 1000) * sizeMm;
}
