import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { deEletrico, dimensao, familiaEletrica, ligacaoEletrica, parametroDnEletrico, parametroPotencia, parametroTensao, tiposDn } from './eletricaApoio.ts';
import { diametroEntradaEletroduto, entradasDeEletroduto } from './eletricaEntradas.ts';
import { anelPerfil, circuloPerfil, corpoAux, familiaLuminaria, parametroFluxo, parametroHInst, parametroTemperatura, simboloTeto } from './luminariasApoio.ts';
import { corposInterruptorRealista, corposPontoComunicacaoRealista, corposTomadaRealista } from './mepCorposEletrica.ts';
import { corposTomadaReferencia } from './pecasEletricasReferencia031.ts';
import { parametroLed } from './pecasEletricasPlacas.ts';
import {
  simboloInterruptorEsquematico,
  simboloPontoComunicacaoEsquematico,
  simboloTomadaDuplaEsquematico,
  simboloTomadaEsquematico,
} from './mepSimbolosEletrica.ts';
import { ALTURAS_PADRAO_ELETRICA } from './alturasPadraoEletrica.ts';
import { comprimento } from './novosApoio.ts';
import { comOrientacaoECaixa } from './eletricaEncaixe.ts';

/*
 * Pontos elétricos de parede da 0.2.9 (ficha M50): tomada dupla, tomada de uso específico, interruptor paralelo, ponto de TV,
 * ponto de dados, ponto de telefone e sensor de presença. O corpo é um bloco retangular na face y = 0, de hInst (piso → fundo)
 * até hInst + A, com profundidade P para dentro da parede; o ponto de força e o eletroduto de alimentação saem do fundo
 * (y = P). O símbolo 2D de planta substitui a projeção automática (`substituiGeometria`). Medidas em mm; todos os números
 * são valor típico de mercado (conferir).
 *
 * Nenhuma função daqui sugere ponto: as famílias só existem na biblioteca e são colocadas à mão pela ferramenta da M51.
 * Caixa é física e circuito é lógico: uma caixa de parede pode receber dispositivos de circuitos diferentes.
 */

const HINST_TOMADA = comprimento('hInst', 'Altura de instalação (piso → fundo)', ALTURAS_PADRAO_ELETRICA.baixa, 0, 2000, 10); // CONFERIR: valor típico de mercado (conferir)
const HINST_TOMADA_ESPECIFICA = comprimento('hInst', 'Altura de instalação (piso → fundo)', ALTURAS_PADRAO_ELETRICA.baixa, 0, 2600, 10); // CONFERIR: valor típico de mercado (conferir)
const HINST_INTERRUPTOR = comprimento('hInst', 'Altura de instalação (piso → fundo)', ALTURAS_PADRAO_ELETRICA.interruptor, 0, 2000, 10); // CONFERIR: valor típico de mercado (conferir)
const HINST_COMUNICACAO = comprimento('hInst', 'Altura de instalação (piso → fundo)', ALTURAS_PADRAO_ELETRICA.baixa, 0, 2600, 10); // CONFERIR: valor típico de mercado (conferir)
const HINST_SENSOR = comprimento('hInst', 'Altura de instalação (piso → fundo)', ALTURAS_PADRAO_ELETRICA.sensorPresenca, 0, 2600, 10); // CONFERIR: valor típico de mercado (conferir)

/**
 * Ligações do dispositivo: ponto de força (a meia altura) e eletroduto do fundo (na base), ambos saindo para +Y, mais as
 * entradas laterais, de topo e de base. O diâmetro das entradas de eletroduto vem do catálogo, pelo DN do tipo.
 */
function ligacoesDispositivo(): Ligacao[] {
  return [
    ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', 'P', 'hInst + A / 2'], ['0', '1', '0'], { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', 'P', 'hInst'], ['0', '1', '0'], { diametro: diametroEntradaEletroduto() }),
    ...entradasDeEletroduto(['esq', 'dir', 'topo', 'base'], 'hInst + A / 2', 'hInst', 'hInst + A'),
  ];
}

const SIMBOLO_TOMADA_DUPLA: Simbolo2D = simboloTomadaDuplaEsquematico();
const SIMBOLO_TOMADA_ESPECIFICA: Simbolo2D = simboloTomadaEsquematico('especifica');
const SIMBOLO_INTERRUPTOR_PARALELO: Simbolo2D = simboloInterruptorEsquematico('paralelo');
const SIMBOLO_PONTO_TV: Simbolo2D = simboloPontoComunicacaoEsquematico('tv');
const SIMBOLO_PONTO_DADOS: Simbolo2D = simboloPontoComunicacaoEsquematico('dados');
const SIMBOLO_PONTO_TELEFONE: Simbolo2D = simboloPontoComunicacaoEsquematico('telefone');
const SIMBOLO_SENSOR_PRESENCA: Simbolo2D = simboloPontoComunicacaoEsquematico('sensor');

const TIPOS_TOMADA_ESPECIFICA: Tipo[] = [
  { id: 'tue_127', nome: 'Tomada de uso específico 20 A, 127 V (0,30 m)', valores: { DN: 20, L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.baixa, potencia: 1500, tensao: 127 } }, // CONFERIR: valor típico de mercado (conferir)
  { id: 'tue_220', nome: 'Tomada de uso específico 20 A, 220 V (0,30 m)', valores: { DN: 20, L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.baixa, potencia: 3000, tensao: 220 } }, // CONFERIR: valor típico de mercado (conferir)
  { id: 'ar_condicionado', nome: 'Tomada de ar-condicionado, 220 V (2,20 m)', valores: { DN: 20, L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.tomadaArCondicionado, potencia: 1800, tensao: 220 } }, // CONFERIR: valor típico de mercado (conferir)
  { id: 'forno', nome: 'Tomada de forno, 220 V (1,10 m)', valores: { DN: 20, L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.tomadaForno, potencia: 2500, tensao: 220 } }, // CONFERIR: valor típico de mercado (conferir)
];

const TIPOS_INTERRUPTOR_PARALELO: Tipo[] = [
  { id: 'paralelo', nome: 'Interruptor paralelo (S3) 76 × 114 (1,10 m)', valores: { DN: 20, L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.interruptor, teclas: 1 } }, // CONFERIR: valor típico de mercado (conferir)
  { id: 'intermediario', nome: 'Interruptor intermediário (S4) 76 × 114 (1,10 m)', valores: { DN: 20, L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.interruptor, teclas: 1 } }, // CONFERIR: valor típico de mercado (conferir)
];

const PARAM_TECLAS_PARALELO: Parametro = { id: 'teclas', nome: 'Número de teclas', tipo: 'inteiro', escopo: 'instancia', padrao: 1, min: 1, max: 3, passo: 1, grupo: 'Geometria' };

/** Tomada dupla 2×(2P+T): dois pontos de tomada no mesmo espelho. */
export const FAMILIA_TOMADA_DUPLA: Familia = comOrientacaoECaixa(familiaEletrica({
  id: 'fam_tomada_dupla',
  nome: 'Tomada dupla 2×(2P+T)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Tomada dupla 2×(2P+T) em placa 4×4 branca fosca (114 × 114 mm típicos, conferir), uma peça com janela central de ~70% da largura dividida em posições 3 × 2: duas posições recebem módulos de tomada 2P+T e as demais recebem tampa cega lisa, com caixa traseira 4×4 reaproveitada e altura de instalação hInst (0,30 m padrão). Símbolo de planta com quatro círculos. Ponto de força e eletroduto saem do fundo. CONFERIR dimensões e potência.',
  hospedagem: 'parede',
  parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 114), dimensao('A', 'Altura', 114), dimensao('P', 'Profundidade', 50), HINST_TOMADA, parametroPotencia(1000), parametroTensao(), parametroLed()], // CONFERIR: valor típico de mercado (conferir)
  corpos: corposTomadaRealista(true, true),
  ligacoes: ligacoesDispositivo(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposDn([20, 25], () => ({ L: 114, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.baixa })), // CONFERIR: valor típico de mercado (conferir)
  tipoPadrao: 'dn20',
  simbolos: [SIMBOLO_TOMADA_DUPLA],
}), '4x4');

/** Tomada de uso específico (2P+T, 20 A): chuveiro, ar-condicionado, forno e afins, com tipo por potência e tensão. */
export const FAMILIA_TOMADA_ESPECIFICA: Familia = comOrientacaoECaixa(familiaEletrica({
  id: 'fam_tomada_especifica',
  nome: 'Tomada de uso específico (2P+T, 20 A)',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Tomada de uso específico 2P+T, 20 A em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~58% × 30% um pouco acima do meio, leve moldura rebaixada e três furos em triângulo, caixa traseira 4×2 reaproveitada e altura hInst (0,30 m padrão). Os tipos trazem potência, tensão e altura (127/220 V; ar-condicionado a 2,20 m; forno a 1,10 m). Símbolo de planta com círculo e a sigla TUE. Ponto de força e eletroduto saem do fundo. CONFERIR dimensões, potência e tensão.',
  hospedagem: 'parede',
  parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 76), dimensao('A', 'Altura', 114), dimensao('P', 'Profundidade', 50), HINST_TOMADA_ESPECIFICA, parametroPotencia(3000), parametroTensao(), parametroLed()], // CONFERIR: valor típico de mercado (conferir)
  corpos: corposTomadaReferencia(20),
  ligacoes: ligacoesDispositivo(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: TIPOS_TOMADA_ESPECIFICA,
  tipoPadrao: 'tue_127',
  simbolos: [SIMBOLO_TOMADA_ESPECIFICA],
}), '4x2');

/** Interruptor paralelo e intermediário: um só símbolo de planta para os dois tipos de comando. */
export const FAMILIA_INTERRUPTOR_PARALELO: Familia = comOrientacaoECaixa(familiaEletrica({
  id: 'fam_interruptor_paralelo',
  nome: 'Interruptor paralelo e intermediário',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Interruptor paralelo e intermediário de parede em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~57% × 57%, tecla de mesma altura preenchendo a janela, caixa traseira 4×2 reaproveitada e hInst (1,10 m padrão). O tipo paralelo é o S3 e o intermediário é o S4, com o mesmo desenho de planta (S3). Ponto de força e eletroduto saem do fundo. CONFERIR dimensões e convenção do desenho.',
  hospedagem: 'parede',
  parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 76), dimensao('A', 'Altura', 114), dimensao('P', 'Profundidade', 50), HINST_INTERRUPTOR, parametroPotencia(0), parametroTensao(), parametroLed(), PARAM_TECLAS_PARALELO], // CONFERIR: valor típico de mercado (conferir)
  corpos: corposInterruptorRealista(true),
  ligacoes: ligacoesDispositivo(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: TIPOS_INTERRUPTOR_PARALELO,
  tipoPadrao: 'paralelo',
  simbolos: [SIMBOLO_INTERRUPTOR_PARALELO],
}), '4x2');

/** Ponto de TV de parede: a carga real é informada ao colocar o ponto num circuito. */
export const FAMILIA_PONTO_TV: Familia = familiaEletrica({
  id: 'fam_ponto_tv',
  nome: 'Ponto de TV',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Ponto de TV de parede, em bloco na face da parede a partir de hInst (0,30 m padrão; tipo alto a 2,00 m). Símbolo de planta com a sigla TV. Potência e tensão valem 0 W e 127 V: a carga real é informada pelo usuário ao colocar o ponto num circuito. CONFERIR dimensões e altura.',
  hospedagem: 'parede',
  parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 80), dimensao('A', 'Altura', 80), dimensao('P', 'Profundidade', 50), HINST_COMUNICACAO, parametroPotencia(0), parametroTensao(), parametroLed()], // CONFERIR: valor típico de mercado (conferir)
  corpos: corposPontoComunicacaoRealista('tv', true),
  ligacoes: ligacoesDispositivo(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: [
    { id: 'padrao', nome: 'Ponto de TV (0,30 m)', valores: { DN: 20, L: 80, A: 80, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.baixa } }, // CONFERIR: valor típico de mercado (conferir)
    { id: 'alto', nome: 'Ponto de TV alto (2,00 m)', valores: { DN: 20, L: 80, A: 80, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.alta } }, // CONFERIR: valor típico de mercado (conferir)
  ],
  tipoPadrao: 'padrao',
  simbolos: [SIMBOLO_PONTO_TV],
});

/** Ponto de dados de parede: a carga real é informada ao colocar o ponto num circuito. */
export const FAMILIA_PONTO_DADOS: Familia = familiaEletrica({
  id: 'fam_ponto_dados',
  nome: 'Ponto de dados',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Ponto de dados de parede, em bloco na face da parede a partir de hInst (0,30 m padrão; tipo alto a 2,00 m). Símbolo de planta com a letra D. Potência e tensão valem 0 W e 127 V: a carga real é informada pelo usuário ao colocar o ponto num circuito. CONFERIR dimensões e altura.',
  hospedagem: 'parede',
  parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 80), dimensao('A', 'Altura', 80), dimensao('P', 'Profundidade', 50), HINST_COMUNICACAO, parametroPotencia(0), parametroTensao(), parametroLed()], // CONFERIR: valor típico de mercado (conferir)
  corpos: corposPontoComunicacaoRealista('dados', true),
  ligacoes: ligacoesDispositivo(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: [
    { id: 'padrao', nome: 'Ponto de dados (0,30 m)', valores: { DN: 20, L: 80, A: 80, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.baixa } }, // CONFERIR: valor típico de mercado (conferir)
    { id: 'alto', nome: 'Ponto de dados alto (2,00 m)', valores: { DN: 20, L: 80, A: 80, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.alta } }, // CONFERIR: valor típico de mercado (conferir)
  ],
  tipoPadrao: 'padrao',
  simbolos: [SIMBOLO_PONTO_DADOS],
});

/** Ponto de telefone de parede: a carga real é informada ao colocar o ponto num circuito. */
export const FAMILIA_PONTO_TELEFONE: Familia = familiaEletrica({
  id: 'fam_ponto_telefone',
  nome: 'Ponto de telefone',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Ponto de telefone de parede, em bloco na face da parede a partir de hInst (0,30 m padrão). Símbolo de planta com a letra T. Potência e tensão valem 0 W e 127 V: a carga real é informada pelo usuário ao colocar o ponto num circuito. CONFERIR dimensões e altura.',
  hospedagem: 'parede',
  parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 80), dimensao('A', 'Altura', 80), dimensao('P', 'Profundidade', 50), HINST_COMUNICACAO, parametroPotencia(0), parametroTensao(), parametroLed()], // CONFERIR: valor típico de mercado (conferir)
  corpos: corposPontoComunicacaoRealista('telefone', true),
  ligacoes: ligacoesDispositivo(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: [{ id: 'padrao', nome: 'Ponto de telefone (0,30 m)', valores: { DN: 20, L: 80, A: 80, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.baixa } }], // CONFERIR: valor típico de mercado (conferir)
  tipoPadrao: 'padrao',
  simbolos: [SIMBOLO_PONTO_TELEFONE],
});

/** Sensor de presença de parede: não sugere nem escolhe o lugar; é só uma família para o usuário colocar. */
export const FAMILIA_SENSOR_PRESENCA: Familia = familiaEletrica({
  id: 'fam_sensor_presenca',
  nome: 'Sensor de presença de parede',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Sensor de presença de parede, em bloco na face da parede a partir de hInst (2,20 m padrão). Símbolo de planta com círculo e a sigla SP. Potência e tensão valem 0 W e 127 V: a carga real é informada pelo usuário ao colocar o ponto num circuito. CONFERIR dimensões e altura.',
  hospedagem: 'parede',
  parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', 80), dimensao('A', 'Altura', 80), dimensao('P', 'Profundidade', 50), HINST_SENSOR, parametroPotencia(0), parametroTensao(), parametroLed()], // CONFERIR: valor típico de mercado (conferir)
  corpos: corposPontoComunicacaoRealista('sensor', true),
  ligacoes: ligacoesDispositivo(),
  ifc: { classe: 'IFCSENSOR' },
  tipos: [{ id: 'padrao', nome: 'Sensor de presença de parede (2,20 m)', valores: { DN: 20, L: 80, A: 80, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.sensorPresenca } }], // CONFERIR: valor típico de mercado (conferir)
  tipoPadrao: 'padrao',
  simbolos: [SIMBOLO_SENSOR_PRESENCA],
});


const MATERIAL_CAIXA_TETO = 'comp_pvc_amarelo_opaco';

/** Knockout em relevo (disco rebaixado dentro de um aro saliente), na face indicada. */
function nocauteRelevoTeto(id: string, nome: string, diametro: string, origem: Ponto3, rotacao?: Ponto3): Corpo[] {
  const material = MATERIAL_CAIXA_TETO;
  return [
    corpoAux(id, nome, 'generico', { tipo: 'extrusao', perfil: circuloPerfil(diametro, '12'), comprimento: '0.5' }, { origem, ...(rotacao ? { rotacao } : {}) }, material, { detalhe3d: ['medio', 'fino'] }),
    corpoAux(`${id}_aro`, `${nome} (aro em relevo)`, 'generico', { tipo: 'extrusao', perfil: anelPerfil(`(${diametro}) + 5`, `(${diametro}) + 1.2`, '12'), comprimento: '1' }, { origem, ...(rotacao ? { rotacao } : {}) }, material, { detalhe3d: ['medio', 'fino'] }),
  ];
}

/**
 * Caixa/ponto de luz de teto octogonal (diâmetro L = P = 102 mm, altura A = 50 mm, típico de mercado, CONFERIR):
 * parede octogonal com aba frontal reforçada, fundo, orelhas de fixação com furo, face aberta embaixo (z = hInst) e
 * knockouts em relevo nas faces. Todas as faces têm ligação de eletroduto: as quatro laterais (esquerda, direita,
 * frente e fundo +Y), o topo e a base; o ponto de força fica no topo, além das propriedades de potência e tensão.
 */
export const FAMILIA_PONTO_LUZ_TETO: Familia = familiaLuminaria({
  id: 'fam_luminaria_ponto_luz_teto',
  nome: 'Ponto de luz de teto',
  descricao: 'Caixa/ponto de luz de teto octogonal (Ø 102 × 50 mm, CONFERIR): parede octogonal com aba e fundo, orelhas de fixação com furo, face aberta na base (z = hInst) e knockouts em relevo. Entradas de eletroduto em todas as faces: laterais (esquerda, direita, frente e fundo +Y), topo e base; ponto de força e potência/tensão no topo. Símbolo de planta circular com cruz e raios. CONFERIR dimensões.',
  hospedagem: 'nivel',
  origem: 'centro',
  parametros: [
    parametroDnEletrico([20, 25], 20),
    deEletrico(),
    dimensao('L', 'Diâmetro', 102, 300),
    dimensao('A', 'Altura', 50, 200),
    dimensao('P', 'Profundidade (igual ao diâmetro)', 102, 300),
    { id: 'dFuro', nome: 'Diâmetro do furo de fixação (mm)', tipo: 'numero', escopo: 'instancia', padrao: 4.5, min: 2, max: 10, passo: 0.5, grupo: 'Fixação' },
    parametroHInst(2500),
    parametroPotencia(0),
    parametroTensao(),
    parametroFluxo(0),
    parametroTemperatura(3000),
  ],
  corpos: [
    corpoAux('aba', 'Aba da caixa de teto', 'corpo', { tipo: 'extrusao', perfil: anelPerfil('L', 'L - 16', '8'), comprimento: '4' }, { origem: ['L / 2', 'P / 2', 'hInst'] }, MATERIAL_CAIXA_TETO),
    corpoAux('parede', 'Parede octogonal da caixa de teto', 'corpo', { tipo: 'extrusao', perfil: anelPerfil('L', 'L - 6', '8'), comprimento: 'A - 3' }, { origem: ['L / 2', 'P / 2', 'hInst'] }, MATERIAL_CAIXA_TETO),
    corpoAux('fundo', 'Fundo da caixa de teto', 'corpo', { tipo: 'extrusao', perfil: circuloPerfil('L', '8'), comprimento: '3' }, { origem: ['L / 2', 'P / 2', 'hInst + A - 3'] }, MATERIAL_CAIXA_TETO),
    corpoAux('orelhaEsq', 'Orelha de fixação esquerda', 'generico', { tipo: 'extrusao', perfil: anelPerfil('12', 'dFuro', '12'), comprimento: '3' }, { origem: ['8', 'P / 2', 'hInst'] }, MATERIAL_CAIXA_TETO, { detalhe3d: ['medio', 'fino'] }),
    corpoAux('orelhaDir', 'Orelha de fixação direita', 'generico', { tipo: 'extrusao', perfil: anelPerfil('12', 'dFuro', '12'), comprimento: '3' }, { origem: ['L - 8', 'P / 2', 'hInst'] }, MATERIAL_CAIXA_TETO, { detalhe3d: ['medio', 'fino'] }),
    ...(() => {
      const D = diametroEntradaEletroduto();
      return [
        ...nocauteRelevoTeto('eletroduto_esq_nocaute', 'Nocaute esquerdo em relevo', D, ['0', 'P / 2', 'hInst + A / 2'], ['0', '-90', '0']),
        ...nocauteRelevoTeto('eletroduto_dir_nocaute', 'Nocaute direito em relevo', D, ['L', 'P / 2', 'hInst + A / 2'], ['0', '90', '0']),
        ...nocauteRelevoTeto('eletroduto_frente_nocaute', 'Nocaute frontal em relevo', D, ['L / 2', '0', 'hInst + A / 2'], ['90', '0', '0']),
        ...nocauteRelevoTeto('eletroduto_fundo_nocaute', 'Nocaute de fundo em relevo', D, ['L / 2', 'P', 'hInst + A / 2'], ['-90', '0', '0']),
        ...nocauteRelevoTeto('eletroduto_topo_nocaute', 'Nocaute superior em relevo', D, ['L * 0.3', 'P / 2', 'hInst + A']),
        ...nocauteRelevoTeto('eletroduto_base_nocaute', 'Nocaute da base em relevo', D, ['L / 2', 'P / 2', 'hInst']),
      ];
    })(),
  ],
  ligacoes: [
    ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', 'P / 2', 'hInst + A'], ['0', '0', '1'], { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoEletrica('eletroduto_esq', 'Entrada de eletroduto: esquerda (CONFERIR)', 'eletroduto', ['0', 'P / 2', 'hInst + A / 2'], ['-1', '0', '0'], { diametro: diametroEntradaEletroduto() }),
    ligacaoEletrica('eletroduto_dir', 'Entrada de eletroduto: direita (CONFERIR)', 'eletroduto', ['L', 'P / 2', 'hInst + A / 2'], ['1', '0', '0'], { diametro: diametroEntradaEletroduto() }),
    ligacaoEletrica('eletroduto_frente', 'Entrada de eletroduto: frente (CONFERIR)', 'eletroduto', ['L / 2', '0', 'hInst + A / 2'], ['0', '-1', '0'], { diametro: diametroEntradaEletroduto() }),
    ligacaoEletrica('eletroduto_fundo', 'Entrada de eletroduto: fundo (CONFERIR)', 'eletroduto', ['L / 2', 'P', 'hInst + A / 2'], ['0', '1', '0'], { diametro: diametroEntradaEletroduto() }),
    ligacaoEletrica('eletroduto_topo', 'Entrada de eletroduto: topo (CONFERIR)', 'eletroduto', ['L * 0.3', 'P / 2', 'hInst + A'], ['0', '0', '1'], { diametro: diametroEntradaEletroduto() }),
    ligacaoEletrica('eletroduto_base', 'Entrada de eletroduto: base (CONFERIR)', 'eletroduto', ['L / 2', 'P / 2', 'hInst'], ['0', '0', '-1'], { diametro: diametroEntradaEletroduto() }),
  ],
  tipos: tiposDn([20, 25], () => ({ L: 102, A: 50, P: 102, dFuro: 4.5, hInst: 2500, potencia: 0, tensao: 127, fluxoLuminoso: 0, temperaturaCor: 3000 })),
  simbolos: [simboloTeto()],
  montagemTeto: { modo: 'embutida', espessuraMm: 0 },
  aberturaVertical: {},
});

/** Pontos de luz de teto (caixa/ponto com todas as entradas) da frente de luminárias reais. */
export const PONTOS_LUZ_TETO: Familia[] = [FAMILIA_PONTO_LUZ_TETO];

/** Pontos elétricos de parede (ficha M50), na ordem da ficha. */
export const PONTOS_ELETRICOS: Familia[] = [
  FAMILIA_TOMADA_DUPLA,
  FAMILIA_TOMADA_ESPECIFICA,
  FAMILIA_INTERRUPTOR_PARALELO,
  FAMILIA_PONTO_TV,
  FAMILIA_PONTO_DADOS,
  FAMILIA_PONTO_TELEFONE,
  FAMILIA_SENSOR_PRESENCA,
];
