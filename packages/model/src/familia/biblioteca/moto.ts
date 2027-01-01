import type { Familia } from '../tipos.ts';
import { opcao } from './geradoresApoio.ts';
import { CORPOS_CARENAGEM } from './motoCarenagem.ts';
import { CORPOS_CHASSI } from './motoChassi.ts';
import { CORPOS_MOTOR } from './motoMotor.ts';
import { CORPOS_RODAS } from './motoRodas.ts';
import { bloco, comprimento, nova } from './novosApoio.ts';
import { simbolosMoto } from './motoSimbolo.ts';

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

export const FAMILIA_MOTO: Familia = {
  ...nova({
    id: 'fam_moto',
    nome: 'Moto street 150/160',
    categoria: 'equipamento',
    descricao: 'Motocicleta urbana de 150 a 160 cc, comprada pronta, para garagem, estacionamento e fachada: quadro em berço, garfo telescópico, rodas de liga de 18 polegadas, motor monocilíndrico, banco em dois níveis e cavalete lateral aberto. Sem marca; a pintura e a cor das rodas são escolhidas por parâmetro.',
    parametros: [
      opcao('cor', 'Cor da pintura', 'comp_pintura_vermelha', CORES),
      opcao('corRoda', 'Cor das rodas', 'comp_aco_preto_fosco', [['comp_aco_preto_fosco', 'Preta'], ['comp_aluminio', 'Alumínio']]),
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

export const MOTOS: readonly Familia[] = [FAMILIA_MOTO];
