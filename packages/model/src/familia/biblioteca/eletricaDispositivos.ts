import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { ClasseIfc, Simbolo2D } from '../tiposRepresentacao.ts';
import { deEletrico, dimensao, familiaEletrica, ligacaoEletrica, parametroDnEletrico, parametroPotencia, parametroTensao, tiposDn } from './eletricaApoio.ts';
import { diametroEntradaEletroduto, entradasDeEletroduto } from './eletricaEntradas.ts';
import { corposComposicaoReferencia, corposInterruptorReferencia, corposTomadaReferencia, PASSO_2_MODULOS_REF, PASSO_3_MODULOS_REF } from './pecasEletricasReferencia031.ts';
import { parametroLed } from './pecasEletricasPlacas.ts';
import { simboloInterruptorEsquematico, simboloTomadaEsquematico } from './mepSimbolosEletrica.ts';
import { ALTURAS_PADRAO_ELETRICA } from './alturasPadraoEletrica.ts';
import { comprimento } from './novosApoio.ts';
import { comOrientacaoECaixa } from './eletricaEncaixe.ts';

/*
 * Tomada 2P+T e interruptor simples (ficha F5; forma refeita na ficha elet-fix-placa-aparencia). O corpo é uma placa 4×2
 * retrato branca fosca (76 × 114 mm típicos, conferir) de uma peça com janela central (~58% × 30% na tomada, ~57% × 57%
 * nas teclas), caixa traseira 4×2 reaproveitada e altura de instalação `hInst` (piso → base). O ponto de força e o
 * eletroduto de alimentação saem do fundo (y = P). O símbolo 2D de planta substitui a projeção automática
 * (`substituiGeometria`). CONFERIR: símbolo e potência.
 */

const HINST_TOMADA = comprimento('hInst', 'Altura de instalação (piso → fundo)', ALTURAS_PADRAO_ELETRICA.baixa, 0, 2000, 10);
const HINST_INTERRUPTOR = comprimento('hInst', 'Altura de instalação (piso → fundo)', ALTURAS_PADRAO_ELETRICA.interruptor, 0, 2000, 10);

/** Ligações do dispositivo: ponto de força (a meia altura) e eletroduto do fundo (na base), ambos saindo para +Y, mais as entradas
 * laterais, de topo e de base (ficha C8a). O diâmetro das entradas de eletroduto é o do eletroduto do DN (catálogo).
 */
export function ligacoesDispositivo(): Ligacao[] {
  return [
    ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', 'P', 'hInst + A / 2'], ['0', '1', '0'], { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', 'P', 'hInst'], ['0', '1', '0'], { diametro: diametroEntradaEletroduto() }),
    ...entradasDeEletroduto(['esq', 'dir', 'topo', 'base'], 'hInst + A / 2', 'hInst', 'hInst + A'),
  ];
}

const SIMBOLO_TOMADA: Simbolo2D = simboloTomadaEsquematico('simples');

const SIMBOLO_INTERRUPTOR: Simbolo2D = simboloInterruptorEsquematico('simples');

export const FAMILIA_TOMADA_2P_T: Familia = comOrientacaoECaixa(familiaEletrica({
  id: 'fam_tomada_2p_t',
  nome: 'Tomada 2P+T',
  categoria: 'dispositivo_eletrico',
  descricao: 'Tomada de parede 2P+T 10 A em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~58% × 30% um pouco acima do meio, leve moldura rebaixada e três furos em triângulo (dois polos e terra), caixa traseira 4×2 reaproveitada. A altura de instalação vai em hInst (0,30 m padrão). Símbolo de planta com os dois polos e o terra. Ponto de força e eletroduto saem do fundo. Potência e tensão vão às propriedades do ponto; o módulo fica vermelho em 220 V e aceita LED laranja opcional. CONFERIR dimensões e potência.',
  hospedagem: 'parede',
  parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 76), dimensao('A', 'Altura', 114), dimensao('P', 'Profundidade', 50), HINST_TOMADA, parametroPotencia(1000), parametroTensao(), parametroLed()],
  corpos: corposTomadaReferencia(10),
  ligacoes: ligacoesDispositivo(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposDn([20, 25], () => ({ L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.baixa })),
  tipoPadrao: 'dn20',
  simbolos: [SIMBOLO_TOMADA],
}), '4x2');

const TIPOS_INTERRUPTOR: Tipo[] = [
  { id: 'simples', nome: 'Interruptor 1 tecla 76 × 114 (1,10 m)', valores: { DN: 20, L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.interruptor, teclas: 1 } },
  { id: 'duplo', nome: 'Interruptor 2 teclas 76 × 114 (1,10 m)', valores: { DN: 20, L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.interruptor, teclas: 2 } },
  { id: 'triplo', nome: 'Interruptor 3 teclas 76 × 114 (1,10 m)', valores: { DN: 20, L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.interruptor, teclas: 3 } },
];

const PARAM_TECLAS: Parametro = { id: 'teclas', nome: 'Número de teclas', tipo: 'inteiro', escopo: 'instancia', padrao: 1, min: 1, max: 3, passo: 1, grupo: 'Geometria' };

export const FAMILIA_INTERRUPTOR_SIMPLES: Familia = comOrientacaoECaixa(familiaEletrica({
  id: 'fam_interruptor_simples',
  nome: 'Interruptor simples',
  categoria: 'dispositivo_eletrico',
  descricao: 'Interruptor de parede (1, 2 ou 3 teclas nos tipos simples, duplo e triplo) em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~57% × 57%, teclas de mesma altura com vãos de 1 mm preenchendo a janela e caixa traseira 4×2 reaproveitada, na altura de instalação hInst (1,10 m padrão). Símbolo de planta com S. Ponto de força e eletroduto saem do fundo. O módulo fica vermelho em 220 V e aceita LED laranja opcional. CONFERIR dimensões e potência.',
  hospedagem: 'parede',
  parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 76), dimensao('A', 'Altura', 114), dimensao('P', 'Profundidade', 50), HINST_INTERRUPTOR, parametroPotencia(0), parametroTensao(), parametroLed(), PARAM_TECLAS],
  corpos: corposInterruptorReferencia(),
  ligacoes: ligacoesDispositivo(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: TIPOS_INTERRUPTOR,
  tipoPadrao: 'simples',
  simbolos: [SIMBOLO_INTERRUPTOR],
}), '4x2');

/** Tomada e interruptor do ramo elétrico (ficha F5). */
/** Família de placa 4×2 com módulos empilhados (ficha elet-oito-modelos): tomada dupla/tripla e combinações. */
function familiaComposicao(
  id: string,
  nome: string,
  descricao: string,
  itens: readonly ('tecla' | 'tomada')[],
  passo: string,
  hInstValor: typeof HINST_TOMADA,
  classeIfc: ClasseIfc,
  simbolo: Simbolo2D,
): Familia {
  return comOrientacaoECaixa(familiaEletrica({
    id,
    nome,
    categoria: 'dispositivo_eletrico',
    descricao,
    hospedagem: 'parede',
    parametros: [parametroDnEletrico([20], 20), deEletrico(), dimensao('L', 'Largura', 76), dimensao('A', 'Altura', 114), dimensao('P', 'Profundidade', 50), hInstValor, parametroPotencia(1000), parametroTensao()],
    corpos: corposComposicaoReferencia(itens, passo),
    ligacoes: ligacoesDispositivo(),
    ifc: { classe: classeIfc },
    tipos: tiposDn([20], () => ({ L: 76, A: 114, P: 50, hInst: itens.includes('tecla') ? ALTURAS_PADRAO_ELETRICA.interruptor : ALTURAS_PADRAO_ELETRICA.baixa })),
    tipoPadrao: 'dn20',
    simbolos: [simbolo],
  }), '4x2');
}

export const FAMILIA_TOMADA_DUPLA_4X2: Familia = familiaComposicao(
  'fam_tomada_dupla_4x2',
  'Tomada dupla 2P+T (4×2)',
  'Duas tomadas 2P+T 10 A empilhadas na mesma placa 4×2 retrato branca fosca (76 × 114 mm), cada módulo oval em janela de 38 × 17,7 mm com moldura própria, passo de 46,8 mm, dois parafusos cromados e caixa traseira 4×2 reaproveitada. Altura de instalação em hInst (0,30 m padrão). Potência e tensão vão às propriedades do ponto; módulos vermelhos em 220 V. CONFERIR dimensões e potência.',
  ['tomada', 'tomada'],
  PASSO_2_MODULOS_REF,
  HINST_TOMADA,
  'IFCOUTLET',
  simboloTomadaEsquematico('simples'),
);

export const FAMILIA_TOMADA_TRIPLA_4X2: Familia = familiaComposicao(
  'fam_tomada_tripla_4x2',
  'Tomada tripla 2P+T (4×2)',
  'Três tomadas 2P+T 10 A empilhadas na mesma placa 4×2 retrato branca fosca (76 × 114 mm), cada módulo oval em janela de 38 × 17,7 mm com moldura própria, passo de 26 mm, dois parafusos cromados e caixa traseira 4×2 reaproveitada. Altura de instalação em hInst (0,30 m padrão). Módulos vermelhos em 220 V. CONFERIR dimensões e potência.',
  ['tomada', 'tomada', 'tomada'],
  PASSO_3_MODULOS_REF,
  HINST_TOMADA,
  'IFCOUTLET',
  simboloTomadaEsquematico('simples'),
);

export const FAMILIA_INTERRUPTOR_1_TOMADA_4X2: Familia = familiaComposicao(
  'fam_interruptor_1_tomada_4x2',
  'Interruptor simples + 1 tomada (4×2)',
  'Um interruptor de 1 tecla em cima e uma tomada 2P+T 10 A embaixo, na mesma placa 4×2 retrato branca fosca (76 × 114 mm), passo de 46,8 mm, dois parafusos cromados e caixa traseira 4×2 reaproveitada. Altura de instalação em hInst (1,10 m padrão, a da tecla). Tecla e módulo vermelhos em 220 V. CONFERIR dimensões e potência.',
  ['tecla', 'tomada'],
  PASSO_2_MODULOS_REF,
  HINST_INTERRUPTOR,
  'IFCSWITCHINGDEVICE',
  simboloInterruptorEsquematico('simples'),
);

export const FAMILIA_INTERRUPTOR_2_TOMADAS_4X2: Familia = familiaComposicao(
  'fam_interruptor_2_tomadas_4x2',
  'Interruptor simples + 2 tomadas (4×2)',
  'Um interruptor de 1 tecla no topo e duas tomadas 2P+T 10 A empilhadas embaixo, na mesma placa 4×2 retrato branca fosca (76 × 114 mm), passo de 26 mm, dois parafusos cromados e caixa traseira 4×2 reaproveitada. Altura de instalação em hInst (1,10 m padrão, a da tecla). Módulos vermelhos em 220 V. CONFERIR dimensões e potência.',
  ['tecla', 'tomada', 'tomada'],
  PASSO_3_MODULOS_REF,
  HINST_INTERRUPTOR,
  'IFCSWITCHINGDEVICE',
  simboloInterruptorEsquematico('simples'),
);

export const DISPOSITIVOS_ELETRICOS: Familia[] = [
  FAMILIA_TOMADA_2P_T,
  FAMILIA_INTERRUPTOR_SIMPLES,
  FAMILIA_TOMADA_DUPLA_4X2,
  FAMILIA_TOMADA_TRIPLA_4X2,
  FAMILIA_INTERRUPTOR_1_TOMADA_4X2,
  FAMILIA_INTERRUPTOR_2_TOMADAS_4X2,
];
