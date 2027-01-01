import type { Familia } from '../tipos.ts';
import { opcao } from './geradoresApoio.ts';
import { CORPOS_CARENAGEM } from './motoCarenagem.ts';
import { CORPOS_CHASSI } from './motoChassi.ts';
import { CORPOS_MOTOR } from './motoMotor.ts';
import { CORPOS_RODAS } from './motoRodas.ts';
import { bloco, comprimento, nova } from './novosApoio.ts';
import { CORPOS_SCOOTER } from './motoScooter.ts';
import { simbolosMoto, simbolosScooter } from './motoSimbolo.ts';

/*
 * Moto urbana ("street") de 150 a 160 cc, comprada pronta, para garagem, estacionamento e fachada. Desenho próprio e genérico, sem
 * marca, logotipo nem grafismo; a pintura muda por parâmetro. Frente em y = 0 (o pneu dianteiro); em pé sobre os dois pneus, com o
 * cavalete lateral aberto. Lado esquerdo = x maior (corrente e câmbio); lado direito = disco, freio e escapamento.
 *
 * MEDIDAS DE REFERÊNCIA (fichas lidas em 01/01/2027):
 * - motonline.com.br, CG 160 Cargo: 2038 × 754 × 1087 mm, entre-eixos 1311, assento a 796, vão livre 170, motor 57,3 × 63 mm,
 *   garfo telescópico e dois amortecedores atrás;
 * - mecanicaonline.com.br, CG 160 (2016): pneus 80/100-18 e 100/80-18, disco de 240 na frente e tambor de 130 atrás;
 * - carzin.com.br, YS 150 Fazer 2016: 2015 × 735 × 1085 mm.
 * Daí: entre-eixos 1311, pneus Ø 617 (aro de 18" = 457 mm mais dois flancos de 80), assento a ~795, guidão a ~1085 e fundo a ~170.
 * A altura da ficha não conta os espelhos; aqui A vai até o topo deles.
 *
 * ESTIMATIVAS, por proporção em foto lateral de moto da categoria (motoo.com.br, galeria da Factor 150): inclinação do garfo de 25,5°,
 * altura dos espelhos (~1210), tanque, aletas, banco, rabeta, motor, balança, ponteira e diâmetros dos tubos.
 */

const CORES: ReadonlyArray<readonly [string, string]> = [
  ['comp_pintura_vermelha', 'Vermelha'], ['comp_pintura_preta', 'Preta'], ['comp_pintura_branca', 'Branca'],
  ['comp_pintura_prata', 'Prata'], ['comp_pintura_cinza', 'Cinza'], ['comp_pintura_azul', 'Azul'],
];

const RODAS: ReadonlyArray<readonly [string, string]> = [['comp_aco_preto_fosco', 'Preta'], ['comp_aluminio', 'Alumínio']];

export const FAMILIA_MOTO: Familia = {
  ...nova({
    id: 'fam_moto',
    nome: 'Moto street 150/160',
    categoria: 'equipamento',
    descricao: 'Motocicleta urbana de 150 a 160 cc, comprada pronta, para garagem, estacionamento e fachada: quadro em berço, garfo telescópico, rodas de liga de 18 polegadas, motor monocilíndrico, banco em dois níveis e cavalete lateral aberto. Sem marca; a pintura e a cor das rodas são escolhidas por parâmetro.',
    parametros: [
      opcao('cor', 'Cor da pintura', 'comp_pintura_vermelha', CORES),
      opcao('corRoda', 'Cor das rodas', 'comp_aco_preto_fosco', RODAS),
      comprimento('L', 'Largura no guidão', 750, 730, 780, 5),
      comprimento('P', 'Comprimento', 2020, 2000, 2050, 5),
      comprimento('A', 'Altura até os espelhos', 1210, 1190, 1240, 5),
    ],
    pecas: [{ ...bloco('moto', 'Moto street 150/160 (comprada pronta)', '0', '0', '0', 'L', 'P', 'A', 'cor'), detalhe3d: ['grosso'] }],
    conectores: [],
    tipos: [
      { id: 'vermelha', nome: 'Vermelha', valores: { cor: 'comp_pintura_vermelha' } },
      { id: 'preta', nome: 'Preta', valores: { cor: 'comp_pintura_preta' } },
      { id: 'branca', nome: 'Branca', valores: { cor: 'comp_pintura_branca' } },
      { id: 'azul', nome: 'Azul', valores: { cor: 'comp_pintura_azul' } },
    ],
    tipoPadrao: 'vermelha',
  }),
  corpos: [...CORPOS_RODAS, ...CORPOS_CHASSI, ...CORPOS_MOTOR, ...CORPOS_CARENAGEM],
  corposSubstituemPecas3d: true,
  simbolos: simbolosMoto(),
  ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
};

/*
 * Scooter de 125 cc, comprada pronta, no mesmo padrão da moto (frente em y = 0, em pé, cavalete lateral aberto do lado esquerdo).
 *
 * MEDIDAS DE REFERÊNCIA (páginas lidas em 01/01/2027):
 * - motonline.com.br, Elite 125: 1820 × 700 × 1050 mm, entre-eixos 1315, assento a 745, vão livre 135, pneus 90/90-12 e 100/90-10;
 * - motoo.com.br, Elite 125 2025: 1,83 m × 70 cm × 1,17 m, assento a 76,5 cm, garfo com 80 mm de curso, um amortecedor atrás, disco e
 *   tambor; a ficha da fábrica na África do Sul dá 1785 × 694 × 1139 e entre-eixos 1234.
 * Daí: 1820 × 700, entre-eixos de 1300 (entre as duas fichas), pneus Ø 467 e Ø 434, assento a ~768, guidão a ~1110.
 *
 * ESTIMATIVAS, por proporção em foto: garfo a 26°, disco de 190 mm, altura dos espelhos (~1230) e todo o desenho da carroceria.
 */
export const FAMILIA_SCOOTER: Familia = {
  ...nova({
    id: 'fam_scooter',
    nome: 'Scooter 125',
    categoria: 'equipamento',
    descricao: 'Scooter urbana de 125 cc, comprada pronta, para garagem, estacionamento e fachada: escudo frontal com farol, piso plano, banco em dois níveis, rodas de 12 e 10 polegadas e cavalete lateral aberto. Sem marca; a pintura e a cor das rodas são escolhidas por parâmetro.',
    parametros: [
      opcao('cor', 'Cor da pintura', 'comp_pintura_azul', CORES),
      opcao('corRoda', 'Cor das rodas', 'comp_aco_preto_fosco', RODAS),
      comprimento('L', 'Largura no guidão', 700, 690, 730, 5),
      comprimento('P', 'Comprimento', 1820, 1800, 1850, 5),
      comprimento('A', 'Altura até os espelhos', 1230, 1210, 1260, 5),
    ],
    pecas: [{ ...bloco('scooter', 'Scooter 125 (comprada pronta)', '0', '0', '0', 'L', 'P', 'A', 'cor'), detalhe3d: ['grosso'] }],
    conectores: [],
    tipos: [
      { id: 'branca', nome: 'Branca', valores: { cor: 'comp_pintura_branca' } },
      { id: 'azul', nome: 'Azul', valores: { cor: 'comp_pintura_azul' } },
      { id: 'cinza', nome: 'Cinza', valores: { cor: 'comp_pintura_cinza' } },
    ],
    tipoPadrao: 'azul',
  }),
  corpos: CORPOS_SCOOTER,
  corposSubstituemPecas3d: true,
  simbolos: simbolosScooter(),
  ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
};

export const MOTOS: readonly Familia[] = [FAMILIA_MOTO, FAMILIA_SCOOTER];
