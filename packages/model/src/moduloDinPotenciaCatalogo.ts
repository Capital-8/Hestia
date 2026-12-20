import type { ItemCatalogoModuloQuadro } from './quadroMontagem.ts';
import {
  CORRENTES_AMPERIMETRO,
  CORRENTES_BORNE,
  CORRENTES_CAIXA_MOLDADA,
  CORRENTES_DISJUNTOR_1PN,
  CORRENTES_DISJUNTOR_ALTO,
  CORRENTES_DISJUNTOR_DIN,
  CORRENTES_FUSIVEL,
  CORRENTES_GUARDA_MOTOR,
  CORRENTES_MEDIDOR,
  CORRENTES_RELE_FALTA_FASE,
  CORRENTES_SINALIZADOR,
  CORRENTES_TEMPORIZADOR,
  CORRENTES_VOLTIMETRO,
  CORES_SINALIZADOR,
  FUNCOES_BORNE,
} from './moduloDinPotenciaDados.ts';

/*
 * Itens novos do catálogo do quadro (ficha elet-disjuntores-potencia): disjuntores DIN maiores, caixa moldada de
 * potência e os demais módulos profissionais. As correntes são listas fechadas por tipo, as curvas B/C/D e a
 * capacidade de interrupção (kA) são campos editáveis do módulo. Registro único: `quadroMontagem.ts` espalha esta lista.
 */
export const CATALOGO_MODULOS_QUADRO_POTENCIA = [
  {
    id: 'disjuntor-4p', tipo: '4P', polos: 4, correntePadrao: 63, curvaPadrao: 'C',
    correntes: CORRENTES_DISJUNTOR_DIN, capacidadeInterrupcaoPadraoKa: 6, icone: 'component',
  },
  {
    id: 'disjuntor-1p-n', tipo: '1P_N', polos: 2, correntePadrao: 20, curvaPadrao: 'C',
    correntes: CORRENTES_DISJUNTOR_1PN, capacidadeInterrupcaoPadraoKa: 6, icone: 'component',
  },
  {
    id: 'disjuntor-din-alto', tipo: 'DIN_ALTO', polos: 3, correntePadrao: 100, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4],
    correntes: CORRENTES_DISJUNTOR_ALTO, capacidadeInterrupcaoPadraoKa: 10, icone: 'component',
  },
  {
    id: 'caixa-moldada', tipo: 'CAIXA_MOLDADA', polos: 3, correntePadrao: 100, curvaPadrao: 'C', polosOpcoes: [2, 3, 4],
    correntes: CORRENTES_CAIXA_MOLDADA, capacidadeInterrupcaoPadraoKa: 25, icone: 'cube',
  },
  {
    id: 'guarda-motor', tipo: 'GUARDA_MOTOR', polos: 3, correntePadrao: 16, curvaPadrao: 'C', polosOpcoes: [1, 2, 3],
    correntes: CORRENTES_GUARDA_MOTOR, capacidadeInterrupcaoPadraoKa: 10, icone: 'rotate',
  },
  {
    id: 'fusivel-10x38', tipo: 'FUSIVEL', polos: 1, correntePadrao: 32, curvaPadrao: 'C', polosOpcoes: [1, 2, 3],
    correntes: CORRENTES_FUSIVEL, capacidadeInterrupcaoPadraoKa: 50, fusivelPadrao: '10x38', icone: 'cut',
  },
  {
    id: 'fusivel-14x51', tipo: 'FUSIVEL', polos: 1, correntePadrao: 63, curvaPadrao: 'C', polosOpcoes: [1, 2, 3],
    correntes: CORRENTES_FUSIVEL, capacidadeInterrupcaoPadraoKa: 50, fusivelPadrao: '14x51', icone: 'cut',
  },
  {
    id: 'medidor-energia', tipo: 'MEDIDOR', polos: 4, correntePadrao: 60, curvaPadrao: 'C', polosOpcoes: [4, 6],
    correntes: CORRENTES_MEDIDOR, icone: 'measure',
  },
  {
    id: 'temporizador', tipo: 'TEMPORIZADOR', polos: 2, correntePadrao: 10, curvaPadrao: 'C', polosOpcoes: [1, 2],
    correntes: CORRENTES_TEMPORIZADOR, icone: 'schedule',
  },
  {
    id: 'sinaleiro', tipo: 'SINALIZADOR', polos: 1, correntePadrao: 2, curvaPadrao: 'C',
    correntes: CORRENTES_SINALIZADOR, cores: CORES_SINALIZADOR, corPadrao: 'verde', icone: 'sun',
  },
  {
    id: 'voltimetro', tipo: 'VOLTIMETRO', polos: 4, correntePadrao: 1, curvaPadrao: 'C',
    correntes: CORRENTES_VOLTIMETRO, icone: 'type',
  },
  {
    id: 'amperimetro', tipo: 'AMPERIMETRO', polos: 4, correntePadrao: 5, curvaPadrao: 'C',
    correntes: CORRENTES_AMPERIMETRO, icone: 'type',
  },
  {
    id: 'rele-falta-fase', tipo: 'RELE_FALTA_FASE', polos: 3, correntePadrao: 10, curvaPadrao: 'C',
    correntes: CORRENTES_RELE_FALTA_FASE, icone: 'props',
  },
  {
    id: 'borne-passagem', tipo: 'BORNE_PASSAGEM', polos: 1, correntePadrao: 32, curvaPadrao: 'C',
    correntes: CORRENTES_BORNE, cores: FUNCOES_BORNE, corPadrao: 'fase', icone: 'tag',
  },
] as const satisfies readonly ItemCatalogoModuloQuadro[];
