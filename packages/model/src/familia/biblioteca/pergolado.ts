import type { Familia, Parametro, Peca } from '../tipos.ts';
import { opcao } from './geradoresApoio.ts';
import { booleano, comprimento, derivado, enumerado, inteiro, nova } from './novosApoio.ts';
import { corposFerragensPergolado } from './pergoladoFerragens.ts';
import { barra, type LadoMao, MAD, MAOS, type Medidas, pilarX, pilarV, POS_CAIBRO } from './pergoladoFormas.ts';
import { simbolosPergolado } from './pergoladoSimbolos.ts';

/*
 * Pergolado de madeira montado como na carpintaria: pilares sobre sapata metálica, vigas mestras (duas pranchas abraçando o
 * pilar, ou uma só presa num garfo de aço), caibros atravessados por cima, mãos-francesas e parafusos passantes com arruela e
 * porca. Cada pau entra na lista de corte com a medida bruta; entalhe e ponta cortada ficam só no corpo 3D.
 *
 * REFERÊNCIA (páginas lidas em 01/01/2027):
 * - Seções usuais: pilares 15 × 15 e 20 × 20, caibros 5 × 10, 5 × 15 e 8 × 15, ripas 2,5 × 4 cm (madeirasamoraes.com.br/pergolados);
 *   pranchas 5 × 15 e 5 × 20 em barras de até 7 m (laporta.com.br, cumaru bruto); viga 8 × 20 (saraivadm.com.br).
 * - Pilar fora do chão, em base metálica, e vão de até 3 m na viga simples 6 × 12, acima disso viga dupla; caibros a cada 50 cm
 *   (guiareforma.com, calculadora de pergolado). Base de aço com altura regulável de 2 a 16 cm (deckdeck.com.br).
 * - Viga dupla com parafuso passante de 1/2", arruela e porca, balanço igual dos dois lados e ponta decorativa com o lado mais
 *   comprido em cima (extremehowto.com e thisoldhouse.com, guias de montagem de pergolado).
 * ESTIMATIVA (conferir): entalhe de 20 mm, desenho das pontas, seção e esquadro da mão-francesa, chapas de aço de 5 e 8 mm e
 * posição dos parafusos. O pergolado não é calculado aqui: vão e seção são de quem assina a estrutura.
 */

const numerado = (id: string, nome: string, padrao: number, opcoes: ReadonlyArray<readonly [number, string]>): Parametro => ({
  id, nome, tipo: 'enum', escopo: 'instancia', padrao, grupo: 'Construção', opcoes: opcoes.map(([valor, rotulo]) => ({ valor, rotulo })),
});

const parametros: Parametro[] = [
  comprimento('L', 'Largura total', 3000, 2000, 7000, 50),
  comprimento('P', 'Profundidade total', 3000, 2000, 7000, 50),
  comprimento('A', 'Altura total', 2600, 2200, 3500, 10),
  enumerado('apoio', 'Apoio', 'livre', [['livre', 'Solto, pilares dos dois lados'], ['parede', 'Encostado na parede (fundo)']]),
  enumerado('sentido', 'Sentido das vigas', 'largura', [['largura', 'Ao longo da largura'], ['profundidade', 'Ao longo da profundidade']]),
  inteiro('pilaresPorViga', 'Pilares em cada viga', 2, 2, 4),
  numerado('secPilar', 'Pilar', 150, [[100, '10 × 10 cm'], [120, '12 × 12 cm'], [150, '15 × 15 cm'], [200, '20 × 20 cm']]),
  enumerado('viga', 'Viga mestra', 'dupla', [['dupla', 'Dupla, abraçando o pilar'], ['simples', 'Simples, em garfo de aço']]),
  enumerado('secViga', 'Seção da viga', 's50x150', [['s50x150', '5 × 15 cm'], ['s50x200', '5 × 20 cm'], ['s80x150', '8 × 15 cm'], ['s80x200', '8 × 20 cm']]),
  enumerado('secCaibro', 'Seção do caibro', 's50x100', [['s50x100', '5 × 10 cm'], ['s50x150', '5 × 15 cm'], ['s80x150', '8 × 15 cm']]),
  comprimento('espCaibro', 'Distância entre caibros (máxima)', 500, 250, 800, 10),
  enumerado('encaixe', 'Apoio do caibro', 'entalhe', [['entalhe', 'Entalhado sobre a viga'], ['cima', 'Por cima, com cantoneira']]),
  comprimento('balV', 'Balanço da viga', 350, 150, 800, 10),
  comprimento('balC', 'Balanço do caibro', 300, 150, 800, 10),
  enumerado('ponta', 'Corte das pontas', 'chanfro', [['chanfro', 'Chanfro'], ['concavo', 'Côncavo'], ['reto', 'Reto']]),
  booleano('maoFrancesa', 'Mão-francesa', true),
  comprimento('alcanceMao', 'Alcance da mão-francesa', 450, 300, 700, 10),
  booleano('ripado', 'Ripado por cima dos caibros', false),
  comprimento('espRipa', 'Distância entre ripas', 120, 110, 300, 5),
  comprimento('folgaPiso', 'Altura do pilar sobre o piso', 50, 30, 150, 5),
  opcao(MAD, 'Madeira', 'comp_freijo', [
    ['comp_freijo', 'Castanha (tom de cumaru)'], ['comp_carvalho', 'Clara (tom de eucalipto)'], ['comp_madeira_clara', 'Bem clara (tom de pinus tratado)'], ['comp_nogueira', 'Escura (tom de imbuia)'],
  ]),
  opcao('ferragem', 'Ferragens', 'comp_aco_galv', [['comp_aco_galv', 'Aço galvanizado'], ['comp_aco_preto_fosco', 'Aço pintado de preto']]),
  derivado('vx', 'Vigas ao longo da largura (1 = sim)', 'apoio == "parede" || sentido == "largura" ? 1 : 0'),
  derivado('compV', 'Comprimento da viga', 'vx == 1 ? L : P'),
  derivado('compC', 'Extensão dos caibros', 'vx == 1 ? P : L'),
  derivado('vb', 'Espessura da viga', 'secViga == "s50x150" || secViga == "s50x200" ? 50 : 80'),
  derivado('vh', 'Altura da viga', 'secViga == "s50x150" || secViga == "s80x150" ? 150 : 200'),
  derivado('cb', 'Espessura do caibro', 'secCaibro == "s80x150" ? 80 : 50'),
  derivado('ch', 'Altura do caibro', 'secCaibro == "s50x100" ? 100 : 150'),
  derivado('ent', 'Entalhe do caibro', 'encaixe == "entalhe" ? 20 : 0'),
  derivado('bv', 'Balanço da viga usado', 'min(balV, compV * 0.25)'),
  derivado('bc', 'Balanço do caibro usado', 'min(balC, compC * 0.25)'),
  derivado('feixe', 'Espessura do conjunto pilar e viga', 'viga == "dupla" ? secPilar + 2 * vb : secPilar'),
  derivado('vFrente', 'Face dos pilares da frente', 'bc + (feixe - secPilar) / 2'),
  derivado('vFundo', 'Face dos pilares de trás', 'compC - bc - (feixe + secPilar) / 2'),
  derivado('zc', 'Base dos caibros', 'A - ch - (ripado ? 25 : 0)'),
  derivado('zv', 'Base da viga', 'zc + ent - vh'),
  derivado('zTopo', 'Topo do pilar', 'viga == "dupla" ? zc : zv - 6'),
  derivado('filas', 'Filas de pilares', 'apoio == "parede" ? 1 : 2'),
  derivado('nPil', 'Pilares', 'filas * pilaresPorViga'),
  derivado('passoPil', 'Distância entre eixos de pilares', '(compV - 2 * bv - secPilar) / (pilaresPorViga - 1)'),
  derivado('vaoViga', 'Vão livre da viga', 'passoPil - secPilar'),
  derivado('nCaibros', 'Caibros', 'max(2, ceil((compV - 200 - cb) / espCaibro) + 1)'),
  derivado('passoC', 'Distância entre eixos dos caibros', '(compV - 200 - cb) / (nCaibros - 1)'),
  derivado('fimC', 'Fim dos caibros', 'apoio == "parede" ? compC - 10 : compC'),
  derivado('nRipas', 'Ripas', 'min(64, floor((fimC - 100) / espRipa) + 1)'),
  derivado('temMao', 'Cabe mão-francesa (1 = sim)', 'maoFrancesa && vaoViga >= 700 ? 1 : 0'),
  derivado('tMao', 'Espessura da mão-francesa', 'min(50, secPilar - 40)'),
  derivado('hMao', 'Largura da mão-francesa', '80'),
  derivado('cMao', 'Esquadro da mão-francesa', 'min(alcanceMao, vaoViga * 0.35) + (viga == "dupla" ? vh - ent : 0)'),
  derivado('zMao', 'Topo da mão-francesa', 'viga == "dupla" ? zc : zv'),
  derivado('nVaos', 'Vãos entre pilares', 'filas * (pilaresPorViga - 1)'),
  derivado('corte', 'Comprimento do corte da ponta da viga', 'ponta == "reto" ? 4 : min(vh * 1.05, bv - 40)'),
  derivado('corteC', 'Comprimento do corte da ponta do caibro', 'ponta == "reto" ? 4 : min(ch * 1.05, bc - 40)'),
];

const VX = 'vx == 1';
const PAREDE = 'apoio == "parede"';
const LIVRE = 'apoio == "livre"';
const DUPLA = 'viga == "dupla"';
const SIMPLES = 'viga == "simples"';
const nota = (...c: string[]): string => c.map((q) => `(${q})`).join(' && ');

/** Uma barra da lista de corte nos dois sentidos possíveis (a peça retangular não gira por fórmula; o corpo gira). */
function corteDeitado(id: string, nome: string, ao: 'viga' | 'caibro', m: Medidas, quando?: string, repetir?: string): Peca[] {
  const comum = { nome, papel: 'generica' as const, material: MAD, veio: 'a' as const, quando: '', ...(repetir === undefined ? {} : { repetir }) };
  const emX: Peca = { ...comum, id: `${id}X`, eixo: 'y', origem: [m.ini, m.trans, m.z], tamanho: [m.comp, m.alt], espessura: m.esp };
  const emY: Peca = { ...comum, id: `${id}Y`, eixo: 'x', origem: [m.trans, m.ini, m.z], tamanho: [m.comp, m.alt], espessura: m.esp };
  const comQuando = (p: Peca, sentido: string): Peca => ({ ...p, quando: quando === undefined ? sentido : nota(quando, sentido) });
  return [comQuando(emX, ao === 'viga' ? VX : 'vx == 0'), comQuando(emY, ao === 'viga' ? 'vx == 0' : VX)];
}

/*
 * Na lista de corte a viga (e o pilar da viga simples) aparece com a altura inteira, 20 mm abaixo do lugar: é o que o caibro
 * desce no entalhe. As caixas das peças não se atravessam e as medidas de corte ficam certas.
 */
const zVigaPeca = 'zv - ent';
const vigas = (id: string, nome: string, trans: string, quando: string): { pecas: Peca[]; corpo: ReturnType<typeof barra> } => ({
  pecas: corteDeitado(id, nome, 'viga', { ini: '0', trans, z: zVigaPeca, comp: 'compV', alt: 'vh', esp: 'vb' }, quando),
  corpo: barra(`${id}Corpo`, nome, 'viga', { ini: '0', trans, z: 'zv', comp: 'compV', alt: 'vh', esp: 'vb' }, { corte: 'corte', entalhes: [], quando }),
});
const VIGAS = [
  vigas('vigaFF', 'Viga mestra da frente, de fora', 'bc', DUPLA),
  vigas('vigaFD', 'Viga mestra da frente, de dentro', 'bc + vb + secPilar', DUPLA),
  vigas('vigaTD', 'Viga mestra de trás, de dentro', 'compC - bc - 2 * vb - secPilar', nota(DUPLA, LIVRE)),
  vigas('vigaTF', 'Viga mestra de trás, de fora', 'compC - bc - vb', nota(DUPLA, LIVRE)),
  vigas('vigaFS', 'Viga mestra da frente', 'bc + (secPilar - vb) / 2', SIMPLES),
  vigas('vigaTS', 'Viga mestra de trás', 'compC - bc - (secPilar + vb) / 2', nota(SIMPLES, LIVRE)),
];

const caibro = { ini: '0', trans: POS_CAIBRO, z: 'zc', comp: 'fimC', alt: 'ch', esp: 'cb' };
const ENTALHES: ReadonlyArray<readonly [string, string, string[], boolean]> = [
  ['DL', nota(DUPLA, LIVRE), ['bc', 'bc + vb + secPilar', 'compC - bc - 2 * vb - secPilar', 'compC - bc - vb'], false],
  ['SL', nota(SIMPLES, LIVRE), ['bc + (secPilar - vb) / 2', 'compC - bc - (secPilar + vb) / 2'], false],
  ['DP', nota(DUPLA, PAREDE), ['bc', 'bc + vb + secPilar'], true],
  ['SP', nota(SIMPLES, PAREDE), ['bc + (secPilar - vb) / 2'], true],
];

const PILAR: Peca = {
  id: 'pilar', nome: 'Pilar', papel: 'generica', eixo: 'x', material: MAD, veio: 'b', repetir: 'nPil',
  origem: [`${VX} ? ${pilarX('(i - 1)')} : ${pilarV('(i - 1)')}`, `${VX} ? ${pilarV('(i - 1)')} : ${pilarX('(i - 1)')}`, 'folgaPiso - (viga == "simples" ? ent : 0)'],
  tamanho: ['secPilar', 'zTopo - folgaPiso'], espessura: 'secPilar',
};

/** Mão-francesa na lista de corte: pau inteiro em pé na face do pilar, inclinado a 45° para dentro do vão. */
const pecaMao = (m: LadoMao, eixo: 'x' | 'y'): Peca => {
  const face = m.sinal === 1 ? m.face : `${m.face} - hMao`;
  const meio = `${m.meio} - tMao / 2`;
  const z = 'zMao - ent - 1 - cMao * 1.41421';
  return {
    id: `mao${m.id}${eixo === 'x' ? 'X' : 'Y'}`, nome: m.nome, papel: 'generica', eixo, material: MAD, veio: 'b', repetir: 'nVaos',
    origem: eixo === 'x' ? [face, meio, z] : [meio, face, z],
    tamanho: ['tMao', 'cMao * 1.41421'], espessura: 'hMao', inclinacao: String(45 * m.sinal),
    quando: nota('temMao == 1', eixo === 'x' ? VX : 'vx == 0'),
  };
};

const pecas: Peca[] = [
  {
    id: 'sapata', nome: 'Sapata metálica do pilar (comprada pronta)', papel: 'bloco', eixo: 'z', material: 'ferragem', veio: 'livre', repetir: 'nPil',
    origem: [`(${VX} ? ${pilarX('(i - 1)')} : ${pilarV('(i - 1)')}) - 40`, `(${VX} ? ${pilarV('(i - 1)')} : ${pilarX('(i - 1)')}) - 40`, '0'],
    tamanho: ['secPilar + 80', 'secPilar + 80'], espessura: 'folgaPiso - 20',
  },
  PILAR,
  ...VIGAS.flatMap((v) => v.pecas),
  ...corteDeitado('vigaParede', 'Viga de apoio na parede', 'viga', { ini: '0', trans: 'compC - vb', z: zVigaPeca, comp: 'compV', alt: 'vh', esp: 'vb' }, PAREDE),
  ...corteDeitado('caibro', 'Caibro', 'caibro', caibro, undefined, 'nCaibros'),
  ...MAOS.flatMap((m) => [pecaMao(m, 'x'), pecaMao(m, 'y')]),
  ...corteDeitado('ripa', 'Ripa da cobertura', 'viga', { ini: '50', trans: '50 + (i - 1) * espRipa - 20', z: 'A - 25', comp: 'compV - 100', alt: '25', esp: '40' }, 'ripado', 'nRipas'),
];

const corpos: NonNullable<Familia['corpos']> = [
  ...corposFerragensPergolado(),
  ...VIGAS.map((v) => v.corpo),
  barra('vigaParedeCorpo', 'Viga de apoio na parede', 'viga', { ini: '0', trans: 'compC - vb', z: 'zv', comp: 'compV', alt: 'vh', esp: 'vb' }, { quando: PAREDE, entalhes: [] }),
  ...ENTALHES.map(([sufixo, quando, entalhes, parede]) => barra(`caibro${sufixo}`, 'Caibro', 'caibro', caibro, { corte: 'corteC', entalhes, parede, quando, repetir: 'nCaibros' })),
  barra('ripaCorpo', 'Ripa da cobertura', 'viga', { ini: '50', trans: '50 + (i - 1) * espRipa - 20', z: 'A - 25', comp: 'compV - 100', alt: '25', esp: '40' }, { entalhes: [], quando: 'ripado', repetir: 'nRipas', aresta: '2' }),
];

export const FAMILIA_PERGOLADO: Familia = {
  ...nova({
    id: 'fam_pergolado',
    nome: 'Pergolado de madeira',
    categoria: 'decoracao',
    descricao:
      'Pergolado de madeira serrada, solto ou encostado na parede: pilares em sapata metálica que os afasta do piso, vigas mestras duplas abraçando o pilar (ou simples em garfo de aço) com parafusos passantes, caibros entalhados ou por cima, pontas cortadas, mão-francesa e ripado opcionais. As medidas são as de fora, com os balanços. O dimensionamento da estrutura é do responsável técnico.',
    parametros,
    pecas,
    conectores: [],
    tipos: [
      { id: 'p3x3', nome: 'Solto 3 × 3 m', valores: {} },
      { id: 'p4x3', nome: 'Solto 4 × 3 m', valores: { L: 4000, balV: 400, secViga: 's50x200', ponta: 'concavo' } },
      { id: 'garagem', nome: 'Garagem 3 × 5,5 m', valores: { P: 5500, A: 2700, sentido: 'profundidade', pilaresPorViga: 3, secViga: 's50x200', secCaibro: 's50x150', balC: 200 } },
      { id: 'parede', nome: 'Encostado na parede 4 × 3 m', valores: { L: 4000, apoio: 'parede', balV: 400, secViga: 's50x200', secCaibro: 's50x150' } },
      { id: 'ripado', nome: 'Solto 3 × 3 m com ripado', valores: { ripado: true, madeira: 'comp_carvalho', ferragem: 'comp_aco_preto_fosco' } },
      { id: 'simples', nome: 'Solto 3 × 2,5 m, viga simples', valores: { P: 2500, viga: 'simples', secViga: 's80x150', encaixe: 'cima', maoFrancesa: false, ponta: 'reto' } },
    ],
    tipoPadrao: 'p3x3',
  }),
  corpos,
  corposSubstituemPecas3d: true,
  simbolos: simbolosPergolado(),
  verificacoes: [
    { id: 'vaoGrande', severidade: 'aviso', condicao: 'vaoViga > 3200', mensagem: 'Vão da viga acima de 3,2 m: ponha mais um pilar ou aumente a seção, e confira com o responsável técnico.' },
  ],
  ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
};

/** Pergolados (estrutura de madeira de quintal). */
export const PERGOLADOS: readonly Familia[] = [FAMILIA_PERGOLADO];
