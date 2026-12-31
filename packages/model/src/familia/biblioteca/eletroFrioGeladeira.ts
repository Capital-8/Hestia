import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { CINZA, corpoLivre, FERRO, FINO, frente, gabinete, GRAFITE, INOX, LED, MEDIO, moldura, peRegulavel, PRETO, VISOR } from './eletroFormas.ts';
import { barraVertical, carcaca, rasgosTras } from './eletroFrioApoio.ts';
import { areaSuave, linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Geladeira de 1 porta e duplex, montada como a real: carcaça de chapa com o nicho do compressor atrás, portas injetadas de 55 mm com
 * face abaulada, contraporta branca, gaxeta cinza, dobradiças à esquerda (as do alto com capa) e puxador à direita.
 * Profundidades (y, mm): puxador 0..14, porta 42..92, contraporta 91..99, gaxeta 98..108, carcaça 107..P-30, distância da parede até P.
 * De 1 porta: serpentina à vista atrás, como nos modelos de degelo manual. Duplex frost free: costas lisas e tampa do compressor.
 */

const UMA = 'portas == "uma"';
const DUAS = 'portas == "duas"';
const GALV = 'comp_aco_galv';
const CONTRAPORTA = 'comp_pvc_branco';
/** Topo da carcaça e das portas: a capa da dobradiça completa a altura A. */
const TOPO = 'A - 16';
/** Meia folga entre as duas portas. */
const FOLGA = 5;

/** Planta da meia porta: [fração da meia largura, desvio em x, y]. Face com 5 mm de flecha, quina de raio 12. */
const MEIA_PORTA: Array<[number, number, number]> = [
  [0.3, 0, 42.4], [0.6, 0, 43.8], [0.85, 0, 45.6], [1, -12, 47], [1, -7.4, 47.9], [1, -3.5, 50.5], [1, -0.9, 54.4], [1, 0, 59], [1, 0, 92],
];
const PLANTA_PORTA: Ponto2[] = [
  ['0', '42'],
  ...MEIA_PORTA.map(([f, d, y]): Ponto2 => [`L / 2 * ${f} + ${d}`, String(y)]),
  ...[...MEIA_PORTA].reverse().map(([f, d, y]): Ponto2 => [`-L / 2 * ${f} - ${d}`, String(y)]),
];

/** Porta completa de `z` até `z + h`: chapa abaulada, contraporta e gaxeta. */
function porta(id: string, nome: string, z: string, h: string, quando?: string): Corpo[] {
  const q = quando === undefined ? {} : { quando };
  return [
    corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: PLANTA_PORTA }, comprimento: h, arredondarArestas: '8' }, ['L / 2', '0', z], 'acab', undefined, q),
    frente(`${id}Contra`, `${nome}: contraporta`, '5', `${z} + 5`, 'L - 10', `${h} - 10`, '99', '8', '10', '1', CONTRAPORTA, { ...MEDIO, ...q }),
    moldura(`${id}Gaxeta`, `${nome}: gaxeta de borracha`, '9', `${z} + 9`, 'L - 18', `${h} - 18`, '24', '108', '10', '8', '2', CINZA, { ...MEDIO, ...q }),
  ];
}

/** Serpentina do condensador: 12 passadas horizontais em zigue-zague, soldadas aos arames verticais. */
const PASSADAS = Array.from({ length: 12 }, (_, k): Ponto3[] => {
  const z = `300 + (A - 420) * ${k} / 11`;
  const [a, b] = k % 2 === 0 ? ['70', 'L - 70'] : ['L - 70', '70'];
  return [[a!, 'P - 14', z], [b!, 'P - 14', z]];
}).flat();

const costas = (): Corpo[] => [
  frente('costas', 'Chapa das costas', '16', '244', 'L - 32', 'A - 276', 'P - 29', '4', '6', '1', GALV),
  corpoLivre('serpentina', 'Serpentina do condensador', {
    tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '6', segmentos: '8' },
    caminho: { pontos: PASSADAS, raios: PASSADAS.slice(2).map(() => '16'), segmentosPorCurva: '3' },
  }, ['0', '0', '0'], FERRO, undefined, { ...MEDIO, quando: UMA }),
  corpoLivre('arame', 'Arame do condensador', {
    tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '2.5', segmentos: '8' }, comprimento: 'A - 390',
  }, ['95 + (L - 190) * (i - 1) / 13', 'P - 10', '285'], FERRO, undefined, { ...FINO, repetir: '14', quando: UMA }),
  gabinete('suporteCond', 'Suporte do condensador', 'i == 1 ? 74 : L - 86', 'P - 30', '282', '12', '28', 'A - 384', '2', '0', FERRO, { ...FINO, repetir: '2', quando: UMA }),
  corpoLivre('compressor', 'Compressor', {
    tipo: 'revolucao', angulo: '360', segmentos: '28',
    perfil: { tipo: 'poligono', pontos: [['0', '0'], ['62', '0'], ['70', '8'], ['70', '74'], ['74', '76'], ['74', '82'], ['70', '84'], ['66', '116'], ['48', '136'], ['0', '144']] },
  }, ['L * 0.62', 'P - 112', '44'], FERRO, undefined, MEDIO),
  gabinete('baseCompressor', 'Base do compressor', '14', 'P - 206', '34', 'L - 28', '196', '11', '4', '1', GALV, MEDIO),
  frente('tampaCompressor', 'Tampa do compressor', '18', '50', 'L - 36', '186', 'P - 24', '4', '8', '1', GALV, { ...MEDIO, quando: DUAS }),
  rasgosTras('tampaRasgo', 'Rasgo da tampa do compressor', '40', 'L - 80', '85', '9', 4, 'P - 23.4', { quando: DUAS }),
  gabinete('afastador', 'Afastador da parede', 'i == 1 ? 60 : L - 100', 'P - 32', 'A - 90', '40', '32', '26', '6', '2', PRETO, { ...MEDIO, repetir: '2' }),
];

const dobradicas = (): Corpo[] => [
  gabinete('dobTopo', 'Capa da dobradiça do alto', '6', '58', 'A - 16.5', '48', '118', '16.5', '14', '6', CINZA, MEDIO),
  gabinete('dobMeio', 'Dobradiça do meio', '8', '58', 'A - fz - 2.5', '46', '60', '5', '6', '1', INOX, { ...MEDIO, quando: DUAS }),
  gabinete('dobBase', 'Dobradiça de baixo', '8', '58', '63', '46', '60', '5', '6', '1', INOX, MEDIO),
];

/** Painel eletrônico discreto na porta do freezer: vidro preto, visor, dígitos e três toques. */
const painel = (): Corpo[] => {
  const z = 'A - fz * 0.5';
  const q = { ...FINO, quando: DUAS };
  return [
    frente('painel', 'Painel eletrônico', 'L / 2 - 74', `${z} - 17`, '148', '34', '46', '4.8', '8', '0.8', GRAFITE, { ...MEDIO, quando: DUAS }),
    frente('painelVisor', 'Visor de temperatura', 'L / 2 - 62', `${z} - 10`, '44', '20', '42', '1.4', '3', '0', VISOR, q),
    moldura('painelDigito', 'Dígito', 'L / 2 - 66 + 14 * i', `${z} - 6`, '8', '12', '1.5', '41', '0.9', '1', '0', LED, { ...q, repetir: '2' }),
    frente('painelTecla', 'Toque', 'L / 2 - 16 + 22 * i', `${z} - 6`, '12', '12', '42', '1.3', '5', '0', CINZA, { ...q, repetir: '3' }),
  ];
};

export const corposGeladeira = (): Corpo[] => [
  // As duas laterais descem inteiras até embaixo; o miolo tem atrás o nicho de 210 × 212 mm do compressor.
  ...(['0', 'L - 14'] as const).map((x, k): Corpo => carcaca(k === 0 ? 'lateralE' : 'lateralD', k === 0 ? 'Lateral esquerda de chapa' : 'Lateral direita de chapa', x, '14', [
    ['107', '22'], ['P - 30', '22'], ['P - 30', TOPO], ['107', TOPO],
  ], '5', '5', 'acab')),
  carcaca('gabinete', 'Miolo do gabinete', '8', 'L - 16', [
    ['108', '23'], ['P - 212', '23'], ['P - 212', '232'], ['P - 31', '232'], ['P - 31', `${TOPO} - 1`], ['108', `${TOPO} - 1`],
  ], '4', '0', 'acab'),
  ...porta('folha', 'Porta', '72', 'A - 90', UMA),
  ...porta('folhaInferior', 'Porta do refrigerador', '72', `A - fz - ${72 + FOLGA}`, DUAS),
  ...porta('folhaFreezer', 'Porta do freezer', `A - fz + ${FOLGA}`, `fz - ${18 + FOLGA}`, DUAS),
  ...barraVertical('barra', 'Puxador', 'L - 52', 'A * 0.45', '460', '52', INOX, { quando: UMA }),
  ...barraVertical('barraInferior', 'Puxador do refrigerador', 'L - 52', 'A - fz - 530', '460', '52', INOX, { quando: DUAS }),
  ...barraVertical('barraFreezer', 'Puxador do freezer', 'L - 52', 'A - fz + 70', '250', '52', INOX, { quando: DUAS }),
  ...dobradicas(),
  ...painel(),
  frente('rodapeFundo', 'Fundo do rodapé', '4', '24', 'L - 8', '40', '108', '6', '2', '0', PRETO),
  moldura('rodape', 'Moldura da grelha do rodapé', '4', '18', 'L - 8', '46', '7', '103', '17', '4', '1', CINZA, MEDIO),
  frente('aleta', 'Aleta do rodapé', '9', '22 + 7.4 * i', 'L - 18', '3', '103', '14', '0', '0', CINZA, { ...MEDIO, repetir: '4' }),
  frente('travessa', 'Travessa da grelha', 'L * i / 5 - 4', '23', '8', '36', '103', '15', '0', '0', CINZA, { ...MEDIO, repetir: '4' }),
  peRegulavel('peE', 'Pé regulável esquerdo', '48', '150', '24', '36', PRETO),
  peRegulavel('peD', 'Pé regulável direito', 'L - 48', '150', '24', '36', PRETO),
  corpoLivre('rodizio', 'Rodízio traseiro', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '34', segmentos: '20' }, comprimento: '18', arredondarArestas: '2' },
    ['i == 1 ? 40 : L - 58', 'P - 60', '17'], PRETO, ['90', '0', '90'], { ...MEDIO, repetir: '2' }),
  ...costas(),
];

/** Planta: gabinete, porta com a face abaulada, puxador e as linhas da porta. O arco da porta sai da pegada, então não entra. */
export const simbolosGeladeira = (): Simbolo2D[] => [simboloPlantaMovel(retanguloSuave('0', '42', 'L', 'P - 42', '14'), [
  linha('0', '92', 'L', '92'),
  linha('0', '107', 'L', '107'),
  areaSuave('L - 64', '0', '24', '14', '6'),
  linha('L - 60', '14', 'L - 60', '42'),
  linha('L - 44', '14', 'L - 44', '42'),
])];
