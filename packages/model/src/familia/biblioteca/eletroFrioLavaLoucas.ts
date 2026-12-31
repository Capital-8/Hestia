import type { Corpo } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { botaoGiratorio, CINZA, corpoLivre, FINO, frente, gabinete, GRAFITE, INOX, LED, MEDIO, moldura, PRETO, quatroPes, VISOR } from './eletroFormas.ts';
import { carcaca } from './eletroFrioApoio.ts';
import { linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Lava-louças de piso: carcaça de chapa com recuo do rodapé, tampo solto por cima, porta de altura quase total com almofada
 * estampada, testeira de comando com puxador em concha, junta de borracha e pés reguláveis.
 * Profundidades (y, mm): manopla 0..16, testeira e porta 17..60, junta 59..66, carcaça 65..P-14, rodapé recuado em 92.
 */

const GALV = 'comp_aco_galv';
const PORTA_Z = '98';
/** Base e altura da testeira (painel de comando). */
const TEST_Z = 'A - 156';
const TEST_H = '122';
const EIXO_Z = 'A - 96';
const CONCHA_W = 'L * 0.34';

const testeira = (): Corpo[] => [
  corpoLivre('testeira', 'Testeira de comando', {
    tipo: 'extrusao', comprimento: '43', arredondarArestas: '4',
    perfil: {
      tipo: 'contorno', externo: { tipo: 'retangulo', largura: 'L - 2', altura: TEST_H, raio: '7' },
      furos: [{ tipo: 'retangulo', centro: ['0', '-6'], largura: CONCHA_W, altura: '58', raio: '20' }],
    },
  }, ['L / 2', '60', `${TEST_Z} + ${TEST_H} / 2`], 'acab', ['90', '0', '0']),
  frente('concha', 'Fundo do puxador em concha', `L / 2 - ${CONCHA_W} / 2 - 8`, `${TEST_Z} + 14`, `${CONCHA_W} + 16`, '86', '59', '8', '20', '0', GRAFITE, MEDIO),
  // Comando à direita: vidro preto com visor, três toques e iniciar.
  frente('vidroComando', 'Vidro do comando', 'L * 0.695', `${EIXO_Z} - 21`, 'L * 0.265', '42', '20', '4.2', '6', '0.8', GRAFITE, MEDIO),
  frente('visor', 'Visor digital', 'L * 0.71', `${EIXO_Z} - 12`, 'L * 0.085', '24', '17', '1.8', '2', '0', VISOR, MEDIO),
  moldura('digito', 'Dígito', 'L * 0.7525 - 24 + 12 * i + (i > 1 ? 3 : 0)', `${EIXO_Z} - 7`, '7', '14', '1.4', '16', '1.4', '1', '0', LED, { ...FINO, repetir: '2' }),
  frente('tecla', 'Tecla de programa', 'L * (0.773 + 0.034 * i)', `${EIXO_Z} - 6`, 'L * 0.025', '12', '17', '1.9', '3', '0', CINZA, { ...MEDIO, repetir: '3' }),
  frente('iniciar', 'Botão iniciar', 'L * 0.913', `${EIXO_Z} - 10`, 'L * 0.036', '20', '17', '2.4', '4', '0.8', INOX, MEDIO),
  ...botaoGiratorio('seletor', 'Seletor de programa', 'L * 0.17', EIXO_Z, '16.6', 44, 16, 'acab', LED),
  frente('indicador', 'Luz de etapa', 'L * 0.255', `${EIXO_Z} - 29 + 14 * i`, '5', '5', '18', '1.8', '2', '0', LED, { ...FINO, repetir: '3' }),
];

export const corposLavaLoucas = (): Corpo[] => [
  carcaca('gabinete', 'Carcaça de chapa', '3', 'L - 6', [
    ['100', '30'], ['P - 14', '30'], ['P - 14', 'A - 30'], ['65', 'A - 30'], ['65', '96'], ['100', '96'],
  ], '4', '4', 'acab'),
  gabinete('tampo', 'Tampo', '0', '19', 'A - 32', 'L', 'P - 19', '32', '8', '6', 'acab', { papel: 'tampa' }),
  frente('junta', 'Junta de borracha', '9', '104', 'L - 18', 'A - 144', '66', '7', '6', '1', PRETO),
  frente('folha', 'Porta', '1', PORTA_Z, 'L - 2', `${TEST_Z} - ${PORTA_Z} - 4`, '60', '41', '7', '4', 'acab'),
  frente('almofada', 'Almofada estampada da porta', '40', `${PORTA_Z} + 42`, 'L - 80', `${TEST_Z} - ${PORTA_Z} - 88`, '22', '5', '16', '2.5', 'acab', MEDIO),
  ...testeira(),
  frente('rodape', 'Rodapé recuado', '6', '14', 'L - 12', '84', '101', '9', '3', '1', GRAFITE),
  frente('costas', 'Chapa das costas', '18', '60', 'L - 36', 'A - 110', 'P - 12', '4', '6', '1', GALV),
  // Entrada de água e saída de esgoto: bocais que encostam na parede.
  corpoLivre('bocal', 'Bocal de água e de esgoto', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '26', segmentos: '20' }, comprimento: '14', arredondarArestas: '1' },
    ['i == 1 ? L * 0.2 : L * 0.8', 'P', '110'], CINZA, ['90', '0', '0'], { ...MEDIO, repetir: '2' }),
  ...quatroPes('32', '38', '48', '134', PRETO),
];

/** Planta: contorno do tampo, linha da porta e a sigla LL usual em prancha. */
export const simbolosLavaLoucas = (): Simbolo2D[] => [simboloPlantaMovel(retanguloSuave('0', '17', 'L', 'P - 17', '8'), [
  linha('0', '65', 'L', '65'),
  { tipo: 'texto', posicao: ['L / 2', '(P + 65) / 2'], texto: '"LL"', altura: 'min(L, P) * 0.26' },
])];
