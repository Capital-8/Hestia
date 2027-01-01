import { MADEIRA } from './geradoresApoio.ts';

/** Acabamentos do berço e da penteadeira: lacas e madeiras do catálogo (o valor é o id do material). */
export const ACABAMENTOS_QUARTO: ReadonlyArray<readonly [string, string]> = [
  ['comp_branco', 'Branco laqueado'], ['comp_offwhite', 'Off-white laqueado'], ['comp_sage', 'Verde sálvia laqueado'], ['comp_grafite', 'Grafite laqueado'],
  [MADEIRA, 'Madeira clara'], ['comp_freijo', 'Freijó'], ['comp_nogueira', 'Madeira escura'],
];
