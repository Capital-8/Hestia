import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Verificacao } from '../tiposRepresentacao.ts';
import { ALGODAO, comCorposNo3d, MADEIRA, opcao } from './geradoresApoio.ts';
import { caixa } from './geradoresFormas.ts';
import { corposDe, pecasDe } from './moveisMadeira.ts';
import { areaSuave, linha, simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, booleano, comprimento, derivado, enumerado, nova } from './novosApoio.ts';
import { ACABAMENTOS_QUARTO } from './quartoAcabamentos.ts';
import { ACAB_ESTRUTURA, ACAB_GRADE, corposDoBerco, ESP, madeirasDoBerco, MONTANTE, varetasPeca } from './quartoBercoPartes.ts';

/*
 * Berço de grades fixas. Referência: berço nacional de 1330 × 650 × 815 mm para colchão de 1300 × 600 × 120 mm, estrutura
 * laqueada, grades de palito torneado em madeira maciça e estrado em 3 alturas; outro de 1330 × 680 × 920 mm. Mini berço:
 * 940 × 450 × 885 mm com colchão de 880 × 380 mm.
 *
 * Segurança (requisitos da ABNT NBR 13918 e 15860-1, como citados em artigo técnico e em manuais de fabricante): vão entre as
 * varetas de 45 a 65 mm, aqui de 45 a 60; do estrado ao topo da grade, 600 mm no baixo e 300 no alto; do colchão ao topo, 480 e
 * 180 mm; folga em volta do colchão até 30 mm; colchão até 120 mm; estrado com vãos até 60 mm e a até 25 mm das laterais.
 * O colchão acompanha o berço, com 5 mm de folga por lado. Seções das réguas, ferragens e furos são estimativas do Hestia.
 */

const ACAB_LENCOL = 'acabLencol';
const CAMA = 'uso == "mini_cama"';

const parametros: Parametro[] = [
  comprimento('L', 'Largura (comprimento do colchão + 60)', 1360, 940, 1450),
  comprimento('A', 'Altura', 900, 870, 1000),
  comprimento('P', 'Profundidade (largura do colchão + 60)', 660, 440, 760),
  enumerado('uso', 'Uso', 'berco', [['berco', 'Berço (duas grades)'], ['mini_cama', 'Mini cama (sem a grade da frente)']]),
  enumerado('estrado', 'Altura do estrado', 'baixo', [['alto', 'Alta (recém-nascido)'], ['medio', 'Média'], ['baixo', 'Baixa (já fica em pé)']]),
  enumerado('grade', 'Grade', 'vareta', [['vareta', 'Varetas redondas de 18 mm'], ['ripa', 'Ripas chatas de 25 mm']]),
  enumerado('cabeceira', 'Cabeceira e peseira', 'painel', [['grade', 'De grade'], ['painel', 'De painel']]),
  booleano('rodizios', 'Rodízios', false),
  booleano('colchao', 'Colchão', true),
  booleano('lencol', 'Lençol no colchão', true),
  comprimento('hCol', 'Espessura do colchão', 100, 60, 120, 10),
  opcao(ACAB_ESTRUTURA, 'Acabamento da estrutura', 'comp_branco', ACABAMENTOS_QUARTO),
  opcao(ACAB_GRADE, 'Acabamento das varetas', MADEIRA, ACABAMENTOS_QUARTO),
  opcao(ACAB_LENCOL, 'Lençol', ALGODAO, [[ALGODAO, 'Algodão cru'], ['comp_tecido_linho', 'Linho'], ['comp_branco', 'Branco liso'], ['comp_sage', 'Verde sálvia']]),
  derivado('zP', 'Altura dos rodízios', 'rodizios ? 75 : 0'),
  derivado('zR', 'Base das travessas de baixo', 'zP + 75'),
  derivado('zGr', 'Topo das travessas de baixo', 'zR + 70'),
  derivado('hVar', 'Vão livre das varetas, na altura', 'A - 50 - zGr'),
  derivado('zBaixo', 'Topo do estrado na posição baixa', 'zP + 130'),
  derivado('zAlto', 'Topo do estrado na posição alta', 'A - 350'),
  derivado('zMedio', 'Topo do estrado na posição média', '(zBaixo + zAlto) / 2'),
  derivado('zEst', 'Topo do estrado', `${CAMA} || estrado == "baixo" ? zBaixo : (estrado == "alto" ? zAlto : zMedio)`),
  derivado('wV', 'Largura da vareta', 'grade == "ripa" ? 25 : 18'),
  derivado('vF', 'Vão da grade lateral', `L - ${2 * ESP}`),
  derivado('vC', 'Vão da cabeceira', `P - ${2 * MONTANTE}`),
  derivado('nF', 'Varetas de cada grade lateral', 'round((vF - 52) / (wV + 52))'),
  derivado('nC', 'Varetas da cabeceira', 'round((vC - 52) / (wV + 52))'),
  derivado('gF', 'Vão entre as varetas das laterais', '(vF - nF * wV) / (nF + 1)'),
  derivado('gC', 'Vão entre as varetas da cabeceira', '(vC - nC * wV) / (nC + 1)'),
  derivado('vE', 'Comprimento do estrado', `L - ${2 * ESP + 20}`),
  derivado('nR', 'Ripas do estrado', 'ceil((vE + 55) / 115)'),
  derivado('gR', 'Vão entre as ripas do estrado', '(vE - nR * 60) / (nR - 1)'),
  derivado('hInt', 'Do estrado ao topo da grade', 'A - zEst'),
  derivado('hLivre', 'Do colchão ao topo da grade', 'A - zEst - hCol'),
];

/** Regras de segurança conferidas a cada mudança de medida (a condição verdadeira acende o erro). */
const verificacoes: Verificacao[] = [
  { id: 'vaoDaGrade', severidade: 'erro', condicao: 'min(gF, gC) < 45 || max(gF, gC) > 60', mensagem: 'O vão entre as varetas tem de ficar entre 45 e 60 mm.' },
  { id: 'alturaInterna', severidade: 'erro', condicao: 'hInt < (estrado == "baixo" ? 600 : 300)', mensagem: 'A grade está baixa: são 600 mm acima do estrado na posição baixa e 300 mm nas outras.' },
  { id: 'alturaColchao', severidade: 'erro', condicao: 'hLivre < (estrado == "baixo" ? 480 : 180)', mensagem: 'O colchão está alto: a grade tem de passar 480 mm dele na posição baixa e 180 mm nas outras.' },
  { id: 'estradoRipado', severidade: 'erro', condicao: 'gR > 60', mensagem: 'O vão entre as ripas do estrado passa de 60 mm.' },
];

/** Colchão de espuma: com lençol de elástico, liso e sem vivo; sem ele, com o vivo da costura em cima e embaixo. Nada solto em cima. */
function corposDoColchao(): Corpo[] {
  const w = `(L - ${2 * ESP + 10})`;
  const d = `(P - ${2 * ESP + 10})`;
  const vivo = (id: string, nome: string, z: string): Corpo => ({
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: `${w} + 2`, altura: `${d} + 2`, espessura: '7', raioCanto: '29' }, comprimento: '7', arredondarArestas: '3' },
    quadro: { origem: ['L / 2', 'P / 2', z] }, material: ALGODAO, quando: 'colchao && !lencol',
  });
  return [
    caixa('colchaoLencol', 'Colchão com lençol de elástico', 'L / 2', 'P / 2', 'zEst', w, d, 'hCol', '32', '22', ACAB_LENCOL, { quando: 'colchao && lencol' }),
    caixa('colchaoCorpo', 'Colchão de espuma', 'L / 2', 'P / 2', 'zEst', w, d, 'hCol', '28', '8', ALGODAO, { quando: 'colchao && !lencol' }),
    vivo('colchaoVivoB', 'Vivo de baixo do colchão', 'zEst + 8'),
    vivo('colchaoVivoC', 'Vivo de cima do colchão', 'zEst + hCol - 15'),
  ];
}

const partes = madeirasDoBerco(CAMA);

const BERCO: Familia = nova({
  id: 'fam_berco',
  nome: 'Berço de grades',
  categoria: 'mobiliario',
  descricao: 'Berço de madeira de grades fixas, montado como na marcenaria: cabeceira e peseira de montantes e travessas, grades laterais de varetas encaixadas, estrado ripado em três alturas e colchão com lençol de elástico. O número de varetas se ajusta à medida e mantém o vão entre 45 e 60 mm. Vira mini cama sem a grade da frente.',
  parametros,
  pecas: [
    ...pecasDe(partes),
    ...varetasPeca(CAMA),
    bloco('colchao', 'Colchão de espuma D18', `${ESP + 5}`, `${ESP + 5}`, 'zEst', `L - ${2 * ESP + 10}`, `P - ${2 * ESP + 10}`, 'hCol', ACAB_LENCOL, { quando: 'colchao' }),
    bloco('rodizio', 'Rodízio de 75 mm', `i <= 2 ? 0 : L - ${ESP}`, 'i == 1 || i == 3 ? 2 : P - 52', '0', `${ESP}`, '50', 'zP', 'comp_preto_fosco', { quando: 'rodizios', repetir: '4' }),
  ],
  corpos: [...corposDoColchao(), ...corposDe(partes), ...corposDoBerco(CAMA)],
  ferragens: [
    { id: 'minifix', nome: 'Parafuso allen M6 × 50 com porca cilíndrica (grades e estrado)', quantidade: `(${CAMA} ? 6 : 8) + 4` },
    { id: 'cavilha', nome: 'Cavilha 8 × 30 (duas por ponta nas cabeceiras, uma nas grades e no estrado)', quantidade: `16 + (${CAMA} ? 6 : 8) + 6` },
    { id: 'pe', nome: 'Sapata de feltro', quantidade: '4', quando: '!rodizios' },
    { id: 'pe_roldana_75', nome: 'Rodízio de 75 mm (dois com trava)', quantidade: '4', quando: 'rodizios' },
  ],
  tipos: [
    { id: 'nacional', nome: 'Nacional, colchão 130 × 60, estrado baixo', valores: { L: 1360, P: 660, A: 900, estrado: 'baixo', cabeceira: 'painel' } },
    { id: 'recem_nascido', nome: 'Nacional, colchão 130 × 60, estrado alto', valores: { L: 1360, P: 660, A: 900, estrado: 'alto', cabeceira: 'painel' } },
    { id: 'americano', nome: 'Americano, colchão 130 × 70, grade dos quatro lados', valores: { L: 1360, P: 760, A: 950, cabeceira: 'grade', hCol: 120 } },
    { id: 'mini', nome: 'Mini berço, colchão 88 × 38, com rodízios', valores: { L: 940, P: 440, A: 880, estrado: 'alto', hCol: 70, rodizios: true } },
    { id: 'mini_cama', nome: 'Mini cama 130 × 60 (sem a grade da frente)', valores: { L: 1360, P: 660, A: 900, uso: 'mini_cama', cabeceira: 'painel' } },
  ],
  tipoPadrao: 'nacional',
});

export const FAMILIA_BERCO: Familia = comCorposNo3d({
  ...BERCO,
  verificacoes,
  simbolos: [simboloPlantaMovel([['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], [
    linha(`${ESP}`, '0', `${ESP}`, 'P'), linha(`L - ${ESP}`, '0', `L - ${ESP}`, 'P'),
    linha(`${ESP}`, `P - ${ESP}`, `L - ${ESP}`, `P - ${ESP}`), linha(`${ESP}`, `${ESP}`, `L - ${ESP}`, `${ESP}`),
    areaSuave('45', '45', 'L - 90', 'P - 90', '45'),
  ])],
});

/** Berço de grades. */
export const BERCOS: Familia[] = [FAMILIA_BERCO];
