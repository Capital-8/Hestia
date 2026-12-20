import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { alturaInstalacao, criarPecaEletrica, ligacoesParede, simboloCircular, simboloRetangular } from './pecasEletricasApoio.ts';
import { ALTURAS_PADRAO_ELETRICA } from './alturasPadraoEletrica.ts';
import { deEletrico, dimensao, parametroDnEletrico, parametroPotencia, parametroTensao } from './eletricaApoio.ts';
import { corposEspelhoBase, parametroLed, type OpcoesSlot } from './pecasEletricasPlacas.ts';
import { corposModuloPorTipo, corposPlacaComModulo } from './pecasEletricasModulosCorpos.ts';
import { simboloInterruptorEsquematico, simboloPontoComunicacaoEsquematico, simboloTomadaEsquematico } from './mepSimbolosEletrica.ts';

/*
 * Placas e módulos elétricos reais (ficha elet-placas-modulos): famílias novas dos módulos que faltavam (TV, dados RJ45,
 * telefone, campainha/cigarra, dimerizador, sensor de presença, cego, saída de cabo, interruptor bipolar e pulsador com luz)
 * e a placa configurável 4×2/4×4 com até seis módulos escolhidos por instância. Medidas típicas de mercado (conferir):
 * espelho 4×2 = 80 × 125 mm, espelho 4×4 = 125 × 125 mm, um módulo = 25 mm de largura. A face do módulo é branca em 127 V
 * e vermelha em 220 V; o LED laranja é opcional (`led`). Frente em −Y, frente aberta em y = 0, corpo até y = P.
 */

const DIMENSOES_4X2 = { L: 80, A: 125, P: 50 } as const;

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
export const FAMILIA_TOMADA_TV: Familia = criarPecaEletrica({
  id: 'fam_tomada_tv',
  nome: 'Tomada de TV (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Tomada de TV em placa 4×2 branca fosca (80 × 125 mm típicos, conferir), com módulo de 25 mm, conector coaxial de aro metálico, caixa traseira 4×2 embutida e altura hInst (tipos baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('tv', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [SIMBOLO_TV],
});

/** Módulo tomada de dados RJ45 em placa 4×2, com janela e contatos dourados. */
export const FAMILIA_TOMADA_DADOS: Familia = criarPecaEletrica({
  id: 'fam_tomada_dados',
  nome: 'Tomada de dados RJ45 (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Tomada de dados RJ45 em placa 4×2 branca fosca (80 × 125 mm típicos, conferir), com módulo de 25 mm, janela escura com quatro contatos dourados visíveis, caixa traseira 4×2 embutida e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('dados', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [SIMBOLO_DADOS],
});

/** Módulo tomada de telefone em placa 4×2. */
export const FAMILIA_TOMADA_TELEFONE: Familia = criarPecaEletrica({
  id: 'fam_tomada_telefone',
  nome: 'Tomada de telefone (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Tomada de telefone em placa 4×2 branca fosca (80 × 125 mm típicos, conferir), com módulo de 25 mm, janela e contatos, caixa traseira 4×2 embutida e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('telefone', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [SIMBOLO_TELEFONE],
});

/** Módulo saída de cabo em placa 4×2, com passa-cabo metálico. */
export const FAMILIA_TOMADA_CABO: Familia = criarPecaEletrica({
  id: 'fam_tomada_cabo',
  nome: 'Saída de cabo (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Saída de cabo em placa 4×2 branca fosca (80 × 125 mm típicos, conferir), com módulo de 25 mm, passa-cabo de anel metálico e furo central, caixa traseira 4×2 embutida e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('cabo', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [SIMBOLO_TOMADA],
});

/** Módulo cego (tampa lisa) em placa 4×2. */
export const FAMILIA_TOMADA_CEGO: Familia = criarPecaEletrica({
  id: 'fam_tomada_cego',
  nome: 'Módulo cego (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Módulo cego em placa 4×2 branca fosca (80 × 125 mm típicos, conferir): tampa lisa com friso discreto no lugar do mecanismo, módulo de 25 mm, caixa traseira 4×2 embutida e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). A tampa recebe a cor do módulo pela tensão (branca em 127 V, vermelha em 220 V); LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.baixa, 0),
  corpos: corposPlacaComModulo('cego', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
  tipos: tiposAltura(),
  tipoPadrao: 'baixa',
  simbolos: [simboloRetangular('C')],
});

/** Módulo campainha (cigarra) em placa 4×2, com grade circular e rasgos. */
export const FAMILIA_TOMADA_CAMPAINHA: Familia = criarPecaEletrica({
  id: 'fam_tomada_campainha',
  nome: 'Campainha / cigarra (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Campainha (cigarra) modular em placa 4×2 branca fosca (80 × 125 mm típicos, conferir), com módulo de 25 mm, grade circular escura e três rasgos, caixa traseira 4×2 embutida e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.alta, 5),
  corpos: corposPlacaComModulo('campainha', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCALARM' },
  tipos: tiposAltura(),
  tipoPadrao: 'alta',
  simbolos: [simboloCircular('CG')],
});

/** Módulo dimerizador em placa 4×2, com botão giratório e aro. */
export const FAMILIA_INTERRUPTOR_DIMMER: Familia = criarPecaEletrica({
  id: 'fam_interruptor_dimmer',
  nome: 'Interruptor dimerizador (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Interruptor dimerizador em placa 4×2 branca fosca (80 × 125 mm típicos, conferir), com módulo de 25 mm, botão giratório com aro e marca de posição, caixa traseira 4×2 embutida e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.interruptor, 0),
  corpos: corposPlacaComModulo('dimmer', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposAltura(),
  tipoPadrao: 'media',
  simbolos: [SIMBOLO_TECLA],
});

/** Interruptor bipolar em placa 4×2, com tecla larga e marcas de dois polos. */
export const FAMILIA_INTERRUPTOR_BIPOLAR: Familia = criarPecaEletrica({
  id: 'fam_interruptor_bipolar',
  nome: 'Interruptor bipolar (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Interruptor bipolar em placa 4×2 branca fosca (80 × 125 mm típicos, conferir), com módulo de 25 mm, tecla larga levemente inclinada e dois traços de polo, caixa traseira 4×2 embutida e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Tecla branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.interruptor, 0),
  corpos: corposPlacaComModulo('bipolar', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposAltura(),
  tipoPadrao: 'media',
  simbolos: [SIMBOLO_TECLA],
});

/** Pulsador com luz em placa 4×2: botão redondo e LED laranja aceso por padrão. */
export const FAMILIA_INTERRUPTOR_PULSADOR: Familia = criarPecaEletrica({
  id: 'fam_interruptor_pulsador',
  nome: 'Pulsador com luz (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Pulsador com luz em placa 4×2 branca fosca (80 × 125 mm típicos, conferir), com módulo de 25 mm, botão redondo, LED laranja de sinalização aceso por padrão (desligável em `led`), caixa traseira 4×2 embutida e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Botão branco em 127 V e vermelho em 220 V. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.interruptor, 0, true),
  corpos: corposPlacaComModulo('pulsador', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposAltura(),
  tipoPadrao: 'media',
  simbolos: [simboloCircular('PL')],
});

/** Sensor de presença em placa 4×2, com lente e núcleo óptico. */
export const FAMILIA_SENSOR_PRESENCA_PLACA: Familia = criarPecaEletrica({
  id: 'fam_sensor_presenca_placa',
  nome: 'Sensor de presença (placa 4×2)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Sensor de presença em placa 4×2 branca fosca (80 × 125 mm típicos, conferir), com módulo de 25 mm, lente clara e núcleo óptico escuro, caixa traseira 4×2 embutida e altura hInst (baixa 0,30 m, média 1,10 m e alta 2,00 m). Face branca em 127 V e vermelha em 220 V; LED laranja opcional. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosPlaca(ALTURAS_PADRAO_ELETRICA.alta, 0),
  corpos: corposPlacaComModulo('sensor', true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSENSOR' },
  tipos: tiposAltura(),
  tipoPadrao: 'alta',
  simbolos: [SIMBOLO_SENSOR],
});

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

/** Posições dos módulos: 1 em uma fileira no espelho 4×2; 2 e 3 em uma fileira no espelho 4×4; 4 a 6 em duas fileiras de três no espelho 4×4. */
function posicaoModulo(): { x: string; z: string } {
  return {
    x: 'nModulos > 3 ? L / 2 + (((i - 1) - 3 * floor((i - 1) / 3)) - 1) * 25 : L / 2 + (i - (nModulos + 1) / 2) * 25',
    z: 'hInst + A / 2 + (nModulos > 3 ? (floor((i - 1) / 3) == 0 ? 28 : -28) : 0)',
  };
}

function corposPlacaModular(): ReturnType<typeof corposEspelhoBase> {
  const { x, z } = posicaoModulo();
  const corpos = corposEspelhoBase();
  for (const chave of MODULOS_PLACA) {
    const op: OpcoesSlot = {
      prefixo: `cfg_${chave}`,
      x,
      z,
      quando: `modulo(modulos, i) == "${chave}"`,
      repetir: 'nModulos',
      moderno: true,
    };
    corpos.push(...corposModuloPorTipo(chave, op));
  }
  return corpos;
}

/** Placa configurável 4×2/4×4: a instância escolhe até seis módulos pela lista `modulos`. */
export const FAMILIA_PLACA_MODULAR: Familia = criarPecaEletrica({
  id: 'fam_placa_modular',
  nome: 'Placa modular configurável (4×2/4×4)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Placa modular configurável: espelho branco fosco 4×2 (80 × 125 mm típicos) para 1 módulo e 4×4 (125 × 125 mm típicos) para 2 a 6 módulos, com cantos arredondados e chanfro, módulos encaixados de 25 mm e caixa traseira 4×2/4×4 embutida. Para 2 e 3 módulos o espelho e a caixa crescem para 4×4 (mesma família de caixas da biblioteca) em uma fileira; para 4 a 6 os módulos ficam em duas fileiras de três. A lista `modulos` escolhe o que vai em cada posição (tomada 10 A/20 A/dupla, tecla 1/2/3, tomada com interruptor, bipolar, dimerizador, sensor, campainha, TV, dados RJ45, telefone, saída de cabo, cego e pulsador com luz); `nModulos` define quantas posições valem. Face branca em 127 V e vermelha em 220 V; LED laranja opcional em `led`. Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: [
    parametroDnEletrico([20, 25], 20),
    deEletrico(),
    dimensao('L', 'Largura', 80),
    dimensao('A', 'Altura', 125),
    dimensao('P', 'Profundidade', 50),
    alturaInstalacao(ALTURAS_PADRAO_ELETRICA.baixa),
    parametroPotencia(0),
    parametroTensao(),
    parametroLed(false),
    PARAM_MODULOS,
    PARAM_N_MODULOS,
  ],
  corpos: corposPlacaModular(),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: [1, 2, 3, 4, 5, 6].map((n) => {
    const exemplos = ['tomada10', 'tomada10,tecla', 'tomada10,tecla,tomada10', 'tomada10,tecla,tomada10,tecla2', 'tomada10,tecla,tomada10,tecla2,tomada10', 'tomada10,tecla,tomada10,tecla2,tomada10,tomada20'];
    return {
      id: `m${n}`,
      nome: `${n} módulo${n > 1 ? 's' : ''} (${n === 1 ? '4×2' : '4×4'})`,
      valores: { DN: 20, L: n === 1 ? 80 : 125, A: 125, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.baixa, nModulos: n, modulos: exemplos[n - 1]! },
    };
  }),
  tipoPadrao: 'm1',
  simbolos: [simboloRetangular('PM')],
});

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
