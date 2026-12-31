import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { barra, bocaEmPlanta, botao, indiceDaBoca, queimador, torneado, type Boca } from './eletroCoccaoBoca.ts';
import { CINZA, corpoLivre, FERRO, FINO, FUME, gabinete, GRAFITE, INOX, MEDIO, PRETO } from './eletroFormas.ts';
import { retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Cooktop a gás de vidro temperado: caixa de chapa embutida na bancada, vidro preto de 6 mm apoiado no tampo por uma fita de
 * vedação, bocas, trempes de ferro fundido e um botão por boca na frente. Aparência: Bosch PNP6B6B90 (590 × 520). A altura A vai do fundo da caixa ao topo das trempes: o
 * vidro apoia em `max(6, A - 50)`, e a caixa abaixo dele entra no recorte da bancada. Medidas em mm.
 */

type Ex = string;
/** Face de baixo do vidro (cota de apoio no tampo) e face de cima. */
const ZV = 'max(6, A - 50)';
const ZT = `(${ZV} + 6)`;
/** Do vidro ao topo da trempe há 28 a 44 mm; a boca encolhe quando não há 36. */
const K = `min(1, (A - ${ZT} - 14) / 22)`;
/** Meia largura e meia profundidade da trempe de uma boca: as da frente e de trás encostam e leem como uma grade só. */
const RX = 'min(118, L * 0.26 - 8)';
const RY = '((P - 76) / 4 - 0.6)';
const colunas = 'L * 0.26';
const DIR = 'L * 0.74';
const fila = (f: number): Ex => `66 + (P - 76) * ${f}`;

/** Lugar de cada boca: 2 em coluna (peça estreita) ou lado a lado, 3 em triângulo, 4 em quadro. */
const CX: Ex[] = [
  `bocas == 3 ? L / 2 : (bocas == 2 && L < 450 ? L / 2 : ${colunas})`,
  `bocas == 3 ? ${colunas} : (bocas == 2 && L < 450 ? L / 2 : ${DIR})`,
  `bocas == 3 ? ${DIR} : ${colunas}`,
  DIR,
];
const CY: Ex[] = [
  `bocas == 2 && L >= 450 ? ${fila(0.5)} : ${fila(0.25)}`,
  `bocas == 2 && L >= 450 ? ${fila(0.5)} : (bocas == 4 ? ${fila(0.25)} : ${fila(0.75)})`,
  fila(0.75),
  fila(0.75),
];
const BOCAS: Boca[] = CX.map((cx, i) => ({
  id: `boca${i + 1}`, nome: `Boca ${i + 1} (${i === 0 ? 'rápida' : 'semirrápida'})`, cx: `(${cx})`, cy: `(${CY[i]!})`, rapida: i === 0, ...(i < 2 ? {} : { quando: `bocas >= ${i + 1}` }),
}));

/** Trempe de ferro fundido de uma boca: quadro de barra, quatro dedos que apontam para o centro e pés nos cantos. */
function trempe(b: Boca): Corpo[] {
  const q = b.quando === undefined ? {} : { quando: b.quando };
  const zt = 'A - 4';
  const [x0, x1, y0, y1] = [`${b.cx} - ${RX} + 4`, `${b.cx} + ${RX} - 4`, `${b.cy} - ${RY} + 4`, `${b.cy} + ${RY} - 4`];
  const r = b.rapida ? 30 : 22;
  const dedo = (n: number, de: Ponto3, ate: Ponto3): Corpo => barra(`${b.id}Dedo${n}`, `${b.nome}: dedo da trempe`, '8', [de, ate], '0', q, false, true);
  return [
    barra(`${b.id}Quadro`, `${b.nome}: quadro da trempe`, '8', [[x0, y0, zt], [x1, y0, zt], [x1, y1, zt], [x0, y1, zt]], '8', q, true, true),
    dedo(1, [x0, b.cy, zt], [`${b.cx} - ${r}`, b.cy, zt]),
    dedo(2, [x1, b.cy, zt], [`${b.cx} + ${r}`, b.cy, zt]),
    dedo(3, [b.cx, y0, zt], [b.cx, `${b.cy} - ${r}`, zt]),
    dedo(4, [b.cx, y1, zt], [b.cx, `${b.cy} + ${r}`, zt]),
    ...([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const).flatMap(([x, y], k) => [
      gabinete(`${b.id}Pe${k}`, `${b.nome}: pé da trempe`, `${x} - 4`, `${y} - 4`, `${ZT} + 3`, '8', '8', `A - 6 - ${ZT}`, '2', '0', FERRO, q),
      torneado(`${b.id}Sapata${k}`, `${b.nome}: sapata de borracha`, [[0, 0], [5, 0], [5, 3], [0, 3]], [x, y, ZT], PRETO, { ...FINO, ...q }, '1', undefined, 10),
    ]),
  ];
}

/** Grade estreita do meio, entre as trempes da esquerda e da direita (só com 4 bocas e quando há vão). */
function gradeDoMeio(): Corpo[] {
  const q = { quando: `bocas == 4 && L * 0.48 - 2 * ${RX} > 36` };
  const zt = 'A - 4';
  const [x0, x1] = [`${colunas} + ${RX} + 5`, `${DIR} - ${RX} - 5`];
  const [y0, y1] = ['66 + 4.6', 'P - 10 - 4.6'];
  return [
    barra('meioQuadro', 'Grade do meio: quadro', '8', [[x0, y0, zt], [x1, y0, zt], [x1, y1, zt], [x0, y1, zt]], '6', q, true, true),
    ...[0.25, 0.5, 0.75].map((f, k) => barra(`meioTravessa${k}`, 'Grade do meio: travessa', '8', [[x0, fila(f), zt], [x1, fila(f), zt]], '0', q, false, true)),
  ];
}

const xBotao = (i: number): Ex => `L / 2 + (${i} - (bocas + 1) / 2) * min(64, L * 0.2)`;
const NORMAL = [0, 1] as const;
/** Boca do quadro impresso (0 e 1 na frente, 2 e 3 atrás) que o botão comanda. */
const ATIVA = [0, 1, 2, 3];

export const corposCooktop = (): Corpo[] => [
  gabinete('caixaChapa', 'Caixa inferior de chapa', '20', '20', '0', 'L - 40', 'P - 40', `${ZV} - 0.5`, '10', '1.5', INOX),
  corpoLivre('vedacao', 'Fita de vedação', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L - 8', altura: 'P - 8', espessura: '10', raioCanto: '8' }, comprimento: '1.5' }, ['L / 2', 'P / 2', `${ZV} - 1`], PRETO),
  // Vidro: a lâmina fumê envolve o esmalte preto e deixa a aresta polida transparente.
  gabinete('vidroTemperado', 'Vidro temperado', '0', '0', ZV, 'L', 'P', '6', '14', '1.6', FUME),
  gabinete('vidroEsmalte', 'Esmalte preto do vidro', '3', '3', `${ZV} + 0.6`, 'L - 6', 'P - 6', '4.6', '11', '0', PRETO),
  ...BOCAS.flatMap((b) => [...queimador(b, `${ZT} - 0.3`, K, true), ...trempe(b)]),
  ...gradeDoMeio(),
  ...BOCAS.flatMap((b, i) => {
    const q = b.quando === undefined ? {} : { quando: b.quando };
    return [
      ...botao(`botao${i + 1}`, `Botão ${i + 1}`, [xBotao(i + 1), '39', ZT], NORMAL, undefined, PRETO, { ...MEDIO, ...q }).map((c) => (c.material === GRAFITE ? { ...c, material: INOX } : c)),
      ...indiceDaBoca(`botao${i + 1}Indice`, `Botão ${i + 1}`, [xBotao(i + 1), '10', ZT], NORMAL, undefined, ATIVA[i]!, CINZA, { quando: `bocas == 4` }),
    ];
  }),
];

export const simbolosCooktop = (): Simbolo2D[] => [2, 3, 4].map((n) => ({
  ...simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '14'), [
    ...BOCAS.slice(0, n).flatMap((b) => bocaEmPlanta(b.cx, b.cy, b.rapida)),
    ...BOCAS.slice(0, n).map((_, i): Primitivo2D => ({ tipo: 'circulo', centro: [xBotao(i + 1), '39'], raio: '16' })),
  ], `bocas == ${n}`),
  id: `planta${n}`,
}));
