import type { Familia } from '../tipos.ts';
import type { Ponto2 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { CORPOS_ACESSORIOS } from './bicicletaAcessorios.ts';
import { DERIVADOS } from './bicicletaApoio.ts';
import { CORPOS_COMANDOS, SELIM_BICO, SELIM_FIM, SELIM_PLANTA } from './bicicletaComandos.ts';
import { CORPOS_QUADRO } from './bicicletaQuadro.ts';
import { CORPOS_RODAS } from './bicicletaRodas.ts';
import { CORPOS_TRANSMISSAO } from './bicicletaTransmissao.ts';
import { angulo, simNao } from './geradoresApoio.ts';
import { linha, retanguloSuave } from './moveisSimbolos.ts';
import { bloco, comprimento, enumerado, nova } from './novosApoio.ts';

/*
 * Bicicleta para garagem, bicicletário e fachada. Item comprado pronto, em pé. O quadro é marcado pela tabela de geometria, como
 * faz o fabricante; P dá o reach e A dá o stack (ver `DERIVADOS`), e a roda segue o
 * aro e o pneu, porque é redonda e não estica. Roda da frente em y = 0.
 *
 * MEDIDAS DE REFERÊNCIA (páginas lidas em 01/01/2027):
 *  - aro 29: tabela do Trek Marlin 5 2022, tamanho M (bikeinsights.com): stack 602, reach 418, direção 69,5° com tubo de 90, selim
 *    73° com tubo de 419, traseira 438, queda 58, avanço do garfo 42, entre-eixos 1100, pneu 29 × 2,35 (741 mm), comprimento 1841.
 *  - urbana aro 700: tabela do Marin Kentfield 1, tamanho M (marinbikes.com): stack 648,4, reach 400, 70° com tubo de 205, 73,5° com tubo
 *    de 462, traseira 450, queda 70, avanço 50, entre-eixos 1108, pneu 700 × 40, canote 27,2, mesa 45, pedivela 170, guidão de 680 (tamanho
 *    S) a 740, subida do guidão 30, recuo 12°, coroa 38 dentes, cassete de 7 pinhões 12 a 32.
 *  - infantil aro 20: tabela do Specialized Riprock 20 2022 (bikeinsights.com): stack 385, reach 295, 68° com tubo de 75, 73,55° com
 *    tubo de 290, traseira 350, queda 30, avanço 40, garfo 320, entre-eixos 830, pneu 406 × 60, mesa 35, pedivela 115, guidão 600.
 *  - cubos de 100 e 135 mm e flanges de 44 a 45 mm a 34 e 17,5 mm do centro (Shimano FH-RS505, kstoerz.com); haste de 32 mm e disco de
 *    160 mm (SR Suntour XCM32); selim 270 × 160 com trilho de 7 mm (Decathlon); bagageiro com tubo de 10 mm (Tubus); para-lama cerca de
 *    10 mm mais largo que o pneu (SKS). Vaga: 1,75 × 0,45 m (CET-SP) e 1,75 × 0,60 m (guia do Observatório da Bicicleta).
 * ESTIMATIVAS (conferir): a altura A (topo do guidão, somada a partir do stack), a altura do selim, o diâmetro dos tubos, a subida do
 * guidão da aro 29 e da infantil, o guidão de 720 da aro 29, a largura do aro, a forma do câmbio, das pinças, dos braços de V-brake e
 * do descanso, as medidas do tampo do bagageiro, e o V-brake na urbana e na infantil (nas tabelas lidas as duas têm freio a disco).
 */

const CORES_QUADRO: ReadonlyArray<readonly [string, string]> = [
  ['comp_pintura_preta', 'Preta'], ['comp_pintura_vermelha', 'Vermelha'], ['comp_pintura_azul', 'Azul'], ['comp_pintura_branca', 'Branca'],
  ['comp_pintura_prata', 'Prata'], ['comp_sage', 'Verde'],
];
const CORES_GARFO = CORES_QUADRO.filter(([id]) => ['comp_pintura_preta', 'comp_pintura_prata', 'comp_pintura_azul', 'comp_sage'].includes(id));
const CORES_PECA: ReadonlyArray<readonly [string, string]> = [['comp_preto_fosco', 'Preto'], ['comp_aluminio', 'Alumínio']];
const CORES_COURO: ReadonlyArray<readonly [string, string]> = [['comp_preto_fosco', 'Preto'], ['comp_tecido_couro', 'Marrom']];

// ───────────────────────── planta ─────────────────────────

/*
 * O desenho é feito só de traços que não se cruzam: o motor pinta todas as máscaras antes dos traços, então cada linha para onde a
 * peça de cima a esconde (a roda da frente no guidão, o quadro no bico do selim, a roda de trás na traseira do selim).
 */
const cobre = (pontos: Ponto2[]): Primitivo2D => ({ tipo: 'mascara', pontos, borda: false });
const contorno = (pontos: Ponto2[], fechada = true): Primitivo2D => ({ tipo: 'polilinha', pontos, fechada });
const MEIO_PNEU = 'pneu / 2';
/** Pneu visto de cima, da linha `corte` até a ponta: `s` = -1 na roda da frente, +1 na de trás. */
const ponta = (corte: string, y: string, s: 1 | -1): Primitivo2D[] => {
  const arco = [0, 20, 40, 60, 80, 90, 100, 120, 140, 160, 180].map((g): Ponto2 => [`L / 2 + ${MEIO_PNEU} * cos(${g})`, `${y} ${s > 0 ? '+' : '-'} (rp - ${MEIO_PNEU} + ${MEIO_PNEU} * sin(${g}))`]);
  return [
    contorno([[`L / 2 + ${MEIO_PNEU}`, corte], ...arco, [`L / 2 - ${MEIO_PNEU}`, corte]], false),
    linha('L / 2', corte, 'L / 2', `${y} ${s > 0 ? '+' : '-'} rp * 0.95`),
  ];
};
const FIM_MESA = 'yG + mesa * 0.9 + 22';
const meiaMesa = '21';
const meioQuadro = 'selimLarg * 0.13';
/** Guidão de uma manopla à outra, dobrado para trás nas pontas. */
const faixaGuidao = (e: number): Ponto2[] => {
  const c: ReadonlyArray<readonly [string, string]> = [['130', 'yG + (L / 2 - 225) * 0.14'], ['L / 2 - 95', 'yG'], ['L / 2 + 95', 'yG'], ['L - 130', 'yG + (L / 2 - 225) * 0.14']];
  return [...c.map(([x, y]): Ponto2 => [x, `${y} - ${e}`]), ...[...c].reverse().map(([x, y]): Ponto2 => [x, `${y} + ${e}`])];
};
const manopla = (esq: boolean): Ponto2[] => {
  const p = (d: number, s: number): Ponto2 => [esq ? `L - ${d}` : `${d}`, `yG + (L / 2 - 95 - ${d}) * 0.14 + ${s}`];
  return [p(3, -17), p(130, -17), p(130, 17), p(3, 17)];
};
const MESA_PLANTA = retanguloSuave(`L / 2 - ${meiaMesa}`, 'yG + 11', '42', 'mesa * 0.9 + 11', '8');
/** Pedivela e pedal de um lado: o direito (x menor) aponta para a frente. */
const ladoPedal = (s: 1 | -1): Primitivo2D[] => {
  const k = s > 0 ? '+' : '-';
  const y = `yMC ${k} pedivela`;
  return [
    contorno([[`L / 2 ${k} ${meioQuadro}`, 'yMC'], [`L / 2 ${k} 72`, 'yMC'], [`L / 2 ${k} 76`, y], [`L / 2 ${k} 92`, y]], false),
    contorno(retanguloSuave(s > 0 ? 'L / 2 + 92' : 'L / 2 - 176', `${y} - 44`, '84', '88', '10')),
  ];
};

const planta = (bagageiro: boolean): Simbolo2D => {
  const inicioTampo = `max(yT - 165, ${SELIM_FIM} + 8)`;
  const tampo = retanguloSuave('L / 2 - 66', inicioTampo, '132', `yT + 200 - ${inicioTampo}`, '30');
  return {
    id: bagageiro ? 'planta_bagageiro' : 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: bagageiro ? 'bagageiro' : '!bagageiro',
    primitivos: [
      ...['yE', 'yT'].map((y) => cobre(retanguloSuave(`L / 2 - ${MEIO_PNEU}`, `${y} - rp`, 'pneu', '2 * rp', MEIO_PNEU))),
      cobre(faixaGuidao(11)), cobre(manopla(false)), cobre(manopla(true)), cobre(SELIM_PLANTA), ...(bagageiro ? [cobre(tampo)] : []),
      ...ponta('yG - 11', 'yE', -1), contorno(faixaGuidao(11)), contorno(manopla(false)), contorno(manopla(true)), contorno(MESA_PLANTA),
      ...['-', '+'].map((k) => linha(`L / 2 ${k} ${meioQuadro}`, FIM_MESA, `L / 2 ${k} ${meioQuadro}`, SELIM_BICO)),
      ...ladoPedal(-1), ...ladoPedal(1), contorno(SELIM_PLANTA),
      ...(bagageiro
        ? [contorno(tampo), ...['- 31', '', '+ 31'].map((x) => linha(`L / 2 ${x}`, `${inicioTampo} + 4`, `L / 2 ${x}`, 'yT + 196')), ...ponta('yT + 200', 'yT', 1)]
        : ponta(SELIM_FIM, 'yT', 1)),
    ],
  };
};

const COMUM = { freio: 'vbrake', garfo: 'rigido', corCouro: 'comp_preto_fosco' } as const;

export const FAMILIA_BICICLETA: Familia = {
  ...nova({
    id: 'fam_bicicleta',
    nome: 'Bicicleta',
    categoria: 'equipamento',
    descricao: 'Bicicleta em pé para garagem, bicicletário e fachada: mountain bike aro 29 com suspensão e freio a disco, urbana aro 700 com para-lamas e bagageiro, e infantil aro 20. O comprimento e a altura saem da geometria do quadro e do aro; a largura é a do guidão.',
    conectores: [],
    parametros: [
      comprimento('L', 'Largura (guidão)', 720, 520, 800, 10),
      comprimento('P', 'Profundidade (comprimento)', 1841, 1250, 1950, 1),
      comprimento('A', 'Altura (topo do guidão)', 1033, 730, 1180, 1),
      enumerado('cor', 'Cor do quadro', 'comp_pintura_vermelha', CORES_QUADRO),
      enumerado('corGarfo', 'Cor do garfo', 'comp_pintura_preta', CORES_GARFO),
      enumerado('corMetal', 'Cor dos aros, do guidão e dos pedivelas', 'comp_preto_fosco', CORES_PECA),
      enumerado('corCouro', 'Cor do selim e das manoplas', 'comp_preto_fosco', CORES_COURO),
      enumerado('garfo', 'Garfo', 'suspensao', [['suspensao', 'Com suspensão'], ['rigido', 'Rígido']]),
      enumerado('freio', 'Freio', 'disco', [['disco', 'A disco'], ['vbrake', 'V-brake (sapata no aro)']]),
      simNao('paralamas', 'Para-lamas', false),
      simNao('bagageiro', 'Bagageiro', false),
      simNao('descanso', 'Descanso lateral', false),
      comprimento('aro', 'Aro: diâmetro de assento do pneu (ISO)', 622, 349, 622, 1),
      comprimento('pneu', 'Largura do pneu', 59.7, 32, 65, 1),
      angulo('angDir', 'Quadro: ângulo de direção', 69.5, 64, 74),
      comprimento('tuboDir', 'Quadro: tubo de direção', 90, 70, 230, 1),
      angulo('angSel', 'Quadro: ângulo do selim', 73, 70, 77),
      comprimento('tuboSelim', 'Quadro: tubo do selim', 419, 280, 500, 1),
      comprimento('traseira', 'Quadro: traseira (movimento central ao eixo)', 438, 350, 470, 1),
      comprimento('queda', 'Quadro: queda do movimento central', 58, 20, 80, 1),
      comprimento('altSelim', 'Altura do selim (do movimento central ao topo)', 690, 420, 780, 5),
      comprimento('mesa', 'Mesa: comprimento', 60, 35, 110, 5),
      ...DERIVADOS,
    ],
    pecas: [{ ...bloco('bicicleta', 'Bicicleta (comprada pronta)', '0', '0', '0', 'L', 'P', 'A', 'comp_pintura_preta'), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'mtb29', nome: 'Mountain bike aro 29', valores: {} },
      {
        id: 'urbana700', nome: 'Urbana aro 700 com para-lamas e bagageiro',
        valores: {
          ...COMUM, L: 680, cor: 'comp_sage', corGarfo: 'comp_sage', corMetal: 'comp_aluminio', corCouro: 'comp_tecido_couro',
          paralamas: true, bagageiro: true, descanso: true, pneu: 40, P: 1810, A: 1059, angDir: 70, tuboDir: 205, angSel: 73.5, tuboSelim: 462, traseira: 450, queda: 70,
          altSelim: 700, mesa: 45,
        },
      },
      {
        id: 'infantil20', nome: 'Infantil aro 20',
        valores: {
          ...COMUM, L: 600, cor: 'comp_pintura_azul', corGarfo: 'comp_pintura_azul', corMetal: 'comp_aluminio', descanso: true, aro: 406, pneu: 60, P: 1356, A: 756, angDir: 68, tuboDir: 75, angSel: 73.55,
          tuboSelim: 290, traseira: 350, queda: 30, altSelim: 460, mesa: 35,
        },
      },
    ],
    tipoPadrao: 'mtb29',
  }),
  corpos: [...CORPOS_RODAS, ...CORPOS_QUADRO, ...CORPOS_TRANSMISSAO, ...CORPOS_COMANDOS, ...CORPOS_ACESSORIOS],
  corposSubstituemPecas3d: true,
  verificacoes: [
    { id: 'reachCurto', severidade: 'aviso', condicao: 'reach < aro * 0.55 || reach > aro * 0.85', mensagem: 'Comprimento fora da proporção deste aro: o quadro ficaria com reach de {reach} mm.' },
    { id: 'stackBaixo', severidade: 'aviso', condicao: 'tE - tuboDir - 12 < rp + 15', mensagem: 'Altura baixa demais: a coroa do garfo encostaria no pneu.' },
    { id: 'selimBaixo', severidade: 'aviso', condicao: 'topoSelim < tuboSelim + 95', mensagem: 'O tubo do selim é comprido demais para esta altura de selim.' },
  ],
  simbolos: [planta(false), planta(true)],
  ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
};

/** Bicicletas (item comprado pronto). */
export const BICICLETAS: readonly Familia[] = [FAMILIA_BICICLETA];
