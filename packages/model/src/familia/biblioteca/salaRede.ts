import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Ponto2 } from '../tiposCorpo.ts';
import type { Primitivo2D } from '../tiposRepresentacao.ts';
import { comForma } from './eletroFormas.ts';
import { calc, medida, opcao, simNao } from './geradoresApoio.ts';
import { areaSuave, linha, simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, nova } from './novosApoio.ts';
import { corposRede } from './salaRedeCorpos.ts';

/*
 * REDE DE DORMIR de algodão, vazia, pendurada pelos punhos em dois ganchos (peça comprada pronta).
 * De ficha de produto: rede casal Sol a Sol (pano 2550 × 1600 mm, 4150 mm de punho a punho, 20 pares de cordas, cabeceira com
 * duas tiras costuradas, ganchos de 2,90 a 3,60 m entre si e a 1,90 m do piso); rede de descanso de 3,40 m (pano 2200 × 1450 mm);
 * rede Tanga King (pano 3000 × 1650 mm, punho de 750 mm, 4500 mm no total); gancho de sobrepor de 50 × 32 × 43 mm; suporte de
 * madeira maciça de 3830 × 1100 × 1780 mm com 3510 mm entre os ganchos. A flecha sai do comprimento da rede e do vão (parábola):
 * com as medidas do fabricante a rede ocupada fica de 0,4 a 0,9 m do piso, e a vazia um pouco acima.
 * Estimativas: largura da rede vazia, franzido, desenho das listras e da renda, seções e mão-francesa do suporte. Medidas em mm.
 */

const SUP = 'fixacao == "suporte"';
const FIXACOES: ReadonlyArray<readonly [string, string]> = [['parede', 'Ganchos de parede'], ['suporte', 'Suporte de chão em madeira']];
const TECIDOS: ReadonlyArray<readonly [string, string]> = [
  ['comp_tecido_algodao', 'Algodão cru'],
  ['comp_tecido_linho', 'Areia claro'],
  ['comp_tecido_la', 'Cinza-bege'],
  ['comp_tecido_chenille', 'Areia'],
  ['comp_tecido_camurca', 'Caramelo'],
  ['comp_tecido_veludo', 'Roxo'],
  ['comp_tecido_blackout', 'Preto'],
];

const PARAMETROS: Parametro[] = [
  medida('L', 'Distância entre as paredes dos ganchos (ou comprimento do suporte)', 3200, 2400, 3900, 10),
  medida('A', 'Altura dos ganchos', 1900, 1700, 2200, 10),
  medida('P', 'Largura da rede pendurada (ou do pé do suporte)', 900, 600, 1200, 10),
  opcao('fixacao', 'Fixação', 'parede', FIXACOES),
  medida('comp', 'Comprimento da rede, de punho a punho', 4150, 3400, 4600, 10),
  medida('cPunho', 'Comprimento do punho', 800, 550, 900, 10),
  simNao('varanda', 'Varandas (renda lateral)', true),
  opcao('acabPano', 'Tecido do pano', 'comp_tecido_algodao', TECIDOS),
  opcao('acabListra', 'Cor das listras (a mesma do pano = rede lisa)', 'comp_tecido_camurca', TECIDOS),
  opcao('acabVaranda', 'Cor das varandas', 'comp_tecido_algodao', TECIDOS),
  opcao('acabPunho', 'Cor das cordas', 'comp_tecido_algodao', TECIDOS),
  opcao('acabFerragem', 'Ganchos', 'comp_aco_galv', [['comp_aco_galv', 'Aço zincado'], ['comp_aco_preto_fosco', 'Preto']]),
  opcao('acabSuporte', 'Madeira do suporte', 'comp_freijo', [['comp_freijo', 'Madeira média'], ['comp_carvalho', 'Madeira clara'], ['comp_nogueira', 'Madeira escura']]),
  calc('xG', 'Recuo do apoio do punho', `${SUP} ? 160 : 27`),
  calc('zG', 'Cota do apoio do punho', 'A - 22'),
  calc('wR', 'Largura da rede', `${SUP} ? P * 0.8 : P`),
  calc('dG', 'Vão da rede', 'L - 2 * xG'),
  calc('flecha', 'Flecha da rede vazia', 'clamp(sqrt(0.375 * dG * max(0, comp - dG)), dG * 0.12, zG - 250)'),
  calc('zB', 'Altura do ponto mais baixo ao piso', 'zG - flecha'),
  calc('xA', 'Começo do pano', 'xG + cPunho / sqrt(1 + pow(3.3 * flecha / dG, 2))'),
  calc('Hp', 'Altura do pano pendurado', 'max(flecha * pow(1 - 2 * (xA - xG) / dG, 2) / 0.75, 480)'),
  calc('zE', 'Cota da cabeceira', 'zB + 0.75 * Hp'),
  calc('dC', 'Comprimento da corda do meio', 'sqrt(pow(xA - xG, 2) + pow(zG - zE, 2))'),
  calc('cu', 'Direção da corda em x', '(xA - xG) / dC'),
  calc('su', 'Direção da corda em z', '(zG - zE) / dC'),
  calc('xP', 'Eixo do pé do suporte', 'L * 0.21'),
  calc('gM', 'Inclinação do montante (graus)', 'atan((xP - 57) / (A - 150))'),
  calc('cM', 'Comprimento da régua do montante', '(A - 150) / cos(gM)'),
  calc('gB', 'Inclinação da mão-francesa (graus)', 'atan((290 + 430 * tan(gM)) / 414)'),
  calc('cB', 'Comprimento da mão-francesa', '414 / cos(gB)'),
];

/** A mesma peça nas duas pontas: `x` é o canto da esquerda e `larg` a largura em x. */
const par = (id: string, nome: string, x: string, larg: string, peca: (id: string, nome: string, x: string) => Peca): Peca[] =>
  [peca(`${id}E`, `${nome} (esquerda)`, x), peca(`${id}D`, `${nome} (direita)`, `L - (${x}) - (${larg})`)];

const SO_SUP = { quando: SUP };
const PECAS: Peca[] = [
  bloco('pano', 'Pano da rede, com varandas', 'xA', '(P - wR) / 2', 'zB', 'L - 2 * xA', 'wR', 'Hp', 'acabPano'),
  ...par('punho', 'Punho de cordas', 'xG + 16', 'xA - xG - 16', (id, nome, x) => bloco(id, nome, x, 'P / 2 - wR * 0.28', 'zE', 'xA - xG - 16', 'wR * 0.56', 'A - 50 - zE', 'acabPunho')),
  ...par('armador', 'Gancho (armador)', 'xG - 27', '43', (id, nome, x) => bloco(id, nome, x, 'P / 2 - 16', 'A - 50', '43', '32', '50', 'acabFerragem')),
  ...par('peSuporte', 'Pé do suporte', 'xP - 45', '90', (id, nome, x) => bloco(id, nome, x, '0', '0', '90', 'P', '70', 'acabSuporte', SO_SUP)),
  bloco('vigaSuporte', 'Viga do suporte', 'xP - 100', 'P / 2 - 35', '70', 'L - 2 * xP + 200', '70', '90', 'acabSuporte', SO_SUP),
  ...par('montante', 'Montante do suporte', '0', '133', (id, nome, x) => bloco(id, nome, x, 'P / 2 - 70', '160', '133', '140', 'A - 160', 'acabSuporte', SO_SUP)),
];

// ───────────────────────── planta: o fuso do pano, os punhos em leque e os ganchos ─────────────────────────

/** Meia largura do pano em planta (fração de `wR`) ao longo do comprimento: [percurso, fração]. */
const FUSO: ReadonlyArray<readonly [number, number]> = [[0, 0.25], [0.06, 0.32], [0.15, 0.38], [0.3, 0.435], [0.5, 0.455], [0.7, 0.435], [0.85, 0.38], [0.94, 0.32], [1, 0.25]];
const noFuso = (s: number, f: number | string): Ponto2 => [`xA + (L - 2 * xA) * ${s}`, `P / 2 + wR * ${f}`];
const ponta = (x: string): Ponto2 => [x, 'P / 2'];
const curva = (k: number, tracejado = false): Primitivo2D => ({ tipo: 'polilinha', pontos: FUSO.map(([s, f]) => noFuso(s, `${f} * ${k}`)), ...(tracejado ? { tracejado } : {}) });
const contorno = (): Ponto2[] => [...FUSO.map(([s, f]) => noFuso(s, -f)), ...[...FUSO].reverse().map(([s, f]) => noFuso(s, f))];
const leque = (): Primitivo2D[] => [-0.25, -0.125, 0, 0.125, 0.25].flatMap((f): Primitivo2D[] => [
  { tipo: 'linha', de: ponta('xG + 90'), ate: noFuso(0, f) },
  { tipo: 'linha', de: ponta('L - xG - 90'), ate: noFuso(1, f) },
]);
const internos = (): Primitivo2D[] => [
  curva(0.45), curva(-0.45), ...leque(),
  linha('xG', 'P / 2', 'xG + 90', 'P / 2'), linha('L - xG', 'P / 2', 'L - xG - 90', 'P / 2'),
  areaSuave('xG - 27', 'P / 2 - 16', '43', '32', '4'), areaSuave('L - xG - 16', 'P / 2 - 16', '43', '32', '4'),
];
const doSuporte = (): Primitivo2D[] => ['xP - 45', 'L - xP - 45'].flatMap((x): Primitivo2D[] => [
  { tipo: 'polilinha', pontos: [[x, 'P / 2 - wR * 0.3'], [x, '0'], [`${x} + 90`, '0'], [`${x} + 90`, 'P / 2 - wR * 0.3']] },
  { tipo: 'polilinha', pontos: [[x, 'P / 2 + wR * 0.3'], [x, 'P'], [`${x} + 90`, 'P'], [`${x} + 90`, 'P / 2 + wR * 0.3']] },
]).concat([areaSuave('0', 'P / 2 - 70', '133', '140', '6'), areaSuave('L - 133', 'P / 2 - 70', '133', '140', '6')]);

const FAMILIA_REDE: Familia = {
  ...comForma(nova({
    id: 'fam_rede',
    nome: 'Rede de dormir',
    categoria: 'mobiliario',
    ifc: { classe: 'IFCFURNITURE' },
    descricao: 'Rede de dormir brasileira de algodão, vazia, com pano franzido e listrado, cordas em leque, punhos com olhal e varandas de renda, presa em ganchos de parede ou em suporte de madeira. A flecha acompanha o comprimento da rede e a distância entre os ganchos. Peça comprada pronta.',
    parametros: PARAMETROS,
    pecas: PECAS,
    tipos: [
      { id: 'solteiro', nome: 'Solteiro, rede de 3,40 m (ganchos a 2,60 m)', valores: { L: 2600, P: 800, comp: 3400, cPunho: 600, varanda: false, acabListra: 'comp_tecido_la' } },
      { id: 'casal', nome: 'Casal, rede de 4,15 m com varandas (ganchos a 3,20 m)', valores: {} },
      { id: 'king', nome: 'Casal grande, rede de 4,50 m lisa (ganchos a 3,50 m)', valores: { L: 3500, P: 1000, comp: 4500, cPunho: 750, acabListra: 'comp_tecido_algodao' } },
      { id: 'suporte', nome: 'Casal com suporte de madeira (3830 × 1100 × 1780)', valores: { L: 3830, A: 1780, P: 1100, fixacao: 'suporte' } },
    ],
    tipoPadrao: 'casal',
  }), corposRede(), [
    simboloPlantaMovel(contorno(), internos(), 'fixacao == "parede"'),
    { ...simboloPlantaMovel(contorno(), [...internos(), ...doSuporte()], SUP), id: 'plantaSuporte', nome: 'Planta com suporte' },
  ]),
  verificacoes: [
    { id: 'vao', severidade: 'aviso', condicao: 'dG / comp < 0.68 || dG / comp > 0.9', mensagem: 'Distância entre os ganchos fora do recomendado: use de 70% a 87% do comprimento da rede.' },
    { id: 'baixa', severidade: 'aviso', condicao: 'zB < 450', mensagem: 'A rede vazia está baixa demais: com uma pessoa ela deve ficar de 30 a 50 cm do piso.' },
  ],
};

export const REDES: Familia[] = [FAMILIA_REDE];
