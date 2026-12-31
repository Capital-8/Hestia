import type { Familia } from '../tipos.ts';
import { comCorposNo3d, MADEIRA, opcao, OPCOES_ESTRUTURA } from './geradoresApoio.ts';
import { pernaQuadrada } from './geradoresFormas.ts';
import { FAMILIA_MESA_ESCRITORIO_GAVETAS } from './mesaGaveteiro.ts';
import { MAD_BASE } from './mesasBases.ts';
import { corposDoTampo, parametroAcabTampo } from './mesasTampo.ts';
import { corposDe, madeira, pecasDe, veioEmPe, type PecaDeMadeira } from './moveisMadeira.ts';
import { simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, chapaZ, comprimento, derivado, enumerado, ESP_TAMPO, FITA_PVC, MATERIAL_TAMPO, nova, TIPOS_TAMPO } from './novosApoio.ts';

/*
 * Mesas de escritório com forma própria: em L (aqui) e com gaveteiro (`mesaGaveteiro.ts`). A mesa em L é montada como na
 * marcenaria: seis pés afunilados, um em cada canto do L, ligados por saias que acompanham o contorno, e duas travessas que
 * saem do pé do canto interno até as saias opostas, onde o tampo mais precisa de apoio. O retorno espelha com M na planta.
 */

const M = MAD_BASE;
const SAIA = { raio: '2', aresta: '1.5' };
const EM_X = { ...SAIA, espiga: { eixo: 'x' as const, mm: 4 } };
const EM_Y = { ...SAIA, espiga: { eixo: 'y' as const, mm: 4 } };
/** Canto esquerdo dos pés do retorno. */
const XR = 'L - wR + iR';

const PES = [
  ['pe1', 'Pé frontal esquerdo', 'iR', 'iR'],
  ['pe2', 'Pé esquerdo da bancada', 'iR', 'dP - iR - eP'],
  ['pe3', 'Pé frontal direito', 'L - iR - eP', 'iR'],
  ['pe4', 'Pé traseiro direito', 'L - iR - eP', 'P - iR - eP'],
  ['pe5', 'Pé do canto interno', XR, 'dP - iR - eP'],
  ['pe6', 'Pé traseiro do retorno', XR, 'P - iR - eP'],
] as const;

const partes: PecaDeMadeira[] = [
  ...PES.map(([id, nome, x, y]): PecaDeMadeira => ({
    peca: bloco(id, nome, x, y, '0', 'eP', 'eP', 'hB', M),
    corpo: veioEmPe(pernaQuadrada(`${id}Corpo`, nome, `${x} + eP / 2`, `${y} + eP / 2`, '0', 'eP', 'eP * 0.62', 'hB', M)),
  })),
  madeira('saiaF', 'Saia da frente', 'y', 'iR + eP', 'iR + 6', 'hB - hS', 'L - 2 * iR - 2 * eP', '22', 'hS', M, EM_X),
  madeira('saiaE', 'Saia lateral esquerda', 'x', 'iR + 6', 'iR + eP', 'hB - hS', '22', 'dP - 2 * iR - 2 * eP', 'hS', M, EM_Y),
  madeira('saiaB', 'Saia de trás da bancada', 'y', 'iR + eP', 'dP - iR - 28', 'hB - hS', `${XR} - iR - eP`, '22', 'hS', M, EM_X),
  madeira('saiaR', 'Saia interna do retorno', 'x', `${XR} + 6`, 'dP - iR', 'hB - hS', '22', 'P - dP - eP', 'hS', M, EM_Y),
  madeira('saiaT', 'Saia de trás do retorno', 'y', `${XR} + eP`, 'P - iR - 28', 'hB - hS', 'wR - 2 * iR - 2 * eP', '22', 'hS', M, EM_X),
  madeira('saiaD', 'Saia lateral direita', 'x', 'L - iR - 28', 'iR + eP', 'hB - hS', '22', 'P - 2 * iR - 2 * eP', 'hS', M, EM_Y),
  madeira('travCantoF', 'Travessa do canto interno à saia da frente', 'x', `${XR} + eP / 2 - 11`, 'iR + 28', 'hB - 60', '22', 'dP - 2 * iR - 28 - eP', '60', M, SAIA),
  madeira('travCantoD', 'Travessa do canto interno à saia direita', 'y', `${XR} + eP`, 'dP - iR - eP / 2 - 11', 'hB - 60', 'wR - 2 * iR - 28 - eP', '22', '60', M, SAIA),
];

const CONTORNO: Array<[string, string]> = [['0', '0'], ['L', '0'], ['L', 'P'], ['L - wR', 'P'], ['L - wR', 'dP'], ['0', 'dP']];
const tampos = TIPOS_TAMPO.map(([t]) => chapaZ(`tampo_${t}`, `Tampo em L (${t})`, 'tampo', '0', '0', 'hB', 'L', 'P', 'espT', MATERIAL_TAMPO[t]!, {
  quando: `tipoTampo == "${t}"`, contorno: { tipo: 'poligono', pontos: CONTORNO }, fita: { n: FITA_PVC }, veio: 'a',
}));

const EM_L: Familia = nova({
  id: 'fam_mesa_escritorio_l',
  nome: 'Mesa de escritório em L',
  categoria: 'mobiliario',
  descricao: 'Mesa de escritório em L (740 mm): bancada frontal e retorno nos fundos, tampo em madeira, vidro, mármore ou quartzo sobre seis pés afunilados ligados por saias que acompanham o L, com travessas de reforço no canto interno. Use M para espelhar o retorno.',
  parametros: [
    comprimento('L', 'Largura total', 1600, 1200, 2400),
    comprimento('A', 'Altura', 740, 700, 780),
    comprimento('P', 'Profundidade total', 1400, 1000, 2000),
    comprimento('dP', 'Profundidade da bancada frontal', 650, 500, 800, 10),
    comprimento('wR', 'Largura do retorno', 600, 450, 800, 10),
    enumerado('tipoTampo', 'Tipo de tampo', 'madeira', TIPOS_TAMPO),
    parametroAcabTampo(),
    opcao(M, 'Acabamento dos pés e saias', MADEIRA, OPCOES_ESTRUTURA),
    derivado('espT', 'Espessura do tampo', ESP_TAMPO),
    derivado('hB', 'Altura dos pés', 'A - espT'),
    derivado('eP', 'Espessura do pé', '50'),
    derivado('iR', 'Recuo dos pés', '40'),
    derivado('hS', 'Altura da saia', '80'),
  ],
  pecas: [...tampos, ...pecasDe(partes)],
  corpos: [
    ...corposDoTampo('tampo3d', { tipo: 'poligono', pontos: CONTORNO, raioCanto: '10' }, ['0', '0', 'hB']),
    ...corposDe(partes),
  ],
  ferragens: [
    { id: 'pe', nome: 'Pé regulável', quantidade: '6' },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '32' },
  ],
  tipos: [
    { id: 'l160', nome: 'Em L 1,60 × 1,40 m', valores: { L: 1600, P: 1400, dP: 650, wR: 600 } },
    { id: 'l180', nome: 'Em L 1,80 × 1,50 m', valores: { L: 1800, P: 1500, dP: 700, wR: 650 } },
    { id: 'l140', nome: 'Em L compacta 1,40 × 1,20 m', valores: { L: 1400, P: 1200, dP: 600, wR: 500 } },
  ],
  tipoPadrao: 'l160',
});

/** Mesa em L; na planta, só o contorno do L. */
export const FAMILIA_MESA_ESCRITORIO_L: Familia = comCorposNo3d({ ...EM_L, simbolos: [simboloPlantaMovel(CONTORNO, [])] });

export { FAMILIA_MESA_ESCRITORIO_GAVETAS };
export const MESAS_ESCRITORIO: Familia[] = [FAMILIA_MESA_ESCRITORIO_L, FAMILIA_MESA_ESCRITORIO_GAVETAS];
