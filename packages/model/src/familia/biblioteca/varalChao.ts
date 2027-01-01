import type { Familia } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { comForma, corpoLivre, CROMO, FINO, MEDIO } from './eletroFormas.ts';
import { linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, comprimento, derivado, enumerado, inteiro, nova } from './novosApoio.ts';
import { tuboReto, VARAL_CORES } from './varalApoio.ts';

/*
 * Varal de chão dobrável com abas, com a forma do Mor Slim: quadro de tubo de aço dobrado com seis varetas no comprido, dois pés em U
 * que se cruzam em X e duas abas em U que giram num parafuso da longarina e param apoiadas na travessa da ponta do quadro.
 *
 * De ficha de loja, com as abas abertas (comprimento × largura × altura): Mor Slim aço 1440 × 490 × 890, seis varetas no centro e quatro
 * em cada aba; Mor Slim alumínio 1430 × 490 × 900, três em cada aba; Mor 6005 aço 1520 × 560 × 940, seis e quatro. ESTIMATIVA, pelas
 * fotos: comprimento do quadro, bitolas (tubo de 16, vareta de 4,5), ponto do X, abertura dos pés, inclinação das abas (20°, a que
 * sai do apoio na travessa) e as peças plásticas. Medidas em mm.
 */

type Ex = string;
const D = 16;
const CX = 'L / 2';
const CY = 'P / 2';
/** Eixo do tubo do quadro. */
const ZQ = 'zQuadro';
/** Parafuso da aba, para dentro da ponta do quadro: a esta distância a aba a 20° passa rente por cima da travessa. */
const EIXO_ABA = 55;
const FECHADA = 'abas == "fechadas"';

/** Quadro: tubo dobrado em retângulo fechado, com as varetas soldadas nas travessas. */
function quadro(): Corpo[] {
  const x = `(C - ${D}) / 2`;
  const y = `(P - ${D}) / 2`;
  const pontos: Ponto3[] = [[`${CX} + ${x}`, `${CY} - (${y})`, ZQ], [`${CX} + ${x}`, `${CY} + ${y}`, ZQ], [`${CX} - ${x}`, `${CY} + ${y}`, ZQ], [`${CX} - ${x}`, `${CY} - (${y})`, ZQ]];
  return [
    corpoLivre('quadro', 'Quadro de tubo dobrado', { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: String(D), segmentos: '16' }, caminho: { fechado: true, pontos, raios: ['45', '45', '45', '45'], segmentosPorCurva: '6' } }, ['0', '0', '0'], 'estrutura'),
    tuboReto('varetaCentro', 'Varetas do quadro', 'x', `${CX} - C / 2 + 8`, `${CY} - P / 2 + P * i / (nCentro + 1)`, `${ZQ} + 3`, 'C - 16', '4.5', 'estrutura', { repetir: 'nCentro' }),
  ];
}

/** Pé em U: desce da ponta do quadro, cruza o outro e fecha no chão numa barra com duas sapatas. */
function pe(id: string, nome: string, lado: -1 | 1, recuo: number): Corpo[] {
  const topo: Ex = `${CX} + ${lado} * (C / 2 - 42)`;
  const chao: Ex = `${CX} - ${lado} * C * 0.25`;
  const y0 = String(recuo);
  const y1 = `P - ${recuo}`;
  const z = '10';
  return [
    corpoLivre(id, nome, {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: String(D), segmentos: '16' },
      caminho: { pontos: [[topo, y0, ZQ], [chao, y0, z], [chao, y1, z], [topo, y1, ZQ]], raios: ['45', '45'], segmentosPorCurva: '6' },
    }, ['0', '0', '0'], 'estrutura'),
    corpoLivre(`${id}Ponteira`, `${nome}: ponteira`, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '21', segmentos: '16' }, comprimento: '34', arredondarArestas: '3' },
      [`${topo} + ${lado} * 8 * cos(aPe)`, `i == 1 ? ${y0} : ${y1}`, `${ZQ} + 8 * sin(aPe)`], 'plastico', ['0', `180 + ${lado} * (90 - aPe)`, '0'], { ...MEDIO, repetir: '2' }),
    corpoLivre(`${id}Sapata`, `${nome}: sapata`, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '20', altura: '20', raioCanto: '6' }, comprimento: '24', arredondarArestas: '1.5' },
      [chao, `i == 1 ? P * 0.26 : P * 0.74 + 24`, z], 'plastico', ['90', '0', '0'], { ...MEDIO, repetir: '2' }),
  ];
}

/** Parafusos: os do X e os das abas, na longarina. */
function parafusos(): Corpo[] {
  const p = (id: string, nome: string, x: Ex, y: Ex, z: Ex, w: Ex): Corpo => corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '9', segmentos: '12' }, comprimento: w, arredondarArestas: '1' }, [x, y, z], CROMO, ['-90', '0', '0'], { ...FINO, repetir: '2' });
  // O X cruza onde as duas pernas passam pelo meio: do alto, a fração (C/2 − 42) da soma das duas meias aberturas.
  const zX = `10 + (${ZQ} - 10) * C * 0.25 / (C * 0.75 - 42)`;
  return [
    p('parafusoX', 'Parafuso do cruzamento dos pés', CX, 'i == 1 ? 15 : P - 53', zX, '38'),
    p('parafusoAbaE', 'Aba esquerda: parafuso', `${CX} - C / 2 + ${EIXO_ABA}`, 'i == 1 ? 0 : P - 30', ZQ, '30'),
    p('parafusoAbaD', 'Aba direita: parafuso', `${CX} + C / 2 - ${EIXO_ABA}`, 'i == 1 ? 0 : P - 30', ZQ, '30'),
  ];
}

/** Aba em U com as varetas. `lado` -1 = esquerda. Fechada, deita para dentro sobre o quadro. */
function aba(id: string, nome: string, lado: -1 | 1): Corpo[] {
  const eixo = `${CX} + ${lado} * (C / 2 - ${EIXO_ABA})`;
  const sobe = `(${FECHADA} ? 0 : 20)`;
  const s = `(${FECHADA} ? 0 - ${lado} : ${lado})`;
  const z0 = `${ZQ} + (${FECHADA} ? 18 : 0)`;
  const x = (t: Ex): Ex => `${eixo} + ${s} * (${t}) * cos(${sobe})`;
  const z = (t: Ex): Ex => `${z0} + (${t}) * sin(${sobe})`;
  const y0 = String(D * 1.5 + 1);
  const y1 = `P - ${D * 1.5 + 1}`;
  const ponta = 'lAba - 8';
  return [
    corpoLivre(id, nome, {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: String(D), segmentos: '16' },
      caminho: { pontos: [[x('-14'), y0, z('-14')], [x(ponta), y0, z(ponta)], [x(ponta), y1, z(ponta)], [x('-14'), y1, z('-14')]], raios: ['45', '45'], segmentosPorCurva: '6' },
    }, ['0', '0', '0'], 'estrutura'),
    ...([y0, y1] as const).map((y, k) => corpoLivre(`${id}Ponteira${k + 1}`, `${nome}: ponteira`, {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '19.5', segmentos: '16' }, caminho: { pontos: [[x('-17'), y, z('-17')], [x('14'), y, z('14')]] },
    }, ['0', '0', '0'], 'plastico', undefined, MEDIO)),
    corpoLivre(`${id}Varetas`, `${nome}: varetas`, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '4.5', segmentos: '10' }, comprimento: `P - ${D * 3 + 2}` },
      [x('75 + (lAba - 83) * i / (nAba + 1)'), y0, z('75 + (lAba - 83) * i / (nAba + 1)')], 'estrutura', ['-90', '0', '0'], { repetir: 'nAba' }),
  ];
}

/** Arame em ômega que trava os pés na travessa da ponta. */
const trava = (): Corpo => corpoLivre('trava', 'Arame de trava dos pés', {
  tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '6', segmentos: '10' },
  caminho: {
    pontos: ([['26', 0], ['P * 0.28', 0], ['P * 0.3', -12], ['P * 0.36', -12], ['P * 0.38', 0], ['P * 0.62', 0], ['P * 0.64', -12], ['P * 0.7', -12], ['P * 0.72', 0], ['P - 26', 0]] as const).map(([y, dx]): Ponto3 => [`${CX} - C / 2 + 42 + ${dx}`, y, ZQ]),
    raios: ['4', '4', '4', '4', '4', '4', '4', '4'], segmentosPorCurva: '3',
  },
}, ['0', '0', '0'], CROMO, undefined, MEDIO);

const corpos = (): Corpo[] => [
  ...quadro(), ...pe('peA', 'Pé em U, de fora', -1, D * 1.5 + 1), ...pe('peB', 'Pé em U, de dentro', 1, D * 2.5 + 3), trava(), ...parafusos(),
  ...aba('abaE', 'Aba esquerda', -1), ...aba('abaD', 'Aba direita', 1),
];

/** Planta: quadro com as varetas no comprido e as duas abas com as varetas atravessadas. */
function simbolos(): Simbolo2D[] {
  const xq = `${CX} - C / 2`;
  // Um traço por vareta até o máximo do parâmetro; os que passam do número escolhido caem sobre o último.
  const vareta = (k: number, n: string): Ex => `min(${k}, ${n}) / (${n} + 1)`;
  const centro = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => linha(`${xq} + 16`, `P * ${vareta(k, 'nCentro')}`, `${xq} + C - 16`, `P * ${vareta(k, 'nCentro')}`));
  // Aba em U: abre no quadro, para o traço dela não cruzar o dele. `s` aponta da ponta para o quadro.
  const abaP = (ponta: Ex, fim: Ex, s: 1 | -1): Primitivo2D[] => [
    { tipo: 'polilinha', pontos: [[fim, '9'], [`${ponta} + ${s} * 40`, '9'], [`${ponta} + ${s} * 12`, '21'], [ponta, '49'], [ponta, 'P - 49'], [`${ponta} + ${s} * 12`, 'P - 21'], [`${ponta} + ${s} * 40`, 'P - 9'], [fim, 'P - 9']] },
    ...[1, 2, 3, 4, 5, 6].map((k): Primitivo2D => {
      const xv = `${ponta} + ${s} * (8 + ((L - C) / 2 - 10) * ${vareta(k, 'nAba')})`;
      return linha(xv, '17', xv, 'P - 17');
    }),
  ];
  return [
    simboloPlantaMovel(retanguloSuave(xq, '0', 'C', 'P', '45'), [...centro, ...abaP('0', xq, 1), ...abaP('L', `${xq} + C`, -1)], 'abas == "abertas"'),
    { ...simboloPlantaMovel(retanguloSuave(xq, '0', 'C', 'P', '45'), centro, FECHADA), id: 'plantaFechado', nome: 'Planta, abas fechadas' },
  ];
}

export const FAMILIA_VARAL_CHAO: Familia = comForma(nova({
  id: 'fam_varal_chao',
  nome: 'Varal de chão com abas',
  categoria: 'mobiliario',
  descricao: 'Varal de chão dobrável: quadro de tubo com varetas, dois pés em U cruzados em X com sapatas e duas abas laterais, abertas ou recolhidas sobre o quadro. Nominal 1,44 × 0,49 × 0,89 m com as abas abertas.',
  parametros: [
    comprimento('L', 'Comprimento com as abas abertas', 1440, 1300, 1900, 10),
    comprimento('P', 'Largura', 490, 440, 620, 10),
    comprimento('A', 'Altura', 890, 800, 1100, 10),
    comprimento('C', 'Comprimento do quadro', 850, 760, 1000, 10),
    enumerado('abas', 'Abas', 'abertas', [['abertas', 'Abertas'], ['fechadas', 'Recolhidas sobre o quadro']]),
    inteiro('nCentro', 'Varetas do quadro', 6, 4, 8),
    inteiro('nAba', 'Varetas de cada aba', 4, 2, 6),
    enumerado('estrutura', 'Cor da estrutura', 'comp_branco', VARAL_CORES),
    enumerado('plastico', 'Cor das peças plásticas', 'comp_pvc_azul', [['comp_pvc_azul', 'Azul'], ['comp_pvc_cinza', 'Cinza'], ['comp_branco', 'Branco'], ['comp_grafite', 'Preto']]),
    derivado('lAba', 'Comprimento da aba', `((L - C) / 2 + ${EIXO_ABA}) / cos(20)`),
    derivado('zQuadro', 'Altura do quadro', `A - 5.26 - ((L - C) / 2 + ${EIXO_ABA}) * tan(20)`),
    derivado('aPe', 'Inclinação dos pés', 'atan2(zQuadro - 10, C * 0.75 - 42)'),
  ],
  pecas: [bloco('nominal', 'Caixa nominal', '0', '0', '0', 'L', 'P', 'A', 'mat_metal', { detalhe3d: ['grosso'] })],
  ferragens: [],
  tipos: [
    { id: 'slim', nome: 'Varal de chão em aço, estreito (1440 × 490 × 890)', valores: { L: 1440, P: 490, A: 890, C: 850, nCentro: 6, nAba: 4, estrutura: 'comp_branco' } },
    { id: 'slimAluminio', nome: 'Varal de chão em alumínio, estreito (1430 × 490 × 900)', valores: { L: 1430, P: 490, A: 900, C: 850, nCentro: 6, nAba: 3, estrutura: 'comp_aluminio' } },
    { id: 'largo', nome: 'Varal de chão em aço, largo (1520 × 560 × 940)', valores: { L: 1520, P: 560, A: 940, C: 900, nCentro: 6, nAba: 4, estrutura: 'comp_branco' } },
  ],
  tipoPadrao: 'slim',
}), corpos(), simbolos());
