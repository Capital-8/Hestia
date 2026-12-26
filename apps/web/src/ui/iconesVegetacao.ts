/**
 * Ícones do painel Vegetação (aba Massa e terreno). Mesma linguagem de Icon.tsx: 32×32, sólidos cinza sombreados com
 * luz de cima-esquerda (s1 claro, s2 meio, s3 sombra) e laranja para a ação. Marcação estática deste arquivo.
 */
const p = (c: string, d: string, x = ''): string => `<path class="ic-${c}" d="${d}"${x ? ` ${x}` : ''}/>`;
const grupo = (t: string, inner: string): string => `<g transform="${t}">${inner}</g>`;

/** Muda pequena (copa e caule), com a base no ponto (0, 0): o que o pincel deixa pelo caminho. */
const MUDA =
  p('s3', 'M-1 0V-4H1V0Z') +
  p('s2', 'M0 -10C3 -10 5 -8 4.5 -6C4 -3.5 1.5 -3 0 -3.500C-1.5 -3 -4 -3.5 -4.5 -6C-5 -8 -3 -10 0 -10Z') +
  p('s1', 'M-0.5 -9C-2.5 -9 -3.5 -7.5 -3 -6C-2 -6.5 -0.5 -7 -0.5 -9Z');

/** Folha da trepadeira, com o cabinho no ponto (0, 0) e a ponta para a direita. */
const FOLHA = p('s3', 'M0 0C1 -3.5 4.5 -4 7 -1.500C5.5 2 2 2.5 0 0Z');

export const ICONES_VEGETACAO: Record<string, string> = {
  // Planta: UMA árvore (copa larga em volumes, tronco com forquilha) e o sinal laranja de inserir. Sem o chão do
  // componente de terreno, para os dois não se confundirem.
  planta:
    p('s2', 'M11 30L12.5 21L9 16H12L14 19L17 14L19.5 15.500L16.5 21L17.5 30Z') +
    p('s2', 'M8 20C4 21 1.5 17.5 3 14.500C0.5 11.5 3 7 7 7.500C7 3 13 0.5 16.5 3.500C20 1 26 3 25.5 7.500C30 8 31 13.5 28 15.500C29 19 25 22 21.5 20C19 23 13 22.5 12 19.500C11 20.5 9 21 8 20Z') +
    p('s1', 'M5 13.500C3.5 11.5 5 8.5 8.5 9C8.5 5 13 3 16 5.500C17 7.5 15 9 12.5 9C13 12.5 8.5 15 5 13.500Z') +
    p('s3', 'M28 15.500C29 19 25 22 21.5 20C19 23 13 22.5 12 19.500C16 19 17.5 17 18.5 15.500C22 17 26 14 25 11C28 11 30 13.5 28 15.500Z') +
    p('ac', 'M26 22V30M22 26H30'),
  // Pincel de plantas: o pincel inclinado, o rastro laranja da passada e as mudas que ele deixa.
  pincel:
    p('s1', 'M26 2L30 6L21 15L17 11Z') +
    p('s3', 'M30 6L31 7L22 16L21 15Z') +
    p('s3', 'M16 10L22 16L19.5 18.500L13.5 12.500Z') +
    p('s2', 'M13.5 12.500L19.5 18.500C17 22 11 22 6 20C10 18.5 9.5 15 13.5 12.500Z') +
    p('ac', 'M3 23C9 27 19 25 29 20') +
    grupo('translate(7 31)', MUDA) + grupo('translate(18 31.5)', MUDA) + grupo('translate(27 30)', MUDA),
  // Trepadeira: a parede em volume e o ramo que sobe por ela, com as folhas; a ponta laranja mostra o crescimento.
  trepadeira:
    p('s1', 'M3 5L8 2H29L24 5Z') +
    p('s2', 'M3 5H24V30H3Z') +
    p('s3', 'M24 5L29 2V27L24 30Z') +
    p('ac', 'M10 30C9 25 16 23 14 18C12 14 17 12 16 7') +
    grupo('translate(11.5 26) rotate(200)', FOLHA) + grupo('translate(13.5 22) rotate(-15)', FOLHA) +
    grupo('translate(13.5 17) rotate(195)', FOLHA) + grupo('translate(14.5 13) rotate(-30)', FOLHA) +
    grupo('translate(16 8) rotate(220)', FOLHA),
};
