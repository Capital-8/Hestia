import type { Familia } from '../tipos.ts';
import { apoioDeTras, FOLGA_TUBO, LUZ_REFORCO, LUZ_TUBO, RECUO_RODAPE, reforcoFrontal, suporteCentral, travessaDeParede, Y_TUBO } from './marcenariaClosetPecas.ts';
import { cabideiro, caixaDeGaveta, deitada, emPe, frenteComRecorte, fundo6, lateral } from './marcenariaKit.ts';
import { chapa, comprimento, derivado, inteiro, nova } from './novosApoio.ts';

/*
 * Closet aberto montado como na marcenaria: laterais até o piso, base sobre rodapé recuado com travessas sob as divisórias, fundo de
 * 6 mm entre as laterais (emendado atrás das divisórias), maleiro no alto, vãos de cabide alternados com vãos de prateleiras e um
 * gaveteiro no pé do primeiro vão de cabide. A FRENTE fica em y = 0. Medidas em mm.
 *
 * Com fonte: maleiro de 450, camisa e paletó de 900 a 1100, gaveta de camiseta de 180, fundo de 6 e tubo 2 cm atrás do meio (guia do
 * marceneiro Arauco); tubo de 30 × 15 até 1200 mm (Salice); corrediça de 46 × 12,7 (Hettich KA 4532).
 * Prática de marcenaria, ESTIMATIVA a validar com o marceneiro: rodapé de 70 recuado 40, reforço de 45 acima de 800 mm de luz,
 * travessa de parede de 70, prateleira móvel com 1 mm de folga por lado e 10 mm de recuo, chapa útil de 2730 × 1830.
 */

/** Faces de um vão `k` (1 a `vaos`): o último absorve a sobra da divisão em milímetros inteiros. */
const xVao = (k: string): string => `esp + (${k} - 1) * (wv + esp)`;
const luzVao = (k: string): string => `(${k} == vaos ? wU : wv)`;
/** Emenda no meio da divisória `k` (base, topo, rodapé e fundo encontram-se atrás ou acima dela). */
const xEmenda = (k: string): string => `${xVao(`(${k})`)} + wv + floor(esp / 2)`;

/** Base, topo e rodapé: um pano, ou dois emendados na divisória do meio quando a chapa de 2750 não dá. */
const PANO = { x: `i == 1 ? esp : ${xEmenda('dEm')}`, larg: `n == 1 ? wI : (i == 1 ? ${xEmenda('dEm')} - esp : L - esp - (${xEmenda('dEm')}))` };
const FUNDO_X = `i == 1 ? esp : ${xEmenda('(i - 1) * vaos / n')}`;
const FUNDO_ATE = `i == n ? L - esp : ${xEmenda('i * vaos / n')}`;

/** Prateleira `i`: vão de prateleiras `kp` (2 ou 4) e posição `jp` a partir de baixo. */
const bp = 'floor((i - 1) / prat)';
const kp = `(2 * ${bp} + 2)`;
const jp = `(i - ${bp} * prat)`;
const zPrateleira = `zB + (${bp} == 0 ? gBig : gP) + (${jp} - 1) * (gP + esp)`;

/** Gaveta `i`: coluna `cg` (0 ou 1) e posição a partir de baixo. */
const cg = 'floor((i - 1) / nG)';
const xGav = `esp + ${cg} * (wG + esp)`;
const luzGav = `(${cg} == 0 ? wG : wv - esp - wG)`;
const zGav = `zB + 3 + (i - 1 - ${cg} * nG) * (hG + 3)`;
const COM_GAVETA = 'gavetas > 0 && nG > 0';

export const FAMILIA_CLOSET_ABERTO: Familia = nova({
  id: 'fam_closet_aberto',
  nome: 'Closet aberto',
  categoria: 'marcenaria',
  descricao: 'Closet aberto sem portas: vãos de cabide alternados com vãos de prateleiras, maleiro no alto, gaveteiro no pé do primeiro vão de cabide, fundo de 6 mm e rodapé recuado. O outro vão de cabide fica livre para roupa longa.',
  parametros: [
    comprimento('L', 'Largura', 2400, 900, 3600),
    comprimento('A', 'Altura', 2400, 2000, 2700),
    comprimento('P', 'Profundidade', 550, 400, 650),
    inteiro('vaos', 'Número de vãos', 4, 2, 4),
    inteiro('prat', 'Prateleiras por vão de prateleiras', 4, 1, 6),
    comprimento('hCab', 'Altura do cabideiro', 1800, 1000, 2100),
    comprimento('rodape', 'Altura do rodapé', 70, 40, 150),
    inteiro('gavetas', 'Gavetas no primeiro vão de cabide', 3, 0, 3),
    chapa('corpo', 'Chapa do corpo', 'mdf18', ['mdf15', 'mdf18', 'mdf25']),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('wI', 'Largura interna', 'L - 2 * esp'),
    derivado('wv', 'Largura de cada vão', 'floor((L - (vaos + 1) * esp) / vaos)'),
    derivado('wU', 'Largura do último vão', 'wI - (vaos - 1) * (wv + esp)'),
    derivado('zB', 'Topo da base', 'rodape + esp'),
    derivado('hMal', 'Altura útil do maleiro', `clamp(A - 2 * esp - hCab - ${FOLGA_TUBO + 10}, 350, 450)`),
    derivado('zMal', 'Cota da prateleira do maleiro', 'A - 2 * esp - hMal'),
    derivado('zCab', 'Eixo do tubo do cabideiro', `min(hCab, zMal - ${FOLGA_TUBO})`),
    derivado('nRod', 'Vãos com cabideiro', 'ceil(vaos / 2)'),
    derivado('nPv', 'Vãos com prateleiras', 'floor(vaos / 2)'),
    derivado('gP', 'Luz entre prateleiras', 'floor((zMal - zB - prat * esp) / (prat + 1.35))'),
    derivado('gBig', 'Luz do nicho alto (botas e bolsas)', 'zMal - zB - prat * (esp + gP)'),
    derivado('hG', 'Altura da frente de gaveta', '180'),
    derivado('nG', 'Gavetas por coluna (deixa 900 mm livres sob o tubo)', 'max(0, min(gavetas, floor((zCab - 900 - zB - esp - 3) / (hG + 3))))'),
    derivado('nCol', 'Colunas de gaveta', `wv > ${LUZ_REFORCO} ? 2 : 1`),
    derivado('wG', 'Luz da coluna de gavetas', 'floor((wv - (nCol - 1) * esp) / nCol)'),
    derivado('zTg', 'Cota do tampo do gaveteiro', 'zB + 3 + nG * (hG + 3)'),
    derivado('pCx', 'Profundidade da caixa da gaveta', 'floor((P - 6 - 18 - 10) / 50) * 50'),
    derivado('nPano', 'Panos de base, topo e rodapé', 'wI > 2730 ? 2 : 1'),
    derivado('dEm', 'Divisória da emenda', 'ceil(vaos / 2)'),
    derivado('nFun', 'Panos do fundo', 'wI <= 1800 ? 1 : (vaos == 3 ? 3 : 2)'),
    derivado('nJun', 'Uniões de chapa fixa', '4 * vaos + 2 + (nG > 0 ? 2 * nCol : 0)'),
  ],
  pecas: [
    lateral('latE', 'Lateral esquerda', '0', '0', '0', 'P', 'A'),
    lateral('latD', 'Lateral direita', 'L - esp', '0', '0', 'P', 'A'),
    lateral('divisoria', 'Divisória', `${xVao('i')} + wv`, '0', 'zB', 'P - 6', 'A - esp - zB', { papel: 'divisoria', repetir: 'vaos - 1' }),
    deitada('base', 'Base', 'base', PANO.x, '0', 'rodape', PANO.larg, 'P - 6', { repetir: 'nPano' }),
    deitada('topo', 'Topo', 'topo', PANO.x, '0', 'A - esp', PANO.larg, 'P - 6', { repetir: 'nPano' }),
    fundo6('fundo', 'Fundo', FUNDO_X, 'P - 6', 'rodape', `(${FUNDO_ATE}) - (${FUNDO_X})`, 'A - rodape', { repetir: 'nFun' }),
    emPe('rodape_', 'Rodapé', 'travessa', PANO.x, RECUO_RODAPE, '0', PANO.larg, 'rodape', { repetir: 'nPano' }),
    apoioDeTras('rodapeTras', 'Apoio de trás da base', PANO.x, PANO.larg, { repetir: 'nPano' }),
    lateral('rodapeTrav', 'Travessa do rodapé', `${xVao('i')} + wv`, `${RECUO_RODAPE} + esp`, '0', `P - 6 - ${RECUO_RODAPE} - 2 * esp`, 'rodape', { papel: 'travessa', fita: {}, veio: 'a', repetir: 'vaos - 1' }),
    deitada('maleiro', 'Prateleira do maleiro', 'prateleira', xVao('i'), '0', 'zMal', luzVao('i'), 'P - 6', { repetir: 'vaos' }),
    reforcoFrontal('maleiroRef', 'Reforço da prateleira do maleiro', xVao('i'), '0', 'zMal', luzVao('i'), { repetir: 'vaos', quando: `wv > ${LUZ_REFORCO}` }),
    travessaDeParede('fixacao', 'Travessa de fixação na parede', xVao('i'), luzVao('i'), { repetir: 'vaos' }),
    ...cabideiro('cabideiro', 'Tubo do cabideiro', xVao('(2 * i - 1)'), Y_TUBO, 'zCab', luzVao('2 * i - 1'), { repetir: 'nRod' }),
    suporteCentral('cabideiroSupC', 'Tubo do cabideiro: suporte central', `${xVao('(2 * i - 1)')} + ${luzVao('2 * i - 1')} / 2`, 'zCab', 'zMal', { repetir: 'nRod', quando: `wv > ${LUZ_TUBO}` }),
    deitada('prateleira', 'Prateleira móvel', 'prateleira', `${xVao(kp)} + 1`, '10', zPrateleira, `${luzVao(kp)} - 2`, 'P - 16', { repetir: 'nPv * prat' }),
    reforcoFrontal('prateleiraRef', 'Reforço da prateleira móvel', `${xVao(kp)} + 1`, '10', zPrateleira, `${luzVao(kp)} - 2`, { repetir: 'nPv * prat', quando: `wv > ${LUZ_REFORCO}` }),
    deitada('gavTampo', 'Tampo do gaveteiro', 'prateleira', 'esp', '0', 'zTg', 'wv', 'P - 6', { quando: 'nG > 0' }),
    lateral('gavDivisoria', 'Divisória do gaveteiro', 'esp + wG', '0', 'zB', 'P - 6', 'zTg - zB', { papel: 'divisoria', quando: 'nG > 0 && nCol == 2' }),
    frenteComRecorte('gavFrente', 'Frente da gaveta', `${xGav} + 3`, '0', zGav, `${luzGav} - 6`, 'hG', 'min(140, wG / 3)', 26, { repetir: 'nG * nCol', quando: COM_GAVETA }),
    ...caixaDeGaveta({ id: 'gav', nome: 'Gaveta', x: xGav, vao: luzGav, y: 18, prof: 'pCx', z: `${zGav} + 6`, alt: 'hG - 40' }, { repetir: 'nG * nCol', quando: 'nG > 0' }),
  ],
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '2 * nJun' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '2 * nJun' },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: 'nPv * prat * 4' },
    { id: 'suporte_cabide', nome: 'Suporte de barra de cabide', quantidade: `nRod * (wv > ${LUZ_TUBO} ? 3 : 2)` },
    { id: 'corredica', nome: 'Corrediça telescópica (par)', quantidade: 'nG * nCol', quando: 'nG > 0' },
  ],
  tipos: [
    { id: 'closet240', nome: 'Closet 2,40 m (4 vãos)', valores: { L: 2400, vaos: 4 } },
    { id: 'closet180', nome: 'Closet 1,80 m (3 vãos)', valores: { L: 1800, vaos: 3 } },
    { id: 'closet120', nome: 'Closet 1,20 m (2 vãos)', valores: { L: 1200, vaos: 2, prat: 3 } },
  ],
  tipoPadrao: 'closet240',
});
