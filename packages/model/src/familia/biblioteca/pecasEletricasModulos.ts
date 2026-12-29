import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { alturaInstalacao, criarPecaEletrica, ligacoesParede, simboloCircular, simboloRetangular } from './pecasEletricasApoio.ts';
import { ALTURAS_PADRAO_ELETRICA } from './alturasPadraoEletrica.ts';
import { deEletrico, dimensao, parametroDnEletrico, parametroPotencia, parametroTensao } from './eletricaApoio.ts';
import {
  corposChapaPlaca,
  faceModulo,
  parametroLed,
  type JanelaPlaca,
  type OpcoesSlot,
} from './pecasEletricasPlacas.ts';
import { corposModuloPorTipo, corposPlacaComModulo, janelaDoModuloUnico } from './pecasEletricasModulosCorpos.ts';
import { simboloInterruptorEsquematico, simboloPontoComunicacaoEsquematico, simboloTomadaEsquematico } from './mepSimbolosEletrica.ts';
import { comOrientacaoECaixa } from './eletricaEncaixe.ts';

/*
 * Placas e módulos elétricos reais (ficha elet-placas-modulos; forma refeita na ficha elet-fix-placa-aparencia): famílias
 * novas dos módulos que faltavam (TV, dados RJ45, telefone, campainha/cigarra, dimerizador, sensor de presença, cego,
 * saída de cabo, interruptor bipolar e pulsador com luz) e a placa configurável 4×2/4×4 com até seis módulos escolhidos
 * por instância. Medidas típicas de mercado (conferir): placa 4×2 retrato = 76 × 114 mm, placa 4×4 = 114 × 114 mm, com raio
 * de canto 2,5 mm e chanfro de 1 mm. A face do módulo é branca em 127 V e vermelha em 220 V; o LED laranja é opcional
 * (`led`). A frente fica em −Y, a placa em −6..0 mm e a caixa reaproveitada (4×2/4×4) de y = 0 até y = P.
 */

const DIMENSOES_4X2 = { L: 76, A: 114, P: 50 } as const;

/** Parâmetros de uma placa de módulo de parede: DN, De, L, A, P, hInst, potência, tensão e LED opcional. */
function parametrosPlaca(hInst: number, potencia = 0, ledPadrao = false): Parametro[] {
  return [
    parametroDnEletrico([20, 25], 20),
    deEletrico(),
    dimensao('L', 'Largura', DIMENSOES_4X2.L),
    dimensao('A', 'Altura', DIMENSOES_4X2.A),
    dimensao('P', 'Profundidade', DIMENSOES_4X2.P),
    alturaInstalacao(hInst),
    parametroPotencia(potencia),
    parametroTensao(),
    parametroLed(ledPadrao),
  ];
}

/** Tipos por altura padrão da tabela única: baixa 0,30 m, média 1,10 m e alta 2,00 m. */
function tiposAltura(): Tipo[] {
  const alturas: Array<[Tipo['id'], string, number]> = [
    ['baixa', 'Baixa (0,30 m)', ALTURAS_PADRAO_ELETRICA.baixa],
    ['media', 'Média (1,10 m)', ALTURAS_PADRAO_ELETRICA.media],
    ['alta', 'Alta (2,00 m)', ALTURAS_PADRAO_ELETRICA.alta],
  ];
  return alturas.map(([id, nome, hInst]) => ({
    id,
    nome,
    valores: { DN: 20, L: DIMENSOES_4X2.L, A: DIMENSOES_4X2.A, P: DIMENSOES_4X2.P, hInst },
  }));
}

const SIMBOLO_TV: Simbolo2D = simboloPontoComunicacaoEsquematico('tv');
const SIMBOLO_DADOS: Simbolo2D = simboloPontoComunicacaoEsquematico('dados');
const SIMBOLO_TELEFONE: Simbolo2D = simboloPontoComunicacaoEsquematico('telefone');
const SIMBOLO_SENSOR: Simbolo2D = simboloPontoComunicacaoEsquematico('sensor');
const SIMBOLO_TOMADA: Simbolo2D = simboloTomadaEsquematico('simples');
const SIMBOLO_TECLA: Simbolo2D = simboloInterruptorEsquematico('simples');

/** Módulo tomada de TV em placa 4×2 branca fosca, com conector coaxial. */
export const FAMILIA_TOMADA_TV: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_tomada_tv',
  nome: 'Tomada de TV (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Tomada de TV em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~58% × 30%, conector coaxial de aro metálico, caixa traseira 4×2 reaproveitada e altura hInst (tipos baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('tv', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [SIMBOLO_TV],
}), '4x2');

/** Módulo tomada de dados RJ45 em placa 4×2, com janela e contatos dourados. */
export const FAMILIA_TOMADA_DADOS: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_tomada_dados',
  nome: 'Tomada de dados RJ45 (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Tomada de dados RJ45 em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~58% × 30%, módulo com janela escura e quatro contatos dourados visíveis, caixa traseira 4×2 reaproveitada e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('dados', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [SIMBOLO_DADOS],
}), '4x2');

/** Módulo tomada de telefone em placa 4×2. */
export const FAMILIA_TOMADA_TELEFONE: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_tomada_telefone',
  nome: 'Tomada de telefone (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Tomada de telefone em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~58% × 30%, módulo com janela e contatos, caixa traseira 4×2 reaproveitada e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('telefone', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [SIMBOLO_TELEFONE],
}), '4x2');

/** Módulo saída de cabo em placa 4×2, com passa-cabo metálico. */
export const FAMILIA_TOMADA_CABO: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_tomada_cabo',
  nome: 'Saída de cabo (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Saída de cabo em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~58% × 30%, módulo com passa-cabo de anel metálico e furo central, caixa traseira 4×2 reaproveitada e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('cabo', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [SIMBOLO_TOMADA],
}), '4x2');

/** Módulo cego (tampa lisa) em placa 4×2. */
export const FAMILIA_TOMADA_CEGO: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_tomada_cego',
  nome: 'Módulo cego (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Módulo cego em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir): tampa lisa sem relevo que preenche a janela central de ~58% × 30%, caixa traseira 4×2 reaproveitada e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). A tampa recebe a cor do módulo pela tensão (branca em 127 V, vermelha em 220 V); LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('cego', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [simboloRetangular('C')],
}), '4x2');

/** Módulo campainha (cigarra) em placa 4×2, com grade circular e rasgos. */
export const FAMILIA_TOMADA_CAMPAINHA: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_tomada_campainha',
  nome: 'Campainha / cigarra (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Campainha (cigarra) modular em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~58% × 30%, módulo com grade circular escura e três rasgos, caixa traseira 4×2 reaproveitada e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.alta, 5),
  corpos: corposPlacaComModulo('campainha', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCALARM' },
  tipos: tiposAltura(),
  tipoPadrao: 'alta',
  simbolos: [simboloCircular('CG')],
}), '4x2');

/** Módulo dimerizador em placa 4×2, com botão giratório e aro. */
export const FAMILIA_INTERRUPTOR_DIMMER: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_interruptor_dimmer',
  nome: 'Interruptor dimerizador (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Interruptor dimerizador em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~57% × 57%, módulo com botão giratório com aro e marca de posição, caixa traseira 4×2 reaproveitada e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.interruptor, 0),
  corpos: corposPlacaComModulo('dimmer', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposAltura(),
  tipoPadrao: 'media',
  simbolos: [SIMBOLO_TECLA],
}), '4x2');

/** Interruptor bipolar em placa 4×2, com tecla larga e marcas de dois polos. */
export const FAMILIA_INTERRUPTOR_BIPOLAR: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_interruptor_bipolar',
  nome: 'Interruptor bipolar (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Interruptor bipolar em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~57% × 57%, tecla larga e dois traços de polo, caixa traseira 4×2 reaproveitada e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Tecla branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.interruptor, 0),
  corpos: corposPlacaComModulo('bipolar', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposAltura(),
  tipoPadrao: 'media',
  simbolos: [SIMBOLO_TECLA],
}), '4x2');

/** Pulsador com luz em placa 4×2: botão redondo e LED laranja aceso por padrão. */
export const FAMILIA_INTERRUPTOR_PULSADOR: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_interruptor_pulsador',
  nome: 'Pulsador com luz (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Pulsador com luz em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~57% × 57%, botão redondo e LED laranja de sinalização aceso por padrão (desligável em `led`), caixa traseira 4×2 reaproveitada e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Botão branco em 127 V e vermelho em 220 V. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.interruptor, 0, true),
  corpos: corposPlacaComModulo('pulsador', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposAltura(),
  tipoPadrao: 'media',
  simbolos: [simboloCircular('PL')],
}), '4x2');

/** Sensor de presença em placa 4×2, com lente e núcleo óptico. */
export const FAMILIA_SENSOR_PRESENCA_PLACA: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_sensor_presenca_placa',
  nome: 'Sensor de presença (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Sensor de presença em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~57% × 57%, lente clara e núcleo óptico escuro, caixa traseira 4×2 reaproveitada e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.alta, 0),
  corpos: corposPlacaComModulo('sensor', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSENSOR' },
  tipos: tiposAltura(),
  tipoPadrao: 'alta',
  simbolos: [SIMBOLO_SENSOR],
}), '4x2');

/** Chaves de módulo aceitas na lista `modulos` da placa configurável (até seis posições). */
export const MODULOS_PLACA = [
  'tomada10', 'tomada20', 'tomada_dupla', 'tecla', 'tecla2', 'tecla3',
  'tomada_interruptor', 'bipolar', 'dimmer', 'sensor', 'campainha', 'tv', 'dados', 'telefone', 'cabo', 'cego', 'pulsador',
] as const;

const PARAM_MODULOS: Parametro = {
  id: 'modulos',
  nome: 'Módulos da placa (lista separada por vírgula, até 6)',
  tipo: 'texto',
  escopo: 'instancia',
  padrao: 'tomada10',
  grupo: 'Módulos',
};
const PARAM_N_MODULOS: Parametro = {
  id: 'nModulos',
  nome: 'Número de módulos (1 a 6)',
  tipo: 'inteiro',
  escopo: 'instancia',
  padrao: 1,
  min: 1,
  max: 6,
  passo: 1,
  grupo: 'Módulos',
};

const TECLAS_CFG = ['tecla', 'tecla2', 'tecla3', 'bipolar', 'dimmer', 'pulsador', 'sensor'] as const;
const TOMADAS_CFG = ['tomada10', 'tomada20', 'tomada_dupla', 'tomada_interruptor'] as const;

function expressaoChave(chaves: readonly string[], indice: string): string {
  return `(${chaves.map((k) => `modulo(modulos, ${indice}) == "${k}"`).join(' || ')})`;
}

/** Parâmetros derivados da janela da placa configurável (formam expressões curtas para as fórmulas dos corpos). */
const PARAM_JANELA_L: Parametro = {
  id: 'jL',
  nome: 'Largura da janela',
  tipo: 'numero',
  escopo: 'tipo',
  padrao: 0,
  formula: `L <= 80 ? (${expressaoChave(TECLAS_CFG, '1')} ? L * 0.57 : L * 0.575) : L * 0.70`,
  grupo: 'Módulos',
};
const PARAM_JANELA_A: Parametro = {
  id: 'jA',
  nome: 'Altura da janela',
  tipo: 'numero',
  escopo: 'tipo',
  padrao: 0,
  formula: `L <= 80 ? (${expressaoChave(TECLAS_CFG, '1')} ? A * 0.57 : A * 0.30) : A * 0.70`,
  grupo: 'Módulos',
};
const PARAM_JANELA_Z: Parametro = {
  id: 'jZ',
  nome: 'Deslocamento do centro da janela',
  tipo: 'numero',
  escopo: 'tipo',
  padrao: 0,
  formula: `L <= 80 && ${expressaoChave(TOMADAS_CFG, '1')} ? A * 0.04 : 0`,
  grupo: 'Módulos',
};

/** Janela da placa configurável: 4×2 (m1) conforme o primeiro módulo; 4×4 com 70% × 70% (grade 3 × 2). */
function janelaPlacaModular(): JanelaPlaca {
  return { largura: 'jL', altura: 'jA', dz: 'jZ' };
}

/** Corpos da placa configurável: uma janela só, posições 3 × 2 na 4×4 e tampa cega lisa em toda posição sem módulo. */
function corposPlacaModular() {
  const corpos = corposChapaPlaca({ janela: janelaPlacaModular(), barras: true, quandoBarras: 'L <= 80' });
  for (const chave of MODULOS_PLACA) {
    const janelaUnica = janelaDoModuloUnico(chave);
    const op: OpcoesSlot = {
      prefixo: `cfg_${chave}`,
      x: '(L <= 80 ? L / 2 : L / 2 + (((i - 1) - 3 * floor((i - 1) / 3)) - 1) * (L * 0.70 / 3))',
      z: `(L <= 80 ? hInst + A / 2 + (${janelaUnica.dz}) : hInst + A / 2 + (floor((i - 1) / 3) == 0 ? A * 0.70 / 4 : -A * 0.70 / 4))`,
      largura: `(L <= 80 ? (${janelaUnica.largura}) : L * 0.70 / 3)`,
      altura: `(L <= 80 ? (${janelaUnica.altura}) : A * 0.70 / 2)`,
      quando: `modulo(modulos, i) == "${chave}"`,
      repetir: 'nModulos',
      moderno: true,
    };
    corpos.push(...corposModuloPorTipo(chave, op));
  }
  for (let slot = 1; slot <= 6; slot++) {
    const col = (slot - 1) % 3;
    const linha = Math.floor((slot - 1) / 3);
    const ativo = slot === 1 ? 'L > 80 || 1 == 1' : `L > 80 || ${slot} == 1`;
    const x = col === 1 ? 'L / 2' : `(L <= 80 ? L / 2 : L / 2 + ${col - 1} * (L * 0.70 / 3))`;
    const z = linha === 0
      ? `(L <= 80 ? hInst + A / 2 : hInst + A / 2 + A * 0.70 / 4)`
      : `(L <= 80 ? hInst + A / 2 : hInst + A / 2 - A * 0.70 / 4)`;
    const quando = `(${ativo}) && modulo(modulos, ${slot}) == ""`;
    corpos.push(...faceModulo({
      prefixo: `tampaPosicao${slot}`,
      x,
      z,
      largura: `(L <= 80 ? L * 0.575 : L * 0.70 / 3)`,
      altura: `(L <= 80 ? A * 0.30 : A * 0.70 / 2)`,
      quando,
      moderno: true,
    }));
  }
  return corpos;
}

/** Placa configurável 4×2/4×4: a instância escolhe até seis módulos pela lista `modulos`. */
export const FAMILIA_PLACA_MODULAR: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_placa_modular',
  nome: 'Placa modular configurável (4×2/4×4)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Placa modular configurável: espelho branco fosco 4×2 retrato (76 × 114 mm típicos) para 1 módulo e 4×4 (114 × 114 mm típicos) para 2 a 6 módulos, uma peça só com cantos quase retos (raio 2,5 mm), chanfro de 1 mm e uma janela retangular central (~57% × 57% ou ~58% × 30% na 4×2; ~70% da largura na 4×4), caixa traseira 4×2/4×4 reaproveitada da biblioteca. Na 4×4 a janela é dividida em posições 3 × 2: os módulos preenchem a janela inteira e toda posição sem módulo recebe um módulo cego (tampa lisa). A lista `modulos` escolhe o que vai em cada posição (tomada 10 A/20 A/dupla, tecla 1/2/3, tomada com interruptor, bipolar, dimerizador, sensor, campainha, TV, dados RJ45, telefone, saída de cabo, cego e pulsador com luz); `nModulos` define quantas posições valem. Face branca em 127 V e vermelha em 220 V; LED laranja opcional em `led`. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: [
    parametroDnEletrico([20, 25], 20),
    deEletrico(),
    dimensao('L', 'Largura', 76),
    dimensao('A', 'Altura', 114),
    dimensao('P', 'Profundidade', 50),
    alturaInstalacao(ALTURAS_PADRAO_ELETRICA.baixa),
    parametroPotencia(0),
    parametroTensao(),
    parametroLed(false),
    PARAM_MODULOS,
    PARAM_N_MODULOS,
    PARAM_JANELA_L,
    PARAM_JANELA_A,
    PARAM_JANELA_Z,
  ],
  corpos: corposPlacaModular(),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: [1, 2, 3, 4, 5, 6].map((n) => {
    const exemplos = ['tomada10', 'tomada10,tecla', 'tomada10,tecla,tomada10', 'tomada10,tecla,tomada10,tecla2', 'tomada10,tecla,tomada10,tecla2,tomada10', 'tomada10,tecla,tomada10,tecla2,tomada10,tomada20'];
    return {
      id: `m${n}`,
      nome: `${n} módulo${n > 1 ? 's' : ''} (${n === 1 ? '4×2' : '4×4'})`,
      valores: { DN: 20, L: n === 1 ? 76 : 114, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.baixa, nModulos: n, modulos: exemplos[n - 1]! },
    };
  }),
  tipoPadrao: 'm1',
  simbolos: [simboloRetangular('PM')],
}), 'auto');

/** Módulos novos que faltavam e a placa configurável, na ordem de registro na biblioteca MEP. */
export const PECAS_ELETRICAS_MODULOS: Familia[] = [
  FAMILIA_TOMADA_TV,
  FAMILIA_TOMADA_DADOS,
  FAMILIA_TOMADA_TELEFONE,
  FAMILIA_TOMADA_CABO,
  FAMILIA_TOMADA_CEGO,
  FAMILIA_TOMADA_CAMPAINHA,
  FAMILIA_INTERRUPTOR_DIMMER,
  FAMILIA_INTERRUPTOR_BIPOLAR,
  FAMILIA_INTERRUPTOR_PULSADOR,
  FAMILIA_SENSOR_PRESENCA_PLACA,
  FAMILIA_PLACA_MODULAR,
];
