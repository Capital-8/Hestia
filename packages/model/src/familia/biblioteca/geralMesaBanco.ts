import { FAMILIA_FORMATO, FAMILIA_VERSAO, type Familia } from '../tipos.ts';
import { conectoresDe } from './conectores.ts';
import { chapa, comprimento, derivado, FITA_PVC, material } from './geralApoio.ts';
import { comCorposNo3d } from './geradoresApoio.ts';
import { caixa, pernaQuadrada } from './geradoresFormas.ts';
import { ACAB_TAMPO } from './mesasTampo.ts';
import { parametroAcabChapa } from './moveisChapa.ts';
import { corposDe, madeira, pecasDe, veioEmPe, type PecaDeMadeira } from './moveisMadeira.ts';
import { retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco } from './novosApoio.ts';

/*
 * Mesa e banco simples da Biblioteca, montados como na marcenaria: quatro pés afunilados, saias com espiga entre eles e tampo de
 * chapa com lâmina de madeira e bordas quebradas. A mesa comprida ganha travessa no meio e o banco alto, travessas para os pés.
 * Com pés grossos e recuados num móvel pequeno não sobra vão: aí a saia daquele lado não existe. Medidas em mm.
 */

const FITA = { n: FITA_PVC, s: FITA_PVC, l: FITA_PVC, o: FITA_PVC };
const ACAB_ASSENTO = 'acabAssento';

/** Quatro pés de seção `e`, a `r` das bordas, com topo em `h`; os cantos são frente/trás × esquerda/direita. */
function pes(cantos: ReadonlyArray<readonly [string, string, boolean, boolean]>, e: string, r: string, h: string, mat: string): PecaDeMadeira[] {
  return cantos.map(([id, nome, direita, tras]): PecaDeMadeira => {
    const x = direita ? `L - ${r} - ${e}` : r;
    const y = tras ? `P - ${r} - ${e}` : r;
    return {
      peca: bloco(id, nome, x, y, '0', e, e, h, mat, { veio: 'a' }),
      corpo: veioEmPe(pernaQuadrada(`${id}Corpo`, nome, `${x} + ${e} / 2`, `${y} + ${e} / 2`, '0', e, `${e} * 0.62`, h, mat)),
    };
  });
}

interface Quadro { ids: readonly [string, string, string, string]; nome: string; e: string; r: string; recuo: string; esp: string; z: readonly [string, string]; h: string; mat: string; mm: number; quando?: string }

/** Quatro réguas entre os pés (frente, trás, esquerda, direita): saias no topo ou travessas embaixo. */
function quadro(q: Quadro): PecaDeMadeira[] {
  const { ids, nome, e, r, recuo, esp, z: [zX, zY], h, mat, mm } = q;
  const so = (vao: string): string => (q.quando === undefined ? `${vao} > 0` : `${vao} > 0 && ${q.quando}`);
  const emX = { quando: so('vX'), raio: '2', aresta: '1.5', espiga: { eixo: 'x' as const, mm } };
  const emY = { quando: so('vY'), raio: '2', aresta: '1.5', espiga: { eixo: 'y' as const, mm } };
  return [
    madeira(ids[0], `${nome} da frente`, 'y', `${r} + ${e}`, `${r} + ${recuo}`, zX, 'vX', esp, h, mat, emX),
    madeira(ids[1], `${nome} de trás`, 'y', `${r} + ${e}`, `P - ${r} - ${recuo} - ${esp}`, zX, 'vX', esp, h, mat, emX),
    madeira(ids[2], `${nome} esquerda`, 'x', `${r} + ${recuo}`, `${r} + ${e}`, zY, esp, 'vY', h, mat, emY),
    madeira(ids[3], `${nome} direita`, 'x', `L - ${r} - ${recuo} - ${esp}`, `${r} + ${e}`, zY, esp, 'vY', h, mat, emY),
  ];
}

const partesMesa: PecaDeMadeira[] = [
  ...pes([
    ['peEF', 'Pé esquerdo frontal', false, false], ['peET', 'Pé esquerdo traseiro', false, true],
    ['peDF', 'Pé direito frontal', true, false], ['peDT', 'Pé direito traseiro', true, true],
  ], 'espPe', 'recuoPe', 'alturaPe', 'materialPe'),
  ...quadro({ ids: ['saiaF', 'saiaT', 'saiaE', 'saiaD'], nome: 'Saia', e: 'espPe', r: 'recuoPe', recuo: '6', esp: '22', z: ['alturaPe - hS', 'alturaPe - hS'], h: 'hS', mat: 'materialPe', mm: 4 }),
  madeira('travMeio', 'Travessa do meio, sob o tampo', 'x', 'L / 2 - 11', 'recuoPe + 28', 'alturaPe - hS + 15', '22', 'P - 2 * recuoPe - 56', 'hS - 15', 'materialPe', { quando: 'L > 1200 && vX > 0', raio: '2', aresta: '1.5' }),
];

export const FAMILIA_MESA: Familia = comCorposNo3d({
  formato: FAMILIA_FORMATO,
  versao: FAMILIA_VERSAO,
  id: 'fam_mesa',
  nome: 'Mesa',
  categoria: 'mobiliario',
  descricao: 'Mesa com tampo de chapa e quatro pés maciços afunilados, recuados das bordas e ligados por saias, em medidas de jantar ou escritório.',
  unidade: 'mm',
  hospedagem: 'nivel',
  origem: 'canto',
  parametros: [
    comprimento('L', 'Largura', 1600, 500, 2800),
    comprimento('A', 'Altura', 740, 550, 1100),
    comprimento('P', 'Profundidade', 900, 400, 1400),
    comprimento('espPe', 'Espessura do pé', 60, 30, 100, 5),
    comprimento('recuoPe', 'Recuo do pé', 40, 0, 100, 5),
    chapa('tampoChapa', 'Chapa do tampo', 'mdf25', ['mdf18', 'mdf25']),
    material('materialPe', 'Material do pé', 'comp_carvalho'),
    parametroAcabChapa(ACAB_TAMPO, 'Acabamento do tampo'),
    derivado('espTampo', 'Espessura do tampo', 'tampoChapa.esp'),
    derivado('alturaPe', 'Altura do pé', 'A - espTampo'),
    derivado('hS', 'Altura da saia', 'clamp(alturaPe * 0.13, 60, 95)'),
    derivado('vX', 'Vão entre pés, na largura', 'L - 2 * recuoPe - 2 * espPe'),
    derivado('vY', 'Vão entre pés, na profundidade', 'P - 2 * recuoPe - 2 * espPe'),
  ],
  planos: [],
  pecas: [
    { id: 'tampo', nome: 'Tampo', papel: 'tampo', eixo: 'z', origem: ['0', '0', 'alturaPe'], tamanho: ['L', 'P'], espessura: 'espTampo', material: 'tampoChapa', fita: FITA, veio: 'a' },
    ...pecasDe(partesMesa),
  ],
  corpos: [caixa('tampoCorpo', 'Tampo', 'L / 2', 'P / 2', 'alturaPe', 'L', 'P', 'espTampo', '8', '4', ACAB_TAMPO), ...corposDe(partesMesa)],
  aninhados: [],
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16' },
    { id: 'pe', nome: 'Sapata de feltro', quantidade: '4' },
  ],
  conectores: conectoresDe('movel'),
  tipos: [
    { id: 'jantar', nome: 'Mesa de jantar (1600 × 900)', valores: { L: 1600, A: 740, P: 900 } },
    { id: 'escritorio', nome: 'Mesa de escritório (1200 × 600)', valores: { L: 1200, A: 740, P: 600 } },
  ],
  tipoPadrao: 'jantar',
  simbolos: [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '8'), [])],
});

const ALTO = 'alturaPerna > 550';
const partesBanco: PecaDeMadeira[] = [
  ...pes([
    ['pernaEF', 'Perna esquerda frontal', false, false], ['pernaET', 'Perna esquerda traseira', false, true],
    ['pernaDF', 'Perna direita frontal', true, false], ['pernaDT', 'Perna direita traseira', true, true],
  ], 'espPerna', 'recuoPerna', 'alturaPerna', 'materialPerna'),
  ...quadro({ ids: ['saiaF', 'saiaT', 'saiaE', 'saiaD'], nome: 'Saia', e: 'espPerna', r: 'recuoPerna', recuo: '3', esp: '20', z: ['alturaPerna - hS', 'alturaPerna - hS'], h: 'hS', mat: 'materialPerna', mm: 4 }),
  ...quadro({ ids: ['travF', 'travT', 'travE', 'travD'], nome: 'Travessa', e: 'espPerna', r: 'recuoPerna', recuo: '(espPerna - 18) / 2', esp: '18', z: ['zT', 'zT + 45'], h: '30', mat: 'materialPerna', mm: 8, quando: ALTO }),
];

export const FAMILIA_BANCO: Familia = comCorposNo3d({
  formato: FAMILIA_FORMATO,
  versao: FAMILIA_VERSAO,
  id: 'fam_banco',
  nome: 'Banco',
  categoria: 'mobiliario',
  descricao: 'Banco com assento de chapa e quatro pernas maciças afuniladas ligadas por saias, em versão baixa ou alta; o alto tem travessas para apoiar os pés.',
  unidade: 'mm',
  hospedagem: 'nivel',
  origem: 'canto',
  parametros: [
    comprimento('L', 'Largura', 400, 250, 1800),
    comprimento('A', 'Altura do assento', 450, 300, 950),
    comprimento('P', 'Profundidade', 350, 250, 800),
    comprimento('espPerna', 'Espessura da perna', 40, 25, 80, 5),
    comprimento('recuoPerna', 'Recuo da perna', 25, 0, 60, 5),
    chapa('assentoChapa', 'Chapa do assento', 'mdf25', ['mdf18', 'mdf25']),
    material('materialPerna', 'Material da perna', 'comp_carvalho'),
    parametroAcabChapa(ACAB_ASSENTO, 'Acabamento do assento'),
    derivado('espAssento', 'Espessura do assento', 'assentoChapa.esp'),
    derivado('alturaPerna', 'Altura da perna', 'A - espAssento'),
    derivado('hS', 'Altura da saia', 'clamp(alturaPerna * 0.13, 45, 70)'),
    derivado('zT', 'Altura da travessa', 'alturaPerna * 0.28'),
    derivado('vX', 'Vão entre pernas, na largura', 'L - 2 * recuoPerna - 2 * espPerna'),
    derivado('vY', 'Vão entre pernas, na profundidade', 'P - 2 * recuoPerna - 2 * espPerna'),
  ],
  planos: [],
  pecas: [
    { id: 'assento', nome: 'Assento', papel: 'tampo', eixo: 'z', origem: ['0', '0', 'alturaPerna'], tamanho: ['L', 'P'], espessura: 'espAssento', material: 'assentoChapa', fita: FITA, veio: 'a' },
    ...pecasDe(partesBanco),
  ],
  corpos: [caixa('assentoCorpo', 'Assento', 'L / 2', 'P / 2', 'alturaPerna', 'L', 'P', 'espAssento', '18', '6', ACAB_ASSENTO), ...corposDe(partesBanco)],
  aninhados: [],
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: `${ALTO} ? 32 : 16` },
    { id: 'pe', nome: 'Sapata de feltro', quantidade: '4' },
  ],
  conectores: conectoresDe('movel'),
  tipos: [
    { id: 'baixo', nome: 'Banco baixo (450)', valores: { A: 450 } },
    { id: 'alto', nome: 'Banco alto (650)', valores: { A: 650 } },
  ],
  tipoPadrao: 'baixo',
  simbolos: [simboloPlantaMovel(retanguloSuave('0', '0', 'L', 'P', '18'), [])],
});
