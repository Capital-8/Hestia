import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Símbolo de planta da moto vista de cima, só com o que aparece (sem linha escondida): pneu e para-lama da frente, farol, guidão com
 * manoplas e espelhos, tanque com a tampa, banco em dois níveis, rabeta, placa, pedaleiras e ponteira do escapamento. O contorno é
 * dado fixo em meia largura por posição; as pontas do guidão seguem L e a placa segue P.
 */

type P2 = [string, string];
type Meia = readonly (readonly [number, number | string])[];
const em = (x: number): string => `L / 2 + (${x})`;

/** Contorno simétrico a partir de [meia largura, y]. */
const silhueta = (pts: Meia): P2[] => [
  ...pts.map(([x, y]): P2 => [em(x), String(y)]),
  ...pts.slice().reverse().map(([x, y]): P2 => [em(-x), String(y)]),
];
/** Linha aberta que vai de um lado ao outro passando pela frente (os pontos começam atrás). */
const travessia = (pts: Meia): Primitivo2D => ({ tipo: 'polilinha', pontos: silhueta(pts) });
const fechada = (pontos: P2[]): Primitivo2D => ({ tipo: 'polilinha', pontos, fechada: true });
const dosDoisLados = (f: (s: 1 | -1) => Primitivo2D[]): Primitivo2D[] => [...f(1), ...f(-1)];
/** Distância do eixo até a ponta, do lado `s`, com `r` mm de recuo. */
const ponta = (s: 1 | -1, r: number): string => (s === 1 ? `L - ${r}` : String(r));

const CONTORNO = silhueta([
  [14, 3], [28, 12], [37, 34], [40, 84], [52, 96], [61, 140], [62, 352], [92, 362], [105, 400], [107, 450], [98, 520], [90, 588], [104, 600], [150, 660], [186, 750], [185, 850],
  [162, 950], [126, 1040], [112, 1100], [116, 1200], [133, 1300], [139, 1420], [140, 1560], [131, 1680], [108, 1790], [86, 1860], [72, 1892], [100, 'P - 126'], [100, 'P - 26'],
]);

const internos: Primitivo2D[] = [
  // Para-lama sobre o pneu e a frente do farol.
  travessia([[52, 96], [30, 84], [12, 80]]),
  travessia([[62, 352], [34, 346]]),
  travessia([[90, 588], [40, 596]]),
  // Tanque e tampa.
  fechada(silhueta([[40, 690], [88, 712], [130, 776], [147, 860], [141, 950], [120, 1030], [98, 1096], [60, 1112]])),
  { tipo: 'circulo', centro: ['L / 2', '850'], raio: '42' },
  // Banco em dois níveis e lanterna.
  fechada(silhueta([[60, 1120], [90, 1136], [104, 1200], [121, 1290], [126, 1400], [122, 1500], [110, 1620], [94, 1730], [66, 1790]])),
  travessia([[122, 1500], [60, 1516]]),
  travessia([[72, 1892], [40, 1900]]),
  // Ponteira do escapamento, do lado direito.
  fechada(retanguloSuave(em(-240), '1400', '92', '410', '24').map(([x, y]): P2 => [`min(${x}, L / 2 - 152)`, y])),
  ...dosDoisLados((s): Primitivo2D[] => [
    // Pedaleiras, guidão, manoplas e espelhos com a haste.
    { tipo: 'polilinha', pontos: [[em(116 * s), '1078'], [em(248 * s), '1078'], [em(248 * s), '1108'], [em(113 * s), '1108']] },
    { tipo: 'polilinha', pontos: [['L / 2', '624'], [em(76 * s), '626'], [em(164 * s), '672'], [ponta(s, 128), '726']] },
    { tipo: 'polilinha', pontos: [['L / 2', '648'], [em(70 * s), '650'], [em(158 * s), '696'], [ponta(s, 128), '750']] },
    fechada([[ponta(s, 128), '720'], [ponta(s, 5), '754'], [ponta(s, 3), '790'], [ponta(s, 128), '758']]),
    linha(ponta(s, 196), '704', ponta(s, 134), '692'),
    fechada(retanguloSuave(s === 1 ? 'L - 134' : '8', '676', '126', '30', '14')),
  ]),
];

export const simbolosMoto = (): Simbolo2D[] => [simboloPlantaMovel(CONTORNO, internos)];

// ───────── scooter ─────────

const CONTORNO_SCOOTER = silhueta([
  [16, 3], [34, 14], [50, 36], [62, 80], [66, 212], [86, 226], [140, 300], [186, 380], [206, 448], [190, 486], [188, 560], [178, 720], [164, 840], [160, 1060], [165, 1200],
  [162, 1340], [150, 1480], [130, 1610], [110, 1690], [90, 1744], [100, 'P - 76'], [100, 'P - 12'],
]);

const internosScooter: Primitivo2D[] = [
  // Para-lama, farol no bico do escudo e borda do painel interno.
  travessia([[62, 80], [36, 54], [14, 48]]),
  fechada(silhueta([[40, 232], [92, 262], [114, 312], [60, 290]])),
  travessia([[190, 486], [150, 520], [140, 560]]),
  // Carenagem do guidão e painel.
  fechada(silhueta([[50, 500], [92, 514], [132, 560], [144, 604], [134, 642], [104, 656]])),
  fechada(silhueta([[64, 600], [64, 644]])),
  // Piso com os frisos, banco em dois níveis e lanterna.
  ...[-92, 0, 92].map((x): Primitivo2D => fechada(retanguloSuave(em(x - 26), '690', '52', '126', '14'))),
  fechada(silhueta([[84, 834], [110, 850], [128, 910], [140, 1010], [141, 1110], [132, 1210], [120, 1350], [110, 1480], [92, 1590], [60, 1662]])),
  travessia([[121, 1340], [60, 1356]]),
  travessia([[106, 1700], [84, 1748], [40, 1760]]),
  // Ponteira do escapamento, do lado direito.
  { tipo: 'polilinha', pontos: [[em(-162), '1330'], [em(-226), '1338'], [em(-232), '1400'], [em(-230), '1650'], [em(-136), '1658']] },
  ...dosDoisLados((s): Primitivo2D[] => [
    linha(em(143 * s), '596', ponta(s, 124), '632'),
    linha(em(140 * s), '622', ponta(s, 124), '656'),
    fechada([[ponta(s, 124), '626'], [ponta(s, 5), '660'], [ponta(s, 3), '696'], [ponta(s, 124), '662']]),
    linha(ponta(s, 184), '606', ponta(s, 134), '592'),
    fechada(retanguloSuave(s === 1 ? 'L - 134' : '8', '576', '126', '30', '14')),
  ]),
];

export const simbolosScooter = (): Simbolo2D[] => [simboloPlantaMovel(CONTORNO_SCOOTER, internosScooter)];
