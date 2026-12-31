import type { Corpo } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { CINZA, FINO, frente, FUME, GRAFITE, INOX, LED, MEDIO, moldura, PRETO, quatroPes, VISOR } from './eletroFormas.ts';
import { barraVertical, rasgosTras } from './eletroFrioApoio.ts';
import { areaSuave, linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Micro-ondas: caixa de chapa em U com dobras arredondadas, porta em sanduíche (moldura, vidro fumê, serigrafia preta e tela
 * metálica), painel de vidro com visor, teclado de 15 teclas e os botões cancelar e iniciar.
 * Profundidades (y, mm): puxador 0..14, porta e painel 32..58, caixa 60..P-14, tampa do ventilador até P.
 */

const GALV = 'comp_aco_galv';
/** Largura da porta e do painel (folga de 2 mm entre os dois). */
const PORTA = 'L * 0.76 - 1';
const X_PAINEL = 'L * 0.76 + 1';
const W_PAINEL = 'L * 0.24 - 1';
/** Passo das 5 linhas do teclado, entre os botões de baixo e o visor. */
const PASSO_Z = '(A - 158) / 5';

const porta = (): Corpo[] => [
  frente('portaFundo', 'Fundo da porta', '2', '16', `${PORTA} - 4`, 'A - 20', '58', '8', '6', '1', PRETO),
  // Fios da tela metálica atrás do vidro: um tom mais claro na janela, como no real.
  frente('tela', 'Fio da tela metálica', '58', '62 + 4 * (i - 1)', `${PORTA} - 116`, '1.4', '51', '4', '0', '0', CINZA, { ...FINO, repetir: 'floor((A - 112) / 4)' }),
  moldura('serigrafia', 'Faixa preta do vidro', '30', '44', `${PORTA} - 60`, 'A - 76', '26', '46', '2', '8', '0', PRETO, MEDIO),
  frente('vidro', 'Vidro da porta', '30', '44', `${PORTA} - 60`, 'A - 76', '43', '5', '6', '0', FUME),
  moldura('molduraPorta', 'Moldura da porta', '0', '12', PORTA, 'A - 14', '36', '51', '19', '9', '3', 'acab'),
];

const painel = (): Corpo[] => [
  frente('painelBase', 'Base do painel', X_PAINEL, '12', W_PAINEL, 'A - 14', '58', '26', '9', '3', 'acab'),
  frente('painelVidro', 'Painel de vidro preto', `${X_PAINEL} + 7`, '20', `${W_PAINEL} - 14`, 'A - 30', '34', '3', '6', '0.8', GRAFITE),
  frente('visor', 'Visor digital', `${X_PAINEL} + 14`, 'A - 58', `${W_PAINEL} - 28`, '32', '32', '1.8', '3', '0', VISOR, MEDIO),
  moldura('digito', 'Dígito', `${X_PAINEL} + (${W_PAINEL}) / 2 - 35 + 11 * i + (i > 2 ? 6 : 0)`, 'A - 50', '8', '16', '1.6', '31', '1.5', '1', '0', LED, { ...FINO, repetir: '4' }),
  frente('doisPontos', 'Dois-pontos', `${X_PAINEL} + (${W_PAINEL}) / 2 - 1`, 'A - 53 + 7 * i', '2', '2', '31', '1.5', '0', '0', LED, { ...FINO, repetir: '2' }),
  // Teclado: 3 colunas × 5 linhas, uma só tecla repetida.
  frente('tecla', 'Tecla', `${X_PAINEL} + (${W_PAINEL}) * (0.24 + 0.26 * (i - 1 - 3 * floor((i - 1) / 3))) - (${W_PAINEL}) * 0.1`, `84 + ${PASSO_Z} * floor((i - 1) / 3)`,
    `(${W_PAINEL}) * 0.2`, `min(18, ${PASSO_Z} * 0.62)`, '32', '1.8', '3', '0', CINZA, { ...MEDIO, repetir: '15' }),
  frente('cancelar', 'Botão cancelar', `${X_PAINEL} + 14`, '34', `(${W_PAINEL}) / 2 - 17`, '30', '32', '2.4', '5', '0.8', CINZA, MEDIO),
  frente('iniciar', 'Botão iniciar', `${X_PAINEL} + (${W_PAINEL}) / 2 + 3`, '34', `(${W_PAINEL}) / 2 - 17`, '30', '32', '2.4', '5', '0.8', INOX, MEDIO),
  frente('iniciarMarca', 'Marca do botão iniciar', `${X_PAINEL} + (${W_PAINEL}) * 0.75 - 9.5`, '47', '12', '4', '30', '0.9', '1.5', '0', LED, FINO),
];

export const corposMicroondas = (): Corpo[] => [
  frente('caixa', 'Caixa de chapa', '1', '10', 'L - 2', 'A - 10', 'P - 14', 'P - 74', '10', '3', 'acab'),
  frente('quadro', 'Quadro frontal', '6', '16', 'L - 12', 'A - 22', '62', '6', '6', '0', PRETO),
  ...porta(),
  ...barraVertical('barra', 'Puxador', `${PORTA} - 18`, 'A * 0.17', 'A * 0.68', '36', INOX),
  ...painel(),
  // Rasgos de ventilação das duas laterais, perto do fundo (i ímpar = esquerda, par = direita).
  frente('rasgo', 'Rasgo de ventilação', 'i > 8 ? L - 3 : 0.4', 'A * 0.3 + 11 * (i > 8 ? i - 9 : i - 1)', '2.6', '4', 'P - 44', 'P * 0.2', '0', '0', PRETO, { ...FINO, repetir: '16' }),
  frente('ventilador', 'Tampa traseira do ventilador', 'L * 0.2', 'A * 0.2', 'L * 0.6', 'A * 0.6', 'P - 0.6', '14', '12', '3', GALV, MEDIO),
  rasgosTras('ventRasgo', 'Rasgo da tampa traseira', 'L * 0.24', 'L * 0.52', 'A * 0.2 + 18', 'floor((A * 0.6 - 30) / 14)', 3, 'P'),
  ...quatroPes('12', '26', '40', '86', PRETO),
];

/** Planta: caixa, linha da porta, divisa do painel, puxador e prato giratório tracejado. */
export const simbolosMicroondas = (): Simbolo2D[] => [simboloPlantaMovel(retanguloSuave('0', '32', 'L', 'P - 32', '8'), [
  linha('0', '58', 'L', '58'),
  linha('L * 0.76', '32', 'L * 0.76', '58'),
  areaSuave('L * 0.76 - 31', '0', '24', '14', '6'),
  linha('L * 0.76 - 19', '14', 'L * 0.76 - 19', '32'),
  { tipo: 'circulo', centro: ['L * 0.38', '(P + 58) / 2'], raio: 'min(L * 0.3, (P - 110) / 2)', tracejado: true },
])];
