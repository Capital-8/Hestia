import type { Corpo, Ponto2 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { botaoGiratorio, CINZA, corpoLivre, disco, FINO, frente, gabinete, GRAFITE, LED, MEDIO, moldura, perfilDeFrente, PRETO, quatroPes } from './eletroFormas.ts';
import { carcaca } from './eletroFrioApoio.ts';
import { linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Lava-louças de piso com a aparência da Bosch SMS24AW02E: porta lisa com cava de pega sob a testeira, liga e desliga à esquerda,
 * seletor, visor e três teclas à direita, rodapé de chapa e tampo solto por cima.
 * Profundidades (y, mm): manopla 0..16, testeira e porta 17..60, junta 59..66, carcaça 65..P-14, rodapé em 28.
 */

const GALV = 'comp_aco_galv';
const PORTA_Z = '98';
/** Base e altura da testeira (painel de comando). */
const TEST_Z = 'A - 144';
const TEST_H = '110';
const EIXO_Z = 'A - 82';
/** Porta: do rodapé até 4 mm abaixo da testeira, com a cava da pega no meio da borda de cima. */
const PORTA_H = `(${TEST_Z} - ${PORTA_Z} - 4)`;
const CAVA_W = 'L * 0.3';
const CAVA_H = 34;

/** Contorno da porta com a cava em meia elipse (15 pontos). */
const PERFIL_PORTA: Ponto2[] = [
  ['-L / 2 + 1', `-${PORTA_H} / 2`], ['L / 2 - 1', `-${PORTA_H} / 2`], ['L / 2 - 1', `${PORTA_H} / 2`],
  ...Array.from({ length: 15 }, (_, k): Ponto2 => {
    const a = (Math.PI * k) / 14; // units-ok: passo do desenho da meia elipse, dado fixo
    return [`${CAVA_W} / 2 * ${Math.cos(a).toFixed(4)}`, `${PORTA_H} / 2 - ${(CAVA_H * Math.sin(a)).toFixed(2)}`];
  }),
  ['-L / 2 + 1', `${PORTA_H} / 2`],
];

const testeira = (): Corpo[] => [
  frente('testeira', 'Testeira de comando', '1', TEST_Z, 'L - 2', TEST_H, '60', '43', '7', '4', 'acab'),
  // Pega em concha: aba na borda de baixo da testeira e a cava estampada na porta.
  frente('pega', 'Aba da pega', `L / 2 - ${CAVA_W} / 2 - 6`, TEST_Z, `${CAVA_W} + 12`, '15', '24', '15', '5', '3', 'acab', MEDIO),
  frente('concha', 'Fundo da cava da pega', `L / 2 - ${CAVA_W} / 2 - 8`, `${TEST_Z} - ${CAVA_H + 10}`, `${CAVA_W} + 16`, `${CAVA_H + 16}`, '59', '8', '6', '0', CINZA, MEDIO),
  disco('ligar', 'Botão liga e desliga', 'L * 0.12', EIXO_Z, '18', '20', '3.5', '1', CINZA, MEDIO),
  disco('ligarMarca', 'Botão liga e desliga: luz', 'L * 0.12', `${EIXO_Z} - 20`, '18', '4', '1.6', '0', LED, FINO),
  ...botaoGiratorio('seletor', 'Seletor de programa', 'L * 0.76', EIXO_Z, '17.6', 42, 16, 'acab', GRAFITE),
  frente('vidroComando', 'Vidro do visor', 'L * 0.838', `${EIXO_Z} - 28`, 'L * 0.055', '56', '18', '2.6', '4', '0.6', PRETO, MEDIO),
  moldura('digito', 'Dígito', 'L * 0.8655 - 20 + 11 * i', `${EIXO_Z} + 6`, '7', '13', '1.4', '15.6', '1', '1', '0', LED, { ...FINO, repetir: '2' }),
  frente('indicador', 'Luz de etapa', 'L * 0.8655 - 2', `${EIXO_Z} - 26 + 8 * i`, '4', '3', '15.6', '1', '1', '0', LED, { ...FINO, repetir: '2' }),
  disco('tecla', 'Tecla de programa', 'L * 0.93', `${EIXO_Z} - 40 + 20 * i`, '18', '13', '2.6', '0.8', CINZA, { ...MEDIO, repetir: '3' }),
];

export const corposLavaLoucas = (): Corpo[] => [
  carcaca('gabinete', 'Carcaça de chapa', '3', 'L - 6', [
    ['100', '30'], ['P - 14', '30'], ['P - 14', 'A - 30'], ['65', 'A - 30'], ['65', '96'], ['100', '96'],
  ], '4', '4', 'acab'),
  gabinete('tampo', 'Tampo', '0', '19', 'A - 30', 'L', 'P - 19', '30', '8', '5', 'acab', { papel: 'tampa' }),
  frente('juntaTampo', 'Vão escuro sob o tampo', '4', 'A - 36', 'L - 8', '8', '64', '34', '0', '0', PRETO),
  frente('junta', 'Junta de borracha', '9', '104', 'L - 18', 'A - 144', '66', '7', '6', '1', PRETO),
  perfilDeFrente('folha', 'Porta', { tipo: 'poligono', pontos: PERFIL_PORTA }, 'L / 2', `${PORTA_Z} + ${PORTA_H} / 2`, '60', '41', '4', 'acab'),
  ...testeira(),
  frente('vaoRodape', 'Vão escuro sob a porta', '6', '88', 'L - 12', '12', '64', '20', '0', '0', PRETO),
  frente('rodape', 'Rodapé de chapa', '5', '14', 'L - 10', '77', '100', '72', '4', '2', 'acab'),
  frente('costas', 'Chapa das costas', '18', '60', 'L - 36', 'A - 110', 'P - 12', '4', '6', '1', GALV),
  // Entrada de água e saída de esgoto: bocais que encostam na parede.
  corpoLivre('bocal', 'Bocal de água e de esgoto', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '26', segmentos: '20' }, comprimento: '14', arredondarArestas: '1' },
    ['i == 1 ? L * 0.2 : L * 0.8', 'P', '110'], CINZA, ['90', '0', '0'], { ...MEDIO, repetir: '2' }),
  ...quatroPes('32', '38', '48', '60', PRETO),
];

/** Planta: contorno do tampo, linha da porta e a sigla LL usual em prancha. */
export const simbolosLavaLoucas = (): Simbolo2D[] => [simboloPlantaMovel(retanguloSuave('0', '17', 'L', 'P - 17', '8'), [
  linha('0', '65', 'L', '65'),
  { tipo: 'texto', posicao: ['L / 2', '(P + 65) / 2'], texto: '"LL"', altura: 'min(L, P) * 0.26' },
])];
