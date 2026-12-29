import type { Familia, Parametro } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { deEletrico, dimensao, familiaEletrica, ligacaoEletrica, parametroDnEletrico, parametroPotencia, parametroTensao, tiposDn } from './eletricaApoio.ts';
import { diametroEntradaEletroduto, entradasDeEletroduto } from './eletricaEntradas.ts';
import { corposAlarmeParedeRealista, corposDetectorRealista } from './incendioRealistaCorpos.ts';
import { simboloCircularComMascara, simboloComMascara } from './mepCorposLoucas.ts';
import { comprimento } from './novosApoio.ts';
import { NIVEL_ILUMINACAO_PADRAO_LX } from './emergenciaAnotacao.ts';

/*
 * Detecção e alarme de incêndio (ficha M92): detectores de teto (fumaça e temperatura) e dispositivos de parede (acionador
 * manual, avisador sonoro, central de alarme e bloco de iluminação de emergência). São pontos que o usuário coloca: nenhuma
 * função os posiciona sozinha. Ponto de força e eletroduto alimentam os circuitos de alarme e de emergência (M00).
 * Eixos: face do dispositivo na parede em y = 0; X é a largura (L); Z é a altura (A).
 * CONFERIR: valor típico de mercado (conferir) em dimensões, alturas, potências e tensões.
 */

/** Altura de instalação de um dispositivo de parede: base em `hInst`, topo em `hInst + A`. CONFERIR: valor típico de mercado (conferir). */
function hinstParede(padrao: number): Parametro {
  return comprimento('hInst', 'Altura de instalação (piso → fundo)', padrao, 0, 4000, 10);
}

/**
 * Ligações do dispositivo de parede: a caixa ocupa a sala em y = −P..0 (face da parede em y = 0), então a força e o
 * eletroduto saem do fundo em y = 0 para +Y (para dentro da parede) e as entradas laterais/topo/base ficam no meio da
 * profundidade (−P / 2), sobre as faces da caixa.
 */
function ligacoesDispositivo(): Ligacao[] {
  return [
    ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', '0', 'hInst + A / 2'], ['0', '1', '0'], { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', '0', 'hInst'], ['0', '1', '0'], { diametro: diametroEntradaEletroduto() }),
    ...entradasDeEletroduto(['esq', 'dir', 'topo', 'base'], 'hInst + A / 2', 'hInst', 'hInst + A', '-P / 2'),
    ligacaoEletrica('laco', 'Borne de laço e sinal', 'incendio', ['L * 0.3', '-P / 2', 'hInst + A'], ['0', '0', '1']),
  ];
}

/** Símbolo de planta do dispositivo de parede: retângulo L × P no lado da sala (y = −P..0), com máscara e texto no centro. */
function simboloParede(texto: string): Simbolo2D {
  return simboloComMascara(
    [['0', '0'], ['L', '0'], ['L', '-P'], ['0', '-P']],
    [{ tipo: 'texto', posicao: ['L / 2', '-P / 2'], texto: `"${texto}"`, altura: 'P * 0.6' }],
  );
}

/** Parâmetros comuns dos dispositivos de parede (bitola, dimensões, altura de instalação, potência e tensão). */
function parametrosParede(L: number, A: number, P: number, hInst: number, potencia: number): Parametro[] {
  return [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Largura', L), dimensao('A', 'Altura', A), dimensao('P', 'Profundidade', P), hinstParede(hInst), parametroPotencia(potencia), parametroTensao()]; // CONFERIR: valor típico de mercado (conferir)
}

/** Família de detector de teto: corpo cilíndrico de diâmetro L e altura A, com símbolo de planta circular e sigla. */
function familiaDetector(id: string, nome: string, sigla: string, descricao: string): Familia {
  const tipoCorpo = id === 'fam_inc_detector_temperatura' ? 'temperatura' : 'fumaca';
  return familiaEletrica({
    id,
    nome,
    categoria: 'dispositivo_eletrico',
    descricao,
    hospedagem: 'nivel',
    parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Diâmetro', 100), dimensao('A', 'Altura', 45), dimensao('P', 'Diâmetro (= L)', 100), comprimento('hInst', 'Altura de instalação (piso → base)', 2600, 1500, 4000, 10), parametroPotencia(0), parametroTensao()], // CONFERIR: valor típico de mercado (conferir)
    corpos: corposDetectorRealista(tipoCorpo),
    ligacoes: [
      ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', ['L / 2', 'P / 2', 'hInst + A'], ['0', '0', '1']),
      ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ['L / 2', 'P', 'hInst + A / 2'], ['0', '1', '0'], { diametro: diametroEntradaEletroduto() }),
      ...entradasDeEletroduto(['esq', 'dir', 'frente'], 'hInst + A / 2', 'hInst', 'hInst + A'),
      ligacaoEletrica('laco', 'Borne de laço e sinal', 'incendio', ['L * 0.25', 'P / 2', 'hInst + A'], ['0', '0', '1']),
    ],
    ifc: { classe: 'IFCSENSOR' },
    tipos: tiposDn([20, 25], () => ({ L: 100, A: 45, P: 100, hInst: 2600 })), // CONFERIR: valor típico de mercado (conferir)
    tipoPadrao: 'dn20',
    simbolos: [
      simboloCircularComMascara('L / 2', 'P / 2', 'L / 2', 'L / 2', [
        { tipo: 'texto', posicao: ['L / 2', 'P / 2'], texto: `"${sigla}"`, altura: 'L * 0.4' },
      ]),
    ],
  });
}

/** Família de dispositivo de parede: bloco L × A × P, símbolo retangular e sigla. */
function familiaParede(id: string, nome: string, sigla: string, descricao: string, L: number, A: number, P: number, hInst: number, potencia: number): Familia {
  return familiaEletrica({
    id,
    nome,
    categoria: 'dispositivo_eletrico',
    descricao,
    hospedagem: 'parede',
    parametros: parametrosParede(L, A, P, hInst, potencia),
    corpos: corposAlarmeParedeRealista(id === 'fam_inc_bloco_emergencia' ? 'bloco' : id === 'fam_inc_central_alarme' ? 'central' : id === 'fam_inc_avisador_sonoro' ? 'avisador' : 'acionador'),
    ligacoes: ligacoesDispositivo(),
    ifc: { classe: 'IFCALARM' },
    tipos: tiposDn([20, 25], () => ({ L, A, P, hInst })), // CONFERIR: valor típico de mercado (conferir)
    tipoPadrao: 'dn20',
    simbolos: [simboloParede(sigla)],
  });
}

/** Detector de fumaça de teto (símbolo DF). */
export const FAMILIA_DETECTOR_FUMACA: Familia = familiaDetector(
  'fam_inc_detector_fumaca',
  'Detector de fumaça',
  'DF',
  'Detector de fumaça de teto, corpo cilíndrico de diâmetro L e altura A, com ponto de força no topo e eletroduto pela lateral. Símbolo de planta DF. CONFERIR dimensões e potência.',
);

/** Detector de temperatura de teto (símbolo DT). */
export const FAMILIA_DETECTOR_TEMPERATURA: Familia = familiaDetector(
  'fam_inc_detector_temperatura',
  'Detector de temperatura',
  'DT',
  'Detector de temperatura de teto, corpo cilíndrico de diâmetro L e altura A, com ponto de força no topo e eletroduto pela lateral. Símbolo de planta DT. CONFERIR dimensões e potência.',
);

/** Acionador manual de alarme de parede (símbolo AM). */
export const FAMILIA_ACIONADOR_MANUAL: Familia = familiaParede(
  'fam_inc_acionador_manual',
  'Acionador manual de alarme',
  'AM',
  'Acionador manual de alarme em bloco na face da parede, com altura de instalação hInst. Ponto de força e eletroduto saem do fundo. Símbolo de planta AM. CONFERIR dimensões e potência.',
  90,
  90,
  50,
  1200,
  0,
);

/** Avisador sonoro de parede (símbolo AV). */
export const FAMILIA_AVISADOR_SONORO: Familia = familiaParede(
  'fam_inc_avisador_sonoro',
  'Avisador sonoro',
  'AV',
  'Avisador sonoro de alarme em bloco na face da parede, com altura de instalação hInst. Ponto de força e eletroduto saem do fundo. Símbolo de planta AV. CONFERIR dimensões e potência.',
  100,
  100,
  60,
  2200,
  10,
);

/** Central de alarme de parede (símbolo CA). */
export const FAMILIA_CENTRAL_ALARME: Familia = familiaParede(
  'fam_inc_central_alarme',
  'Central de alarme',
  'CA',
  'Central de alarme em bloco na face da parede, com altura de instalação hInst. Ponto de força e eletroduto saem do fundo. Símbolo de planta CA. CONFERIR dimensões e potência.',
  300,
  400,
  100,
  1500,
  50,
);

/** Bloco de iluminação de emergência de parede (símbolo BE). */
const BLOCO_EMERGENCIA_BASE: Familia = familiaParede(
  'fam_inc_bloco_emergencia',
  'Bloco de iluminação de emergência',
  'BE',
  'Bloco de iluminação de emergência em bloco na face da parede, com altura de instalação hInst, nível de iluminação (NI, lx), potência (P, W) e altura (H, m) anotados junto ao item na planta. Ponto de força e eletroduto saem do fundo. Símbolo de planta BE. CONFERIR dimensões, nível e potência.',
  275,
  260,
  70,
  2200,
  6,
);

/** Bloco de iluminação de emergência: potência e altura já existentes + nível de iluminação e liga/desliga da anotação. */
export const FAMILIA_BLOCO_EMERGENCIA: Familia = (() => {
  const parametros = BLOCO_EMERGENCIA_BASE.parametros.map((p) => {
    if (p.id !== 'potencia') return p;
    return { ...p, escopo: 'instancia' as const, nome: 'Potência da anotação (W)', grupo: 'Emergência' }; // CONFERIR: valor típico de mercado (conferir)
  });
  parametros.push(
    // CONFERIR: valor típico de mercado (conferir) — nota incendio.emergencia.nivelIluminacao.
    { id: 'nivelIluminacao', nome: 'Nível de iluminação (lx)', tipo: 'numero', escopo: 'instancia', padrao: NIVEL_ILUMINACAO_PADRAO_LX, min: 0, max: 5000, passo: 1, grupo: 'Emergência' },
    { id: 'mostrarAnotacao', nome: 'Mostrar anotação na planta', tipo: 'booleano', escopo: 'instancia', padrao: true, grupo: 'Emergência' },
  );
  return { ...BLOCO_EMERGENCIA_BASE, parametros };
})();

/** Detecção e alarme: detectores de teto e dispositivos de parede (ficha M92). */
export const INCENDIO_DETECCAO: Familia[] = [FAMILIA_DETECTOR_FUMACA, FAMILIA_DETECTOR_TEMPERATURA, FAMILIA_ACIONADOR_MANUAL, FAMILIA_AVISADOR_SONORO, FAMILIA_CENTRAL_ALARME, FAMILIA_BLOCO_EMERGENCIA];
