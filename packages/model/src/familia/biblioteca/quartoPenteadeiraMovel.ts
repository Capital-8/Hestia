import type { Corpo } from '../tiposCorpo.ts';
import { pernaConica } from './geradoresFormas.ts';
import { ACAB_PUXADOR, canalDoFundo, DA_FRENTE, DO_CORPO, painel, type Acabada } from './moveisChapa.ts';
import { veioEmPe, type PecaDeMadeira } from './moveisMadeira.ts';
import { bloco, FITA_PVC } from './novosApoio.ts';

/*
 * Móvel da penteadeira: tampo, laterais, base, divisão e travessa de trás de chapa, com gavetas rasas completas (contrafrente,
 * laterais, traseira e fundo de 6 mm em canal) em corrediça telescópica de 13 mm por lado. Medidas em mm.
 */

export const MAD = 'acabMad';
export const ACAB_TAMPO_PENT = 'acabTampo';
/** Moldura do espelho retangular ou disco do redondo. */
export const ACAB_DISCO = 'acabMoldura';
export const NOS_PES = 'apoio == "pes"';

const TAMPO: Acabada = { corte: 'tampoChapa', visual: ACAB_TAMPO_PENT };
const DA_GAVETA: Acabada = { corte: 'gavetaChapa', visual: 'comp_branco' };
const FUNDO_GAVETA: Acabada = { corte: 'mat_fundo', visual: 'comp_branco', chapa: 'mdf6' };
const F = FITA_PVC;
/** Peça que não aparece com o móvel fechado: quina viva no 3D. */
const OCULTA = { raio: '0', aresta: '0' };
const LI = 'L - 2 * esp';

const caixa: PecaDeMadeira[] = [
  painel('tampo', 'Tampo', 'z', ['0', '0', 'zTp'], ['L', 'yP', 'espT'], TAMPO, { papel: 'tampo', fita: { s: F, l: F, o: F }, raio: '4', aresta: '2' }),
  ...([['latE', 'Lateral esquerda', '0'], ['latD', 'Lateral direita', 'L - esp']] as const).map(([id, nome, x]) =>
    painel(id, nome, 'x', [x, 'yF', 'zL'], ['esp', 'yP - yF', 'zTp - zL'], DO_CORPO, { papel: 'lateral', veio: 'b', emPe: true, fita: { o: F, s: F } })),
  painel('base', 'Base', 'z', ['esp', 'yF + 20', 'zCx'], [LI, 'yTr - yF - 20', 'esp'], DO_CORPO, { papel: 'base', fita: { s: F } }),
  painel('divisao', 'Divisão entre as gavetas', 'x', ['esp + wG', 'yF + 20', 'zCx + esp'], ['esp', 'yTr - yF - 20', 'hCx - esp'], DO_CORPO, { papel: 'divisoria', veio: 'b', emPe: true, fita: { o: F }, quando: 'gavetas == 2' }),
  painel('travT', 'Travessa de trás (trava a caixa e recebe o painel do espelho)', 'y', ['esp', 'yTr', `zCx - (${NOS_PES} ? 0 : 150)`], [LI, 'esp', `hCx + (${NOS_PES} ? 0 : 150)`], DO_CORPO, { papel: 'travessa', fita: { s: F } }),
];

/** Gaveta `i`, da esquerda para a direita. */
const wFr = '((L - 2 * esp - (gavetas + 1) * 2.5) / gavetas)';
const X = 'esp + (i - 1) * (wG + esp) + 13';
const Y = 'yF + 18';
const Z = 'zCx + esp + 8';
const gavetas: PecaDeMadeira[] = [
  painel('frenteG', 'Frente de gaveta', 'y', [`esp + 2.5 + (i - 1) * (${wFr} + 2.5)`, 'yF', 'zCx'], [wFr, '18', 'hCx - 3'], DA_FRENTE, {
    papel: 'frente_gaveta', repetir: 'gavetas', fita: { n: F, s: F, l: F, o: F }, raio: '2', aresta: '1.5',
  }),
  painel('gavE', 'Lateral esquerda da gaveta', 'x', [X, Y, Z], ['espG', 'cG', 'hG'], DA_GAVETA, {
    ...OCULTA, papel: 'lateral', repetir: 'gavetas', fita: { n: F }, usinagens: canalDoFundo('b', '0', '9', 'cG', '7'),
  }),
  painel('gavD', 'Lateral direita da gaveta', 'x', [`${X} + lG + espG`, Y, Z], ['espG', 'cG', 'hG'], DA_GAVETA, {
    ...OCULTA, papel: 'lateral', repetir: 'gavetas', fita: { n: F }, usinagens: canalDoFundo('a', '0', '9', 'cG', '7'),
  }),
  painel('gavC', 'Contrafrente da gaveta', 'y', [`${X} + espG`, Y, Z], ['lG', 'espG', 'hG'], DA_GAVETA, {
    ...OCULTA, papel: 'painel', repetir: 'gavetas', fita: { n: F }, usinagens: canalDoFundo('b', '0', '9', 'lG', '7'),
  }),
  painel('gavT', 'Traseira da gaveta', 'y', [`${X} + espG`, `${Y} + cG - espG`, `${Z} + 16`], ['lG', 'espG', 'hG - 16'], DA_GAVETA, { ...OCULTA, papel: 'painel', repetir: 'gavetas', fita: { n: F } }),
  painel('gavF', 'Fundo da gaveta (corte com mais 7 mm nos lados e na frente, para o canal)', 'z', [`${X} + espG`, `${Y} + espG`, `${Z} + 10`], ['lG', 'cG - espG', '6'], FUNDO_GAVETA, { ...OCULTA, papel: 'fundo', veio: 'livre', repetir: 'gavetas' }),
];

const PE = '42';
/** Pés torneados sob a base, um em cada canto. */
const pes: PecaDeMadeira[] = ([
  ['peFE', 'Pé frontal esquerdo', '45', '50'], ['peFD', 'Pé frontal direito', `L - 45 - ${PE}`, '50'],
  ['peTE', 'Pé traseiro esquerdo', '45', `yP - 30 - ${PE}`], ['peTD', 'Pé traseiro direito', `L - 45 - ${PE}`, `yP - 30 - ${PE}`],
] as const).map(([id, nome, x, y]) => ({
  peca: bloco(id, `${nome}, torneado`, x, y, '0', PE, PE, 'zCx', MAD, { quando: NOS_PES }),
  corpo: veioEmPe(pernaConica(`${id}Corpo`, nome, `${x} + ${PE} / 2`, `${y} + ${PE} / 2`, '0', PE, '24', 'zCx', MAD, { quando: NOS_PES })),
}));

export const partesDaPenteadeira: PecaDeMadeira[] = [...caixa, ...gavetas, ...pes];

/** Puxador botão: um no meio de cada gaveta ou dois na gaveta única. */
export const puxadores: Corpo[] = [{
  id: 'puxadorCorpo', nome: 'Puxador botão 30 mm', papel: 'corpo',
  forma: {
    tipo: 'revolucao', angulo: '360', segmentos: '28',
    perfil: { tipo: 'poligono', pontos: [['0', '0'], ['7', '0'], ['6', '10'], ['10', '14'], ['14', '16'], ['15', '18.5'], ['14', '21.5'], ['11', '23'], ['0', '23.5']] },
  },
  quadro: { origem: ['L / 2 + (i - 1.5) * L / 2', 'yF + 0.5', 'zCx + (hCx - 3) / 2'], rotacao: ['90', '0', '0'] },
  material: ACAB_PUXADOR, repetir: '2',
}];
