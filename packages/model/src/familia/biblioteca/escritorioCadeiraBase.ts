import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import { ACO_PRETO, barra, corpo, CROMADO, PRETO, type ExtraCorpo } from './escritorioCadeiraApoio.ts';
import { cilindro } from './geradoresFormas.ts';

/*
 * Parte de baixo da cadeira: estrela de 5 patas, rodízios duplos de 55 mm com pino de 11 mm, coluna a gás de 50 mm com capa
 * telescópica de três estágios e mecanismo com alavancas e manopla. Nada aqui muda quando o assento sobe, menos o pistão.
 */

const CINCO: ExtraCorpo = { repetir: '5' };
/** Direção da pata `i` e para onde o rodízio dela está virado. */
const PATA = '(giroBase - 90 + 72 * (i - 1))';
const RODA = `(${PATA} + 75 * sin(137 * i + giroBase))`;
/** Distância da coluna ao pino do rodízio: a roda virada para fora encosta no círculo da base. */
const RP = '(dB / 2 - 46)';
const emPata = (r: string, z: string): Ponto3 => [`cx + ${r} * cos(${PATA})`, `yc + ${r} * sin(${PATA})`, z];
/** Ponto do rodízio: `a` mm do pino no sentido da roda e `b` mm para o lado. */
const emRodizio = (a: string, b: string, z: string): Ponto3 => [
  `cx + ${RP} * cos(${PATA}) + ${a} * cos(${RODA}) - (${b}) * sin(${RODA})`, `yc + ${RP} * sin(${PATA}) + ${a} * sin(${RODA}) + (${b}) * cos(${RODA})`, z];

function rodizios(): Corpo[] {
  const garfo: Array<[string, string]> = [];
  // Corpo semicircular entre as rodas, com o pescoço do pino.
  for (let k = 0; k <= 8; k++) garfo.push([`${(-18 + 25 * Math.cos((Math.PI * k) / 8)).toFixed(2)}`, `${(25 * Math.sin((Math.PI * k) / 8)).toFixed(2)}`]); // units-ok: perfil desenhado em mm
  garfo.push(['-43', '-6'], ['7', '-6']);
  const roda = (id: string, nome: string, b: string, giro: string): Corpo[] => [
    corpo(`roda${id}`, `Roda ${nome} do rodízio`, {
      tipo: 'revolucao', angulo: '360', segmentos: '20',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['23', '0'], ['23', '15'], ['20', '17'], ['17', '15.5'], ['8', '18'], ['0', '18.5']] },
    }, emRodizio('18', b, '27.5'), PRETO, [giro, '0', RODA], CINCO),
    corpo(`banda${id}`, `Banda de PU da roda ${nome}`, {
      tipo: 'revolucao', angulo: '360', segmentos: '20',
      perfil: { tipo: 'poligono', pontos: [['22.5', '0.5'], ['27.5', '1'], ['27.5', '14'], ['22.5', '15']] },
    }, emRodizio('18', b, '27.5'), 'acabRoda', [giro, '0', RODA], CINCO),
  ];
  return [
    corpo('pinoRodizio', 'Pino do rodízio (11 mm)', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '11', segmentos: '8' }, comprimento: '20' }, emPata(RP, '46'), CROMADO, undefined, CINCO),
    corpo('garfo', 'Corpo do rodízio', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: garfo }, comprimento: '12', arredondarArestas: '1.5' },
      emRodizio('0', '6', '27.5'), PRETO, ['90', '0', `${RODA} + 180`], CINCO),
    corpo('bucha', 'Pescoço do rodízio', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '20', segmentos: '14' }, comprimento: '14' }, emPata(RP, '44'), PRETO, undefined, CINCO),
    ...roda('A', 'de dentro', '5.5', '-90'),
    ...roda('B', 'de fora', '-5.5', '90'),
  ];
}

export function corposBase(): Corpo[] {
  return [
    corpo('pata', 'Pata da base', {
      tipo: 'transicao', comprimento: `${RP} - 20`, desvio: ['15', '0'],
      perfilA: { tipo: 'retangulo', largura: '44', altura: '54', raioCanto: '12' }, perfilB: { tipo: 'retangulo', largura: '24', altura: '30', raioCanto: '9' },
    }, emPata('20', '90'), 'acabBase', ['0', '90', PATA], CINCO),
    corpo('ponteira', 'Ponta da pata (bucha do pino)', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '35', segmentos: '16' }, comprimento: '29', arredondarArestas: '5' }, emPata(RP, '59'), 'acabBase', undefined, CINCO),
    corpo('cubo', 'Cubo da base', {
      tipo: 'revolucao', angulo: '360', segmentos: '40',
      perfil: { tipo: 'poligono', pontos: [['0', '62'], ['40', '62'], ['46', '68'], ['46', '100'], ['42', '110'], ['33', '116'], ['0', '116']] },
    }, ['cx', 'yc', '0'], 'acabBase'),
    ...rodizios(),
  ];
}

export function corposColuna(): Corpo[] {
  const com: ExtraCorpo = { quando: 'capaCol' };
  const sem: ExtraCorpo = { quando: '!capaCol' };
  return [
    cilindro('tuboColuna', 'Tubo da coluna a gás (50 mm)', 'cx', 'yc', '100', '50', '184', '2', ACO_PRETO, sem),
    cilindro('anelColuna', 'Anel do tubo', 'cx', 'yc', '280', '44', '8', '2', PRETO, sem),
    cilindro('pistao', 'Pistão cromado', 'cx', 'yc', '270', '28', 'zM - 268', '0', CROMADO),
    cilindro('capa1', 'Capa telescópica: estágio de baixo', 'cx', 'yc', '110', '66', 'hCapa', '2', PRETO, com),
    cilindro('capa2', 'Capa telescópica: estágio do meio', 'cx', 'yc', '(110 + zM) / 2 - hCapa / 2', '61', 'hCapa', '2', PRETO, com),
    cilindro('capa3', 'Capa telescópica: estágio de cima', 'cx', 'yc', 'zM - hCapa', '56', 'hCapa', '2', PRETO, com),
  ];
}

export function corposMecanismo(): Corpo[] {
  return [
    corpo('mecanismo', 'Carcaça do mecanismo', {
      tipo: 'transicao', comprimento: '46',
      perfilA: { tipo: 'retangulo', largura: '120', altura: '170', raioCanto: '24' }, perfilB: { tipo: 'retangulo', largura: '168', altura: '228', raioCanto: '18' },
    }, ['cx', 'yc', 'zM'], PRETO),
    corpo('bucha2', 'Encaixe cônico da coluna', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '64', segmentos: '28' }, comprimento: '16', arredondarArestas: '3' }, ['cx', 'yc', 'zM - 10'], PRETO),
    corpo('manopla', 'Manopla da tensão', {
      tipo: 'revolucao', angulo: '360', segmentos: '20',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['9', '0'], ['9', '18'], ['20', '20'], ['23', '24'], ['23', '44'], ['19', '49'], ['0', '50']] },
    }, ['cx', 'yc - 92', 'zM + 22'], PRETO, ['90', '0', '0']),
    barra('hasteAlavanca', 'Haste da alavanca do gás', { tipo: 'circulo', diametro: '9', segmentos: '12' },
      [['cx + 60', 'yc - 52', 'zM + 30'], ['cx + 120', 'yc - 52', 'zM + 30'], ['cx + lA / 2 - 45', 'yc - 58', 'zM + 18']], ['20'], ACO_PRETO),
    barra('pegaAlavanca', 'Pega da alavanca do gás', { tipo: 'retangulo', largura: '30', altura: '9', raioCanto: '4' },
      [['cx + lA / 2 - 75', 'yc - 56', 'zM + 21'], ['cx + lA / 2 - 40', 'yc - 58', 'zM + 18'], ['cx + lA / 2 - 4', 'yc - 60', 'zM + 17']], ['30'], PRETO),
    barra('hasteTrava', 'Haste da trava da inclinação', { tipo: 'circulo', diametro: '9', segmentos: '12' },
      [['cx - 60', 'yc - 40', 'zM + 30'], ['cx - 120', 'yc - 40', 'zM + 30'], ['cx - lA / 2 + 70', 'yc - 44', 'zM + 20']], ['20'], ACO_PRETO),
    barra('pegaTrava', 'Pega da trava da inclinação', { tipo: 'retangulo', largura: '28', altura: '9', raioCanto: '4' },
      [['cx - lA / 2 + 98', 'yc - 43', 'zM + 22'], ['cx - lA / 2 + 64', 'yc - 44', 'zM + 19'], ['cx - lA / 2 + 32', 'yc - 46', 'zM + 18']], ['30'], PRETO),
  ];
}
