import type { Familia } from '../tipos.ts';
import { comCorposNo3d, MADEIRA, opcao, OPCOES_ESTRUTURA } from './geradoresApoio.ts';
import { pernaQuadrada } from './geradoresFormas.ts';
import { MAD_BASE } from './mesasBases.ts';
import { corposDoTampo, parametroAcabTampo } from './mesasTampo.ts';
import {
  canalDoFundo, DA_FRENTE, DO_CORPO, painel, parametroAcabCorpo, parametroAcabPorta, parametroAcabPuxador, puxadorBarra, type Acabada,
} from './moveisChapa.ts';
import { corposDe, madeira, pecasDe, veioEmPe, type PecaDeMadeira } from './moveisMadeira.ts';
import { linha, simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, chapa, chapaZ, comprimento, derivado, enumerado, FITA_PVC, inteiro, MATERIAL_TAMPO, nova, TIPOS_TAMPO } from './novosApoio.ts';

/*
 * Aparador da Biblioteca, montado como na marcenaria: caixa de chapa com fundo em canal e divisões, portas sobrepostas com
 * frestas de 3 mm, prateleira em cada vão parando antes das portas, tudo parafusado sobre um quadro de barras com pés
 * afunilados. O tampo passa da caixa e protege os puxadores. Medidas em mm; as internas são estimativas do Hestia.
 */

const M = MAD_BASE;
const FUNDO: Acabada = { corte: 'mat_fundo', visual: 'comp_fundo' };
const EM_PE = { veio: 'b' as const, emPe: true };
/** Largura interna da caixa e topo dela. */
const LI = 'L - 2 * xC - 2 * esp';
const Z1 = 'hPe + hC';
/** Prateleira e divisões acabam na face do fundo. */
const Y_FUNDO = 'yT - 16';

const lateral = (id: string, nome: string, x: string, face: 'a' | 'b'): PecaDeMadeira =>
  painel(id, nome, 'x', [x, 'yC', 'hPe'], ['esp', 'yT - yC', 'hC'], DO_CORPO, {
    papel: 'lateral', ...EM_PE, fita: { o: FITA_PVC }, usinagens: canalDoFundo(face, 'yT - 17 - yC', '0', '7', 'hC'),
  });

const caixa: PecaDeMadeira[] = [
  lateral('latE', 'Lateral esquerda', 'xC', 'b'),
  lateral('latD', 'Lateral direita', 'L - xC - esp', 'a'),
  painel('base', 'Base', 'z', ['xC + esp', 'yC', 'hPe'], [LI, 'yT - yC', 'esp'], DO_CORPO, {
    papel: 'base', fita: { s: FITA_PVC }, usinagens: canalDoFundo('b', '0', 'yT - 17 - yC', LI, '7'),
  }),
  painel('topo', 'Topo', 'z', ['xC + esp', 'yC', `${Z1} - esp`], [LI, 'yT - yC', 'esp'], DO_CORPO, {
    papel: 'topo', fita: { s: FITA_PVC }, usinagens: canalDoFundo('a', '0', 'yT - 17 - yC', LI, '7'),
  }),
  painel('fundo', 'Fundo (corte com mais 7 mm por lado, para o canal)', 'y', ['xC + esp', Y_FUNDO, 'hPe + esp'], [LI, '6', 'hC - 2 * esp'], FUNDO, { papel: 'fundo', veio: 'livre', raio: '0', aresta: '0' }),
  painel('divisao', 'Divisão vertical', 'x', ['xC + esp + i * wV + (i - 1) * esp', 'yC', 'hPe + esp'], ['esp', `${Y_FUNDO} - yC`, 'hC - 2 * esp'], DO_CORPO, {
    papel: 'lateral', ...EM_PE, fita: { o: FITA_PVC }, quando: 'nD > 0', repetir: 'nD',
  }),
  painel('prateleira', 'Prateleira', 'z', ['xC + esp + (i - 1) * (wV + esp) + 1', 'yC + 25', `${Z1} - hC / 2`], ['wV - 2', `${Y_FUNDO} - yC - 27`, 'esp'], DO_CORPO, {
    papel: 'prateleira', fita: { s: FITA_PVC }, repetir: 'nD + 1',
  }),
  painel('porta', 'Porta', 'y', ['xC + (i - 1) * wP + 1.5', 'yF', 'hPe'], ['wP - 3', '18', 'hC - 3'], DA_FRENTE, {
    papel: 'porta', ...EM_PE, repetir: 'portas', fita: { n: FITA_PVC, s: FITA_PVC, l: FITA_PVC, o: FITA_PVC }, raio: '2', aresta: '1.5',
  }),
];

const PES = [
  ['pe1', 'Pé frontal esquerdo', 'xP', 'yP'], ['pe2', 'Pé frontal direito', 'L - xP - eP', 'yP'],
  ['pe3', 'Pé traseiro esquerdo', 'xP', 'P - yP - eP'], ['pe4', 'Pé traseiro direito', 'L - xP - eP', 'P - yP - eP'],
] as const;
const BARRA = { raio: '2', aresta: '1.5' };
/** Quadro dos pés: barras de 40 mm entre eles, travessas no meio e, no aparador comprido, dois pés de reforço. */
const base: PecaDeMadeira[] = [
  ...PES.map(([id, nome, x, y]): PecaDeMadeira => ({
    peca: bloco(id, nome, x, y, '0', 'eP', 'eP', 'hPe', M),
    corpo: veioEmPe(pernaQuadrada(`${id}Corpo`, nome, `${x} + eP / 2`, `${y} + eP / 2`, '0', 'eP', 'eP * 0.62', 'hPe', M)),
  })),
  madeira('barraF', 'Barra do quadro, frente', 'y', 'xP + eP', 'yP + 6', 'hPe - 40', 'L - 2 * xP - 2 * eP', '25', '40', M, { ...BARRA, espiga: { eixo: 'x', mm: 6 } }),
  madeira('barraT', 'Barra do quadro, trás', 'y', 'xP + eP', 'P - yP - 31', 'hPe - 40', 'L - 2 * xP - 2 * eP', '25', '40', M, { ...BARRA, espiga: { eixo: 'x', mm: 6 } }),
  madeira('barraL', 'Barra do quadro, lados', 'x', 'i == 1 ? xP + 6 : L - xP - 31', 'yP + eP', 'hPe - 40', '25', 'P - 2 * yP - 2 * eP', '40', M, { ...BARRA, repetir: '2', espiga: { eixo: 'y', mm: 6 } }),
  madeira('barraM', 'Travessa do quadro', 'x', 'L / 2 - 12', 'yP + 31', 'hPe - 40', '25', 'P - 2 * yP - 62', '40', M, { ...BARRA, quando: 'L > 1200' }),
  {
    peca: bloco('peM', 'Pé de reforço no meio do vão', 'L / 2 - 20', 'i == 1 ? yP : P - yP - 40', '0', '40', '40', 'hPe - 40', M, { quando: 'L > 1800', repetir: '2' }),
    corpo: veioEmPe(pernaQuadrada('peMCorpo', 'Pé de reforço no meio do vão', 'L / 2', 'i == 1 ? yP + 18.5 : P - yP - 18.5', '0', '37', '28', 'hPe - 40', M, { quando: 'L > 1800', repetir: '2' })),
  },
];

const partes = [...caixa, ...base];
/** Puxador do lado que abre: portas em par se encontram no meio; na de três, as duas da esquerda abrem para a direita. */
const ABRE_A_DIREITA = '(portas == 3 ? i < 3 : i - 2 * floor(i / 2) == 1)';

const BASE: Familia = nova({
  id: 'fam_aparador',
  nome: 'Aparador',
  categoria: 'mobiliario',
  descricao: 'Aparador baixo de 850 mm: caixa de chapa com divisões e fundo em canal sobre quadro de barras com pés de madeira afunilados, tampo em madeira, vidro, mármore ou quartzo, 2 a 4 portas com puxador e uma prateleira interna por vão.',
  parametros: [
    comprimento('L', 'Largura', 1600, 900, 2400),
    comprimento('A', 'Altura', 850, 750, 950),
    comprimento('P', 'Profundidade', 420, 320, 550),
    inteiro('portas', 'Número de portas', 2, 2, 4),
    chapa('corpo', 'Chapa do corpo', 'mdf18', ['mdf15', 'mdf18', 'mdf25']),
    enumerado('tipoTampo', 'Tipo de tampo', 'madeira', TIPOS_TAMPO),
    parametroAcabTampo(),
    parametroAcabCorpo(),
    parametroAcabPorta('Acabamento das portas'),
    opcao(M, 'Acabamento dos pés', MADEIRA, OPCOES_ESTRUTURA),
    parametroAcabPuxador(),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('espT', 'Espessura do tampo', 'tipoTampo == "vidro" ? 12 : (tipoTampo == "madeira" ? 30 : 20)'),
    derivado('hPe', 'Altura dos pés', '120'),
    derivado('hC', 'Altura da caixa', 'A - hPe - espT'),
    derivado('xC', 'Recuo lateral da caixa', '8'),
    derivado('wP', 'Largura de cada porta', '(L - 2 * xC) / portas'),
    derivado('yF', 'Face das portas', '26'),
    derivado('yC', 'Início da caixa', 'yF + 20'),
    derivado('yT', 'Fim da caixa', 'P - 8'),
    derivado('nD', 'Divisões internas', 'portas == 3 ? 2 : (portas == 4 || L > 1200 ? 1 : 0)'),
    derivado('wV', 'Largura de cada vão', '(L - 2 * xC - (nD + 2) * esp) / (nD + 1)'),
    derivado('eP', 'Espessura do pé', '45'),
    derivado('xP', 'Recuo lateral dos pés', '55'),
    derivado('yP', 'Recuo dos pés, frente e trás', '55'),
  ],
  pecas: [
    ...TIPOS_TAMPO.map(([t]) => chapaZ(`tampo_${t}`, `Tampo (${t})`, 'tampo', '0', '0', 'A - espT', 'L', 'P', 'espT', MATERIAL_TAMPO[t]!, {
      quando: `tipoTampo == "${t}"`, fita: { n: FITA_PVC, s: FITA_PVC, l: FITA_PVC, o: FITA_PVC }, veio: 'a',
    })),
    ...pecasDe(partes),
  ],
  corpos: [
    ...corposDoTampo('tampo3d', { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '5' }, ['L / 2', 'P / 2', 'A - espT']),
    ...corposDe(partes),
    puxadorBarra('z', `xC + (i - 1) * wP + (${ABRE_A_DIREITA} ? wP - 40 : 40)`, 'yF', 'hPe + hC * 0.62', 'portas'),
  ],
  ferragens: [
    { id: 'dobradica', nome: 'Dobradiça 35 mm', quantidade: 'portas * 2' },
    { id: 'puxador', nome: 'Puxador 128 mm', quantidade: 'portas' },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: '4 * (nD + 1)' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8 + 4 * nD' },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16' },
    { id: 'pe', nome: 'Pé regulável', quantidade: 'L > 1800 ? 6 : 4' },
  ],
  tipos: [
    { id: 'aparador160', nome: 'Aparador 1,60 m (2 portas)', valores: { L: 1600, portas: 2 } },
    { id: 'aparador200', nome: 'Aparador 2,00 m (4 portas)', valores: { L: 2000, portas: 4 } },
    { id: 'aparador120', nome: 'Aparador 1,20 m (2 portas)', valores: { L: 1200, portas: 2, P: 380 } },
  ],
  tipoPadrao: 'aparador160',
});

export const FAMILIA_APARADOR: Familia = comCorposNo3d({
  ...BASE,
  simbolos: [simboloPlantaMovel([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], [linha('0', 'yF', 'L', 'yF')])],
});
