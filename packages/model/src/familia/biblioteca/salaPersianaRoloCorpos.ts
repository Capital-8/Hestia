import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { corpoLivre, FINO } from './eletroFormas.ts';

/*
 * Corpos da persiana rolô: tubo, rolo de tecido, suportes com tampa, pano, barra de alumínio, corrente com trava e bandô.
 * A PAREDE fica em y = 0 e a persiana em y de −P a 0. Parâmetros calculados usados aqui: zT (topo), zE e yE (eixo do tubo), dT
 * (tubo), dR (rolo agora), yP (plano do pano), zBar (embaixo da barra), dF (distância entre as folhas da dupla), zC (trava).
 */

type Extra = Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>>;
const FERRAGEM = 'acabFerragem';
const TECIDO = 'acab';
const ACO = 'comp_aco_galv';
/** Extrusão deitada ao longo de x: u do perfil vira y e v vira z. */
const AO_LONGO_X: Ponto3 = ['90', '0', '90'];
/** Extrusão da parede para a sala (−y). */
const PARA_SALA: Ponto3 = ['90', '0', '0'];
const LADOS: Extra = { espelho: { eixo: 'x', posicao: 'L / 2' } };
export const DUPLA = 'modelo == "dupla"';
const TELA = 'acab == "comp_tecido_voil"';
const CORRENTE = 'comando == "corrente"';
/** Folga do tecido de cada lado: 40 mm no total, por causa do comando e dos suportes. */
export const FOLGA = 20;
/** Altura da caixa do rolo (com ou sem bandô). */
export const CAIXA = 100;
/** Faixas da rolô dupla: uma fechada e uma translúcida por passo. */
const FAIXA = 75;
const PASSO = 125;
/** A faixa fechada passa 0,5 mm da tela de cada lado. */
const LARGA = `L - ${2 * FOLGA - 1}`;

const extrusao = (perfil: Perfil, comprimento: string, aresta?: string): FormaCorpo => ({ tipo: 'extrusao', perfil, comprimento, ...(aresta === undefined ? {} : { arredondarArestas: aresta }) });
const ret = (largura: string, altura: string, raioCanto: string): Perfil => ({ tipo: 'retangulo', largura, altura, raioCanto });
const redondo = (diametro: string, segmentos = '36'): Perfil => ({ tipo: 'circulo', diametro, segmentos });
const eixoX = (id: string, nome: string, perfil: Perfil, x: string, comprimento: string, y: string, z: string, material: string, extra: Extra = {}, aresta?: string): Corpo =>
  corpoLivre(id, nome, extrusao(perfil, comprimento, aresta), [x, y, z], material, AO_LONGO_X, extra);

/** Folha de tecido reta: de `z0` a `z1`, com a face da sala em `y`. */
const folha = (id: string, nome: string, y: string, z0: string, altura: string, esp: string, material: string, extra: Extra = {}, largura = `L - ${2 * FOLGA}`): Corpo =>
  corpoLivre(id, nome, extrusao({ tipo: 'retangulo', largura, altura }, esp), ['L / 2', y, `${z0} + (${altura}) / 2`], material, PARA_SALA, { papel: 'estofado', ...extra } as Extra);

/** Faixas fechadas de uma folha da dupla: contam da barra para cima, a partir de `z0`; a última é cortada no rolo. */
const faixas = (id: string, nome: string, y: string, z0: string): Corpo[] => {
  const n = `floor((zE - (${z0})) / ${PASSO})`;
  return [
    folha(id, nome, y, `${z0} + (i - 1) * ${PASSO}`, String(FAIXA), '1.4', TECIDO, { repetir: n, quando: `${DUPLA} && ${n} >= 1` }, LARGA),
    folha(`${id}Topo`, `${nome} (de cima)`, y, `${z0} + ${n} * ${PASSO}`, `min(${FAIXA}, zE - (${z0}) - ${n} * ${PASSO})`, '1.4', TECIDO, { quando: `${DUPLA} && zE - (${z0}) - ${n} * ${PASSO} > 2` }, LARGA),
  ];
};

const rolo = (): Corpo[] => [
  eixoX('tubo', 'Tubo de alumínio', redondo('dT'), '17', 'L - 34', 'yE', 'zE', 'comp_aluminio'),
  // Muitas voltas de tela solar ficam opacas: o rolo dela usa o algodão claro.
  eixoX('rolo', 'Tecido enrolado', redondo('dR', '48'), String(FOLGA), `L - ${2 * FOLGA}`, 'yE', 'zE', TECIDO, { quando: `!(${TELA})` }),
  eixoX('roloTela', 'Tela enrolada', redondo('dR', '48'), String(FOLGA), `L - ${2 * FOLGA}`, 'yE', 'zE', 'comp_tecido_algodao', { quando: TELA }),
  eixoX('ponteira', 'Ponteira do tubo', redondo('dT + 5'), '7', '10', 'yE', 'zE', FERRAGEM, LADOS, '1'),
];

const panos = (): Corpo[] => [
  folha('panoSimples', 'Pano da persiana', 'yP', 'zBar + 20', 'zE - zBar - 20', '1', TECIDO, { quando: `!(${DUPLA})` }),
  // A tela solar é mais fechada que o voil do catálogo: duas lâminas encostadas dão a trama.
  folha('panoTrama', 'Trama da tela solar', 'yP - 1.2', 'zBar + 20', 'zE - zBar - 20', '0.6', TECIDO, { quando: `!(${DUPLA}) && ${TELA}` }),
  folha('telaT', 'Folha de trás: tela', 'yP', 'zBar + 20', 'zE - zBar - 20', '0.8', 'comp_tecido_voil', { quando: DUPLA }),
  folha('telaF', 'Folha da frente: tela', 'yP - dF', 'zBar + 20', 'zE - zBar - 20', '0.8', 'comp_tecido_voil', { quando: DUPLA }),
  ...faixas('faixaT', 'Folha de trás: faixa fechada', 'yP + 0.3', 'zBar + 32'),
  ...faixas('faixaF', 'Folha da frente: faixa fechada', 'yP - dF + 0.3', `zBar + 32 + ${PASSO / 2} * (1 - faixas)`),
];

const barra = (): Corpo[] => [
  eixoX('barraTubo', 'Barra de alumínio do tecido', ret('bD', '30', 'bD / 2 - 0.5'), String(FOLGA), `L - ${2 * FOLGA}`, 'yB', 'zBar + 15', FERRAGEM),
  eixoX('barraTampa', 'Tampa da barra', ret('bD + 1', '31', 'bD / 2'), String(FOLGA - 3), '4', 'yB', 'zBar + 15', FERRAGEM, LADOS, '1'),
];

/** Suporte de aço com aba na parede ou no teto, tampa plástica por fora e dois parafusos. */
const suportes = (): Corpo[] => {
  const naParede: Extra = { ...LADOS, quando: 'fixacao == "parede"' };
  const noTeto: Extra = { ...LADOS, quando: 'fixacao == "teto"' };
  const meio = `zT - ${CAIXA / 2}`;
  const parafuso = (id: string, origem: Ponto3, rotacao: Ponto3, q: Extra): Corpo =>
    corpoLivre(id, 'Parafuso do suporte', extrusao(redondo('8', '16'), '2', '0.9'), origem, ACO, rotacao, { ...q, ...FINO, repetir: '2' });
  return [
    eixoX('tampa', 'Tampa do suporte', ret('P - 1', `${CAIXA} - 1`, '9'), '0', '5', '-P / 2', meio, FERRAGEM, LADOS, '1.5'),
    eixoX('suporteLado', 'Suporte de aço', ret('P - 8', `${CAIXA} - 8`, '4'), '5', '1.5', '-P / 2', meio, ACO, LADOS),
    corpoLivre('abaParede', 'Aba do suporte na parede', extrusao(ret('20', `${CAIXA} - 12`, '2'), '1.5'), ['16', '0', meio], ACO, PARA_SALA, naParede),
    parafuso('parafusoParede', ['18', '-1.5', `zT - 82 + 64 * (i - 1)`], PARA_SALA, naParede),
    corpoLivre('abaTeto', 'Aba do suporte no teto', extrusao(ret('20', 'P - 12', '2'), '1.5'), ['16', '-P / 2', 'zT - 1.5'], ACO, undefined, noTeto),
    parafuso('parafusoTeto', ['18', '-P * 0.28 - P * 0.44 * (i - 1)', 'zT - 3.4'], ['0', '0', '0'], noTeto),
  ];
};

/** Bandô de alumínio em L: testa de 100 mm com a quina de cima curva e aba que cobre o rolo. */
const bando = (): Corpo => {
  const arco: Ponto2[] = [0, 22.5, 45, 67.5, 90].map((a): Ponto2 => [`-P + 16 - 16 * sin(${a})`, `zT - 16 + 16 * cos(${a})`]);
  const dentro: Ponto2[] = [90, 67.5, 45, 22.5, 0].map((a): Ponto2 => [`-P + 16 - 14 * sin(${a})`, `zT - 16 + 14 * cos(${a})`]);
  return corpoLivre('bando', 'Bandô de alumínio', extrusao({
    tipo: 'poligono', pontos: [['-1', 'zT'], ...arco, ['-P', `zT - ${CAIXA}`], ['-P + 6', `zT - ${CAIXA}`], ['-P + 6', `zT - ${CAIXA} + 2`], ['-P + 2', `zT - ${CAIXA} + 2`], ...dentro, ['-1', 'zT - 2']],
  }, 'L - 10'), ['5', '0', '0'], FERRAGEM, AO_LONGO_X, { quando: 'bando' });
};

/** Corrente de bolinhas em laço fechado, esticada entre a roldana do comando e a trava presa na parede. */
const CONTAS = 48;
const comando = (): Corpo[] => {
  const q: Extra = { quando: CORRENTE };
  const conta: Ponto2[] = [['0', '0'], ...Array.from({ length: 2 * CONTAS + 1 }, (_, k): Ponto2 => [k % 2 ? '2.2' : '0.7', `cS * ${k} / ${2 * CONTAS}`]), ['0', 'cS']];
  const ramal = (id: string, nome: string, lado: string): Corpo =>
    corpoLivre(id, nome, { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos: conta }, angulo: '360', segmentos: '8' }, ['xC', `yE ${lado} rC`, 'zC + cS * (i - 1)'], 'acabCorrente', undefined, { ...q, repetir: 'nS' });
  const volta = (id: string, nome: string, z: string, s: 1 | -1): Corpo => corpoLivre(id, nome, {
    tipo: 'varredura', perfil: redondo('3.4', '8'),
    caminho: { suave: true, segmentosPorCurva: '3', pontos: [0, 45, 90, 135, 180].map((a): Ponto3 => ['xC', `yE - rC * cos(${a})`, `${z} + ${s} * rC * sin(${a})`]) },
  }, ['0', '0', '0'], 'acabCorrente', undefined, q);
  return [
    corpoLivre('roldana', 'Roldana do comando', extrusao(redondo('2 * rC - 4'), '9', '1.5'), ['xC - 4.5', 'yE', 'zE'], FERRAGEM, AO_LONGO_X, q),
    ramal('correnteF', 'Corrente de bolinhas (ramal da frente)', '-'),
    ramal('correnteT', 'Corrente de bolinhas (ramal de trás)', '+'),
    volta('correnteCima', 'Corrente na roldana', 'zE', 1),
    volta('correnteBaixo', 'Corrente na trava', 'zC', -1),
    // Trava de segurança: estica o laço e o prende à parede.
    corpoLivre('trava', 'Trava da corrente (tensionador)', extrusao(ret('14', '46', '6'), 'rC - yE + 6', '2'), ['xC', '0', 'zC - 4'], FERRAGEM, PARA_SALA, { ...q, quando: CORRENTE }),
    corpoLivre('travaBase', 'Base da trava na parede', extrusao(ret('24', '62', '7'), '4', '1.5'), ['xC', '0', 'zC - 4'], FERRAGEM, PARA_SALA, q),
    corpoLivre('travaParafuso', 'Parafuso da trava', extrusao(redondo('6', '12'), '1.6', '0.7'), ['xC', '-4', 'zC - 31 + 54 * (i - 1)'], ACO, PARA_SALA, { ...q, ...FINO, repetir: '2' }),
  ];
};

export const corposPersianaRolo = (): Corpo[] => [...rolo(), ...panos(), ...barra(), ...suportes(), bando(), ...comando()];
