import type { Familia } from '../tipos.ts';
import type { Corpo, Perfil, Ponto2, SecaoForma } from '../tiposCorpo.ts';
import { corpo } from './mepCorposComum.ts';
import { bloco, comprimento, derivado, enumerado, nova } from './novosApoio.ts';

/*
 * Dispensador de sabonete líquido de parede, de plástico, com reservatório de 800 ml: base cinza parafusada na parede, tampa
 * abaulada com quinas marcadas, visor de nível em forma de folha e tecla de apertar embaixo.
 *
 * Referência: Premisse, Clean Velox (255 × 105 × 110 mm, ficha técnica do fabricante) e Premisse Invoq (240 × 120 × 117 mm,
 * ficha técnica), este só pelas medidas. A forma (curvas da tampa, tecla de 29 % da altura, visor) foi tirada da foto do Clean Velox e
 * é ESTIMATIVA. O bico do reservatório fica escondido atrás da tecla.
 *
 * Medidas em mm; a PAREDE fica em y = P e a base da peça em `hInst`.
 */

const COR = 'acab';
const BASE = 'comp_pvc_cinza';

/** Onde a tampa encosta na base (a partir da parede) e frente da tampa (a tecla passa 8 % da profundidade à frente). */
const Y_BASE = '(P * 0.84)';
const F_TAMPA = '(P * 0.76)';

/** Seção da tampa: fundo reto na base, lados, quina chanfrada e frente plana. `w` e `d` são frações da meia-largura e da frente. */
const secaoTampa = (w: number, d: number): Perfil => {
  const u = (k: number): string => `L * ${(0.5 * w * k).toFixed(4)}`; // units-ok: fração da medida
  const v = (k: number): string => `-${F_TAMPA} * ${(d * k).toFixed(4)}`; // units-ok: fração da medida
  const meio: Ponto2[] = [[u(1), '0'], [u(0.98), v(0.52)], [u(0.66), v(0.93)], [u(0.5), v(1)]];
  return { tipo: 'poligono', pontos: [...meio, ...[...meio].reverse().map(([a, b]): Ponto2 => [`-${a}`, b])], raioCanto: '3' };
};
const secoesTampa = (lista: ReadonlyArray<readonly [number, number, number]>): SecaoForma[] =>
  lista.map(([z, w, d]) => ({ perfil: secaoTampa(w, d), posicao: `A * ${z}` }));

/** Altura, largura e frente da tampa ao longo de z (frações). */
const TAMPA: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0.7, 0.74], [0.05, 0.8, 0.86], [0.14, 0.9, 0.95], [0.26, 0.965, 1], [0.42, 0.98, 1], [0.58, 0.965, 0.95], [0.72, 0.91, 0.86], [0.84, 0.83, 0.72], [0.91, 0.75, 0.57], [0.945, 0.68, 0.44],
];

/** Contorno da base vista de frente: altura e largura (frações). */
const BASE_Z: ReadonlyArray<readonly [number, number]> = [
  [0, 0.680], [0.02, 0.737], [0.04, 0.784], [0.065, 0.827], [0.09, 0.861], [0.12, 0.895], [0.16, 0.927], [0.2, 0.953], [0.25, 0.977], [0.31, 0.989], [0.38, 0.997], [0.45, 1.000], [0.52, 0.994], [0.59, 0.982], [0.66, 0.962], [0.72, 0.936], [0.77, 0.908], [0.82, 0.869], [0.865, 0.825], [0.9, 0.783], [0.93, 0.736], [0.95, 0.700], [0.965, 0.660],
];
const contornoBase = (): Ponto2[] => [...BASE_Z.map(([z, w]): Ponto2 => [`L * ${w / 2}`, `A * ${z}`]), ...[...BASE_Z].reverse().map(([z, w]): Ponto2 => [`-L * ${w / 2}`, `A * ${z}`])];

/** Folha do visor: dois arcos com as pontas em cima e embaixo. */
const folha = (w: string, h: string): Ponto2[] => {
  const lado = [-1, -0.8, -0.55, -0.28, 0, 0.28, 0.55, 0.8, 1].map((t): readonly [number, number] => [1 - t * t, t]);
  return [
    ...lado.map(([c, t]): Ponto2 => [`${w} * ${(0.5 * c).toFixed(4)}`, `${h} * ${(0.5 * t).toFixed(4)}`]), // units-ok: fração da medida
    ...lado.slice(1, -1).reverse().map(([c, t]): Ponto2 => [`-${w} * ${(0.5 * c).toFixed(4)}`, `${h} * ${(0.5 * t).toFixed(4)}`]), // units-ok: fração da medida
  ];
};

const secaoTecla = (z: string, w: string, d: string, recuo: string): SecaoForma => ({
  perfil: { tipo: 'retangulo', largura: w, altura: d, raioCanto: '3.5' }, posicao: z, desvio: ['0', `(${d}) / 2 + ${recuo}`],
});

const CORPOS: Corpo[] = [
  corpo('base', 'Base de parede', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: contornoBase() }, comprimento: 'P * 0.17', arredondarArestas: '2' }, ['L / 2', 'P', 'hInst + A * 0.03'], BASE, ['90', '0', '0']),
  corpo('tampa', 'Tampa do dispensador', 'tampa', { tipo: 'secoes', secoes: secoesTampa(TAMPA), arredondarFim: '4', arredondarInicio: '2' }, ['L / 2', Y_BASE, 'hInst + A * 0.04'], COR),
  corpo('visor', 'Visor de nível', 'visor', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: folha('(L * 0.085)', '(A * 0.16)') }, comprimento: '6', arredondarArestas: '0.4' }, ['L / 2', `${Y_BASE} - ${F_TAMPA} * 0.985 + 4.6`, 'hInst + A * 0.55'], 'comp_lcd', ['88', '0', '0']),
  corpo('tecla', 'Tecla', 'corpo', {
    tipo: 'secoes', arredondarInicio: '2', arredondarFim: '2', secoes: [
      secaoTecla('0', 'L * 0.44', 'P * 0.34', '3'), secaoTecla('A * 0.1', 'L * 0.47', 'P * 0.34', '0.8'), secaoTecla('A * 0.2', 'L * 0.5', 'P * 0.34', '0'), secaoTecla('A * 0.29', 'L * 0.52', 'P * 0.3', '1.5'),
    ],
  }, ['L / 2', '0.5', 'hInst'], COR),
  {
    ...corpo('cava', 'Cava para o dedo', 'generico', { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos: Array.from({ length: 13 }, (_, k): Ponto2 => {
      const a = -Math.PI / 2 + (Math.PI * k) / 12;
      return [`${Math.abs(26 * Math.cos(a)).toFixed(3)}`, `${(34 * Math.sin(a)).toFixed(3)}`]; // units-ok: perfil literal em mm
    }) }, angulo: '360', segmentos: '40' }, ['L / 2', '-20.5', 'hInst + A * 0.25'], COR, ['0', '0', '0'], true),
  },
  corpo('bico', 'Bico dosador', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '12', segmentos: '24' }, comprimento: 'A * 0.05', arredondarArestas: '1' }, ['L / 2', 'P * 0.5', 'hInst + A * 0.012'], 'comp_pvc_branco_fosco'),
];

export const FAMILIA_DISPENSER_SABONETE: Familia = {
  ...nova({
    id: 'fam_dispenser_sabonete',
    nome: 'Dispensador de sabonete líquido',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao: 'Dispensador plástico de parede para sabonete líquido ou álcool em gel, com reservatório de 800 ml, visor de nível e tecla. Vale para lavabo, banheiro, cozinha e áreas de uso coletivo. A parede fica em y = P; a altura de instalação é a da base da tecla.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 105, 90, 140, 1),
      comprimento('P', 'Profundidade', 110, 90, 130, 1),
      comprimento('A', 'Altura', 255, 200, 300, 5),
      comprimento('hInst', 'Altura de instalação', 1000, 700, 1400, 10),
      enumerado(COR, 'Cor', 'comp_branco', [['comp_branco', 'Branco'], ['comp_grafite', 'Preto'], ['comp_inox_escovado', 'Inox']]),
      derivado('volume', 'Reservatório (ml)', '800'),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'L', 'P', 'A', COR), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'd255', nome: 'Dispensador 800 ml (105 × 255)', valores: { L: 105, P: 110, A: 255 } },
      { id: 'd240', nome: 'Dispensador compacto 800 ml (120 × 240)', valores: { L: 120, P: 117, A: 240 } },
    ],
    tipoPadrao: 'd255',
    ifc: { classe: 'IFCFURNITURE' },
  }),
  corpos: CORPOS,
  corposSubstituemPecas3d: true,
  simbolos: [{
    id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
    primitivos: [
      { tipo: 'mascara', pontos: [['L * 0.24', '0.5'], ['L * 0.76', '0.5'], ['L * 0.76', 'P * 0.08'], ['L * 0.24', 'P * 0.08']], borda: true },
      { tipo: 'mascara', pontos: [['0', 'P'], ['0', Y_BASE], ['L * 0.01', 'P * 0.445'], ['L * 0.17', 'P * 0.133'], ['L * 0.25', 'P * 0.08'], ['L * 0.75', 'P * 0.08'], ['L * 0.83', 'P * 0.133'], ['L * 0.99', 'P * 0.445'], ['L', Y_BASE], ['L', 'P']], borda: true },
      { tipo: 'linha', de: ['0', Y_BASE], ate: ['L', Y_BASE] },
    ],
  }],
};

