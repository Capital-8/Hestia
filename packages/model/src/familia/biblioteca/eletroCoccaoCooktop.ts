import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { barra, bocaEmPlanta, botao, indiceDaBoca, queimador, torneado, type Boca } from './eletroCoccaoBoca.ts';
import { CINZA, corpoLivre, FERRO, FINO, FUME, gabinete, INOX, MEDIO, PRETO } from './eletroFormas.ts';
import { retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Cooktop a gás de vidro temperado: caixa de chapa embutida na bancada, vidro preto de 6 mm apoiado no tampo por uma fita de
 * vedação, bocas, trempes individuais e um botão por boca na frente. A altura A vai do fundo da caixa ao topo das trempes: o
 * vidro apoia em `max(6, A - 50)`, e a caixa abaixo dele entra no recorte da bancada. Medidas em mm.
 */

type Ex = string;
/** Face de baixo do vidro (cota de apoio no tampo) e face de cima. */
const ZV = 'max(6, A - 50)';
const ZT = `(${ZV} + 6)`;
/** Do vidro ao topo da trempe há 28 a 44 mm; a boca encolhe quando não há 36. */
const K = `min(1, (A - ${ZT} - 14) / 22)`;
/** Raio da trempe: o maior que não encosta na vizinha nem na faixa dos botões. */
const RT = 'min(104, L * 0.26 - 6, (P - 76) / 4 - 3)';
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

/** Trempe individual de ferro: aro baixo com sapatas e quatro dedos que sobem e apontam para o centro. */
function trempe(b: Boca): Corpo[] {
  const q = b.quando === undefined ? {} : { quando: b.quando };
  const quatro = { matriz: { tipo: 'circular' as const, quantidade: '4', eixo: 'z' as const, centro: [b.cx, b.cy, '0'] as Ponto3 } };
  const zt = 'A - 4';
  const x = (r: Ex): Ex => `${b.cx} + ${RT} - ${r}`;
  return [
    corpoLivre(`${b.id}Aro`, `${b.nome}: aro da trempe`, {
      tipo: 'revolucao', angulo: '360', segmentos: '40', afastamento: `${RT} - 12`, perfil: { tipo: 'retangulo', largura: '8', altura: '7', chanfroCanto: '2.2' },
    }, [b.cx, b.cy, `${ZT} + 6`], FERRO, undefined, q),
    { ...barra(`${b.id}Dedo`, `${b.nome}: dedo da trempe`, '8', [[x('8'), b.cy, `${ZT} + 5`], [x('5'), b.cy, zt], [`${b.cx} + 26`, b.cy, zt], [`${b.cx} + 18`, b.cy, `${zt} - 3`]], '7', q, false, true), ...quatro },
    { ...torneado(`${b.id}Sapata`, `${b.nome}: sapata de borracha`, [[0, 0], [5, 0], [5, 3], [0, 3]], [x('8'), b.cy, ZT], PRETO, { ...FINO, ...q }, '1', undefined, 10), ...quatro },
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
  ...BOCAS.flatMap((b, i) => {
    const q = b.quando === undefined ? {} : { quando: b.quando };
    return [
      ...botao(`botao${i + 1}`, `Botão ${i + 1}`, [xBotao(i + 1), '39', ZT], NORMAL, undefined, CINZA, { ...MEDIO, ...q }),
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
