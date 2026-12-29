import type { Familia } from '../tipos.ts';
import { ALTURAS_PADRAO_ELETRICA } from './alturasPadraoEletrica.ts';
import { parametroLed } from './pecasEletricasPlacas.ts';
import { corposTomadaInterruptorPlaca } from './pecasEletricasModulosCorpos.ts';
import {
  MATERIAL_CAIXA_PADRAO,
  MATERIAL_CROMADO_PADRAO,
  MATERIAL_ELETRICO_PADRAO,
  MATERIAL_PRETO_PADRAO,
  MATERIAL_VIDRO_PADRAO,
  criarPecaEletrica,
  corposCaixaPassagemPiso,
  ligacoesCaixaPiso,
  ligacoesLuminariaParede,
  ligacoesParede,
  ligacoesParedeSala,
  ligacoesPiso,
  ligacoesTeto,
  parametrosCaixaEletrica,
  parametrosDispositivo,
  parametrosDispositivoTeto,
  parametrosLuminariaParede,
  paredeCirculo,
  paredeRetangulo,
  planoRetangulo,
  planoCirculo,
  simboloCircular,
  simboloCircularParede,
  simboloRetangular,
  simboloRetangularParede,
  tiposLuminariaNova,
  tiposPeca,
} from './pecasEletricasApoio.ts';
import { ligacoesMedidor031, PARAMETROS_QGBT_031 } from './medicao031.ts';
import { comOrientacaoECaixa } from './eletricaEncaixe.ts';
import { corposMedidorEletronico031, corposQuadroGeralQGBT031 } from './medicaoEquipCorpos031.ts';

/*
 * Peças elétricas novas (0.3.0): interruptor + tomada, tomada e caixa de piso, botões e campainha, cigarra, quadro geral,
 * caixa de telefone, medidor, minuteria, saídas de som, relógios, ponto de luz de emergência, refletor e lâmpada de
 * sinalização. Cada uma tem tipo próprio com medidas e altura usuais (valor típico de mercado, conferir), corpos 3D simples,
 * ligações de força/eletroduto e símbolo de planta. Nas peças de parede a face da parede fica em y = 0 e o corpo ocupa o ambiente (y = −P..0);
 * nas placas com caixa traseira embutida a frente fica em y < 0 e a caixa entra na parede até y = P.
 */

const EL = MATERIAL_ELETRICO_PADRAO;
const CZ = MATERIAL_CAIXA_PADRAO;
const VI = MATERIAL_VIDRO_PADRAO;
const PR = MATERIAL_PRETO_PADRAO;
const CR = MATERIAL_CROMADO_PADRAO;

/** Interruptor + tomada: espelho duplo na parede com módulo de tomada e tecla. */
export const FAMILIA_INTERRUPTOR_TOMADA: Familia = comOrientacaoECaixa(criarPecaEletrica({
  id: 'fam_interruptor_tomada',
  nome: 'Interruptor + tomada',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Interruptor + tomada em placa 4×2 retrato branca fosca (76 × 114 mm típicos, conferir), uma peça com janela central de ~57% × 57% dividida em duas posições empilhadas: tecla em cima e tomada 2P+T 10 A embaixo, caixa traseira 4×2 reaproveitada e altura de instalação hInst (1,10 m padrão). Ponto de força e eletroduto saem do fundo. Símbolo de planta com tomada e comando; a face do módulo fica vermelha em 220 V e aceita LED laranja opcional. CONFERIR dimensões e potência.',
  hospedagem: 'parede',
  parametros: [...parametrosDispositivo(76, 114, 50, ALTURAS_PADRAO_ELETRICA.interruptor, 1000), parametroLed()],
  corpos: corposTomadaInterruptorPlaca(true),
  ligacoes: ligacoesParede(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposPeca([20, 25], { L: 76, A: 114, P: 50, hInst: ALTURAS_PADRAO_ELETRICA.interruptor }),
  tipoPadrao: 'dn20',
  simbolos: [simboloRetangular('IT')],
}), '4x2');

/** Tomada de piso: placa quadrada no piso com tampa e dois poços. */
export const FAMILIA_TOMADA_PISO: Familia = criarPecaEletrica({
  id: 'fam_tomada_piso',
  nome: 'Tomada de piso',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Tomada de piso em placa quadrada rente ao piso, com caixa embutida e dois poços de tomada. Ponto de força no topo e eletroduto pela base. Símbolo de planta quadrado com triângulo. CONFERIR dimensões e potência.',
  hospedagem: 'nivel',
  parametros: parametrosDispositivo(120, 20, 120, 0, 1000),
  corpos: [
    planoRetangulo('caixa', 'Caixa de piso', 'corpo', 'L / 2', 'P / 2', 'hInst', 'L', 'P', 'A - 8', PR, '4'),
    planoRetangulo('tampa', 'Tampa da tomada', 'tampa', 'L / 2', 'P / 2', 'hInst + A - 8', 'L', 'P', '8', EL, '3'),
    planoCirculo('poco1', 'Poço esquerdo', 'generico', 'L * 0.36', 'P * 0.5', 'hInst + A - 3', 'min(L, P) * 0.18', '3', PR, '12'),
    planoCirculo('poco2', 'Poço direito', 'generico', 'L * 0.64', 'P * 0.5', 'hInst + A - 3', 'min(L, P) * 0.18', '3', PR, '12'),
  ],
  ligacoes: ligacoesPiso(),
  ifc: { classe: 'IFCOUTLET' },
  tipos: tiposPeca([20, 25], { L: 120, A: 20, P: 120, hInst: 0 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloRetangular('TP')],
});

/** Caixa de passagem de piso: caixa quadrada com tampa parafusada, corpo embutido abaixo do piso e buchas. */
export const FAMILIA_CAIXA_PASSAGEM_PISO: Familia = criarPecaEletrica({
  id: 'fam_caixa_passagem_piso',
  nome: 'Caixa de passagem de piso',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Caixa de passagem de piso quadrada (100, 150 ou 200 mm, profundidade 60 mm típica, conferir), com tampa parafusada no piso e corpo embutido abaixo da face. Entradas de eletroduto nas quatro laterais e no fundo, com bucha. Símbolo de planta quadrado com a letra P.',
  hospedagem: 'nivel',
  parametros: parametrosCaixaEletrica(150, 60, 150, 0),
  corpos: corposCaixaPassagemPiso({ caixa: CZ, tampa: EL, cromado: CR }),
  ligacoes: ligacoesCaixaPiso(),
  ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
  tipos: [
    ...tiposPeca([20, 25], { L: 150, A: 60, P: 150, hInst: 0 }),
    { id: 'cp100', nome: '100 × 100 × 60 (DN 20)', valores: { DN: 20, L: 100, A: 60, P: 100, hInst: 0 } },
    { id: 'cp150', nome: '150 × 150 × 60 (DN 20)', valores: { DN: 20, L: 150, A: 60, P: 150, hInst: 0 } },
    { id: 'cp200', nome: '200 × 200 × 60 (DN 20)', valores: { DN: 20, L: 200, A: 60, P: 200, hInst: 0 } },
  ],
  tipoPadrao: 'dn20',
  simbolos: [simboloRetangular('P')],
});

/** Botão de campainha de parede: espelho e botão saliente. */
export const FAMILIA_BOTAO_CAMPAINHA_PAREDE: Familia = criarPecaEletrica({
  id: 'fam_botao_campainha_parede',
  nome: 'Botão de campainha de parede',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Botão de campainha de parede em espelho, com altura de instalação hInst (1,20 m padrão). Ponto de força e eletroduto saem do fundo. Símbolo de planta com círculo e ponto central. CONFERIR dimensões e altura.',
  hospedagem: 'parede',
  parametros: parametrosDispositivo(80, 80, 30, 1200, 0),
  corpos: [
    paredeRetangulo('caixa', 'Caixa do botão', 'corpo', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', 'P', EL, '4'),
    paredeRetangulo('espelho', 'Espelho do botão', 'tampa', 'L / 2', '0 - P - 4', 'hInst + A / 2', 'L - 8', 'A - 8', '4', EL, '3'),
    paredeCirculo('botao', 'Botão', 'tampa', 'L / 2', '0 - P - 9', 'hInst + A / 2', 'min(L, A) * 0.45', '5', PR, '16'),
  ],
  ligacoes: ligacoesParedeSala(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposPeca([20, 25], { L: 80, A: 80, P: 30, hInst: 1200 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircularParede('BC')],
});

/** Botão de campainha de piso: placa e botão no piso. */
export const FAMILIA_BOTAO_CAMPAINHA_PISO: Familia = criarPecaEletrica({
  id: 'fam_botao_campainha_piso',
  nome: 'Botão de campainha de piso',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Botão de campainha de piso em placa quadrada rente ao piso, com botão central. Ponto de força no topo e eletroduto pela base. Símbolo de planta quadrado com círculo e ponto. CONFERIR dimensões e altura.',
  hospedagem: 'nivel',
  parametros: parametrosDispositivo(100, 20, 100, 0, 0),
  corpos: [
    planoRetangulo('caixa', 'Caixa do botão de piso', 'corpo', 'L / 2', 'P / 2', 'hInst', 'L', 'P', 'A - 8', PR, '4'),
    planoRetangulo('tampa', 'Tampa do botão', 'tampa', 'L / 2', 'P / 2', 'hInst + A - 8', 'L', 'P', '8', EL, '3'),
    planoCirculo('botao', 'Botão', 'tampa', 'L / 2', 'P / 2', 'hInst + A - 4', 'min(L, P) * 0.42', '4', CR, '16'),
  ],
  ligacoes: ligacoesPiso(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposPeca([20, 25], { L: 100, A: 20, P: 100, hInst: 0 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircular('BP')],
});

/** Campainha de parede: caixa, cúpula e badalo. */
export const FAMILIA_CAMPAINHA: Familia = criarPecaEletrica({
  id: 'fam_campainha',
  nome: 'Campainha',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Campainha de parede com caixa, cúpula circular e badalo, na altura de instalação hInst (2,20 m padrão). Ponto de força e eletroduto saem do fundo. Símbolo de planta com círculo e meia-lua lateral. CONFERIR dimensões e altura.',
  hospedagem: 'parede',
  parametros: parametrosDispositivo(100, 100, 40, 2200, 5),
  corpos: [
    paredeRetangulo('caixa', 'Caixa da campainha', 'corpo', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', 'P', EL, '6'),
    paredeCirculo('cupula', 'Cúpula da campainha', 'tampa', 'L / 2', '0 - P - 6', 'hInst + A / 2', 'min(L, A) * 0.72', '6', CR, '20'),
    paredeCirculo('badalo', 'Badalo', 'generico', 'L / 2', '0 - P - 10', 'hInst + A / 2', 'min(L, A) * 0.22', '4', PR, '12'),
  ],
  ligacoes: ligacoesParedeSala(),
  ifc: { classe: 'IFCALARM' },
  tipos: tiposPeca([20, 25], { L: 100, A: 100, P: 40, hInst: 2200 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircularParede('CA')],
});

/** Cigarra de parede: caixa com grade circular. */
export const FAMILIA_CIGARRA: Familia = criarPecaEletrica({
  id: 'fam_cigarra',
  nome: 'Cigarra',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Cigarra de parede com caixa e grade circular, na altura de instalação hInst (2,20 m padrão). Ponto de força e eletroduto saem do fundo. Símbolo de planta com círculo e traço de sinal. CONFERIR dimensões e altura.',
  hospedagem: 'parede',
  parametros: parametrosDispositivo(80, 80, 40, 2200, 5),
  corpos: [
    paredeRetangulo('caixa', 'Caixa da cigarra', 'corpo', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', 'P', EL, '6'),
    paredeCirculo('grade', 'Grade da cigarra', 'tampa', 'L / 2', '0 - P - 5', 'hInst + A / 2', 'min(L, A) * 0.7', '5', PR, '20'),
    paredeCirculo('centro', 'Centro da cigarra', 'generico', 'L / 2', '0 - P - 7', 'hInst + A / 2', 'min(L, A) * 0.26', '3', CR, '12'),
  ],
  ligacoes: ligacoesParedeSala(),
  ifc: { classe: 'IFCALARM' },
  tipos: tiposPeca([20, 25], { L: 80, A: 80, P: 40, hInst: 2200 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircularParede('CG')],
});

/** Quadro geral de baixa tensão (QGBT): caixa de chapa, porta com visor, barramentos e disjuntores gerais. */
export const FAMILIA_QUADRO_GERAL: Familia = criarPecaEletrica({
  id: 'fam_quadro_geral',
  nome: 'Quadro geral',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Quadro geral de baixa tensão (QGBT) de parede em caixa de chapa cinza, com moldura, porta com visor, fecho e dobradiças, barramentos de fase, neutro e terra, disjuntores gerais (quantidade editável), knockouts em relevo no topo e na base e entradas de eletroduto no fundo, nas laterais, no topo e na base. Altura de instalação hInst editável (1,20 m padrão). Símbolo de planta retangular com diagonal e meia-área cheia. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: [...parametrosDispositivo(600, 800, 160, 1200, 0, 4000, [20, 25, 32]), ...PARAMETROS_QGBT_031],
  corpos: corposQuadroGeralQGBT031(),
  ligacoes: ligacoesParedeSala(),
  ifc: { classe: 'IFCELECTRICDISTRIBUTIONBOARD', tipoPredefinido: 'DISTRIBUTIONBOARD' },
  tipos: tiposPeca([20, 25, 32], { L: 600, A: 800, P: 160, hInst: 1200 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloRetangularParede('QG')],
});

/** Caixa de telefone de parede: caixa com porta e painel frontal. */
export const FAMILIA_CAIXA_TELEFONE: Familia = criarPecaEletrica({
  id: 'fam_caixa_telefone',
  nome: 'Caixa de telefone',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Caixa de telefone de parede em caixa metálica com porta e painel frontal, na altura de instalação hInst (1,40 m padrão). Entradas de eletroduto no fundo e nas laterais/topo/base. Símbolo de planta quadrado hachurado. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosDispositivo(300, 400, 100, 1400, 0),
  corpos: [
    paredeRetangulo('caixa', 'Caixa de telefone', 'corpo', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', 'P', CZ, '6'),
    paredeRetangulo('porta', 'Porta da caixa', 'tampa', 'L / 2', '0 - P - 6', 'hInst + A / 2', 'L - 20', 'A - 20', '6', EL, '4'),
    paredeRetangulo('painel', 'Painel de ligações', 'generico', 'L / 2', '0 - P - 8', 'hInst + A * 0.55', 'L * 0.5', 'A * 0.24', '2', PR, '2'),
  ],
  ligacoes: ligacoesParedeSala(),
  ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
  tipos: tiposPeca([20, 25], { L: 300, A: 400, P: 100, hInst: 1400 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloRetangularParede('CT')],
});

/** Medidor eletrônico de parede: corpo cinza claro, mostrador LCD opaco, base com bornes e selo. */
export const FAMILIA_MEDIDOR: Familia = criarPecaEletrica({
  id: 'fam_medidor',
  nome: 'Medidor',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Medidor eletrônico de parede com corpo cinza claro, moldura frontal, mostrador LCD opaco, base com bornes de latão e selo (165 × 230 × 80 mm típicos, editáveis, conferir), na altura de instalação hInst (1,40 m padrão). Ponto de força nos bornes e entradas de eletroduto na base, nas laterais e no topo. Símbolo de planta retangular com o texto Med.',
  hospedagem: 'parede',
  parametros: parametrosDispositivo(165, 230, 80, 1400, 0),
  corpos: corposMedidorEletronico031(),
  ligacoes: ligacoesMedidor031(),
  ifc: { classe: 'IFCFLOWMETER', tipoPredefinido: 'ENERGYMETER' },
  tipos: tiposPeca([20, 25], { L: 165, A: 230, P: 80, hInst: 1400 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloRetangularParede('Med')],
});

/** Ponto de luz de emergência de teto: corpo com lente e módulo central. */
export const FAMILIA_PONTO_LUZ_EMERGENCIA: Familia = criarPecaEletrica({
  id: 'fam_ponto_luz_emergencia',
  nome: 'Ponto de luz de emergência',
  categoria: 'luminaria',
  descricao:
    'Ponto de luz de emergência de teto, fixado sobreposto ao forro, com corpo, lente inferior e módulo central. Ponto de força no topo e eletroduto lateral/entradas. Símbolo de planta circular com meia-lua cheia. CONFERIR dimensões e potência.',
  hospedagem: 'nivel',
  parametros: parametrosDispositivoTeto(320, 100, 220, 8),
  corpos: [
    planoRetangulo('corpo', 'Corpo do ponto de emergência', 'corpo', 'L / 2', 'P / 2', '10', 'L', 'P', 'A - 10', EL, '8'),
    planoRetangulo('lente', 'Lente do ponto de emergência', 'visor', 'L / 2', 'P / 2', '0', 'L - 20', 'P - 20', '10', VI, '6'),
    planoRetangulo('modulo', 'Módulo central', 'generico', 'L / 2', 'P / 2', '0', 'L * 0.3', 'P * 0.3', '6', PR, '3'),
  ],
  ligacoes: ligacoesTeto(),
  ifc: { classe: 'IFCLIGHTFIXTURE' },
  tipos: tiposLuminariaNova({ L: 320, A: 100, P: 220, potencia: 8 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircular('LE')],
  montagemTeto: { modo: 'sobreposta' },
});

/** Refletor de teto: caixa com corpo, visor inferior e suporte. */
export const FAMILIA_REFLETOR: Familia = criarPecaEletrica({
  id: 'fam_refletor',
  nome: 'Refletor',
  categoria: 'luminaria',
  descricao:
    'Refletor de teto fixado sobreposto ao forro, com corpo, visor inferior e suporte. Ponto de força no topo e eletroduto lateral/entradas. Símbolo de planta com anel circular. CONFERIR dimensões e potência.',
  hospedagem: 'nivel',
  parametros: parametrosDispositivoTeto(250, 120, 180, 30),
  corpos: [
    planoRetangulo('corpo', 'Corpo do refletor', 'corpo', 'L / 2', 'P / 2', '20', 'L - 30', 'P - 30', 'A - 20', CZ, '6'),
    planoRetangulo('visor', 'Vidro do refletor', 'visor', 'L / 2', 'P / 2', '12', 'L - 50', 'P - 50', '8', VI, '4'),
    planoRetangulo('suporte', 'Suporte do refletor', 'generico', 'L / 2', 'P / 2', '0', 'L * 0.3', 'P * 0.3', '12', PR, '4'),
  ],
  ligacoes: ligacoesTeto(15),
  ifc: { classe: 'IFCLIGHTFIXTURE' },
  tipos: tiposLuminariaNova({ L: 250, A: 120, P: 180, potencia: 30 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircular('RF')],
  montagemTeto: { modo: 'sobreposta' },
});

/** Lâmpada de sinalização de parede: caixa com lente circular. */
export const FAMILIA_LAMPADA_SINALIZACAO: Familia = criarPecaEletrica({
  id: 'fam_lampada_sinalizacao',
  nome: 'Lâmpada de sinalização',
  categoria: 'luminaria',
  descricao:
    'Lâmpada de sinalização de parede em caixa com lente circular, na altura de instalação hInst (2,20 m padrão). Ponto de força e eletroduto saem do fundo; entradas laterais, topo e base. Símbolo de planta circular com cruz. CONFERIR dimensões e potência.',
  hospedagem: 'parede',
  parametros: parametrosLuminariaParede(100, 100, 60, 2200, 5),
  corpos: [
    paredeRetangulo('caixa', 'Caixa da lâmpada de sinalização', 'corpo', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', 'P', EL, '6'),
    paredeCirculo('lente', 'Lente da lâmpada de sinalização', 'visor', 'L / 2', '0 - P - 6', 'hInst + A / 2', 'min(L, A) * 0.65', '6', VI, '20'),
    paredeCirculo('nucleo', 'Núcleo', 'generico', 'L / 2', '0 - P - 8', 'hInst + A / 2', 'min(L, A) * 0.22', '2', PR, '12'),
  ],
  ligacoes: ligacoesLuminariaParede(),
  ifc: { classe: 'IFCLIGHTFIXTURE' },
  tipos: tiposLuminariaNova({ L: 100, A: 100, P: 60, hInst: 2200, E: 3, potencia: 5 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircularParede('LS')],
});

/** Minuteria de parede: caixa com mostrador circular e indicador. */
export const FAMILIA_MINUTERIA: Familia = criarPecaEletrica({
  id: 'fam_minuteria',
  nome: 'Minuteria',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Minuteria de parede em caixa com mostrador circular e indicador, na altura de instalação hInst (1,30 m padrão). Ponto de força e eletroduto saem do fundo. Símbolo de planta circular com a letra M. CONFERIR dimensões.',
  hospedagem: 'parede',
  parametros: parametrosDispositivo(100, 100, 40, 1300, 0),
  corpos: [
    paredeRetangulo('caixa', 'Caixa da minuteria', 'corpo', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', 'P', EL, '6'),
    paredeCirculo('mostrador', 'Mostrador da minuteria', 'tampa', 'L / 2', '0 - P - 5', 'hInst + A / 2', 'min(L, A) * 0.68', '5', PR, '20'),
    paredeRetangulo('indicador', 'Indicador', 'generico', 'L / 2', '0 - P - 7', 'hInst + A * 0.58', '4', 'A * 0.18', '2', CR, '1'),
  ],
  ligacoes: ligacoesParedeSala(),
  ifc: { classe: 'IFCSWITCHINGDEVICE' },
  tipos: tiposPeca([20, 25], { L: 100, A: 100, P: 40, hInst: 1300 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircularParede('M')],
});

/** Saída de som de teto: corpo circular com grade. */
export const FAMILIA_SAIDA_SOM_TETO: Familia = criarPecaEletrica({
  id: 'fam_saida_som_teto',
  nome: 'Saída de som de teto',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Saída de som de teto, fixada sobreposta ao forro, com corpo circular e grade. Ponto de força no topo e eletroduto lateral/entradas. Símbolo de planta circular com alto-falante. CONFERIR dimensões e potência.',
  hospedagem: 'nivel',
  parametros: parametrosDispositivoTeto(160, 70, 160, 0),
  corpos: [
    planoCirculo('corpo', 'Corpo da saída de som', 'corpo', 'L / 2', 'P / 2', '12', 'min(L, P)', 'A - 12', EL, '20'),
    planoCirculo('grade', 'Grade da saída de som', 'tampa', 'L / 2', 'P / 2', '0', 'min(L, P) * 0.72', '12', PR, '20'),
  ],
  ligacoes: ligacoesTeto(),
  ifc: { classe: 'IFCAUDIOVISUALAPPLIANCE', tipoPredefinido: 'SPEAKER' },
  tipos: tiposLuminariaNova({ L: 160, A: 70, P: 160, potencia: 0 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircular('SOM')],
  montagemTeto: { modo: 'sobreposta' },
});

/** Saída de som de parede: caixa com grade circular. */
export const FAMILIA_SAIDA_SOM_PAREDE: Familia = criarPecaEletrica({
  id: 'fam_saida_som_parede',
  nome: 'Saída de som de parede',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Saída de som de parede em caixa com grade circular, na altura de instalação hInst (2,20 m padrão). Ponto de força e eletroduto saem do fundo. Símbolo de planta com círculo e alto-falante. CONFERIR dimensões e potência.',
  hospedagem: 'parede',
  parametros: parametrosDispositivo(140, 140, 40, 2200, 0),
  corpos: [
    paredeRetangulo('caixa', 'Caixa da saída de som', 'corpo', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', 'P', EL, '6'),
    paredeCirculo('grade', 'Grade da saída de som', 'tampa', 'L / 2', '0 - P - 5', 'hInst + A / 2', 'min(L, A) * 0.68', '5', PR, '20'),
    paredeCirculo('centro', 'Centro da grade', 'generico', 'L / 2', '0 - P - 7', 'hInst + A / 2', 'min(L, A) * 0.24', '3', CR, '12'),
  ],
  ligacoes: ligacoesParedeSala(),
  ifc: { classe: 'IFCAUDIOVISUALAPPLIANCE', tipoPredefinido: 'SPEAKER' },
  tipos: tiposPeca([20, 25], { L: 140, A: 140, P: 40, hInst: 2200 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircularParede('SOM')],
});

/** Relógio de teto: corpo circular com aro, visor e ponteiros. */
export const FAMILIA_RELOGIO_TETO: Familia = criarPecaEletrica({
  id: 'fam_relogio_teto',
  nome: 'Relógio de teto',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Relógio de teto, fixado sobreposto ao forro, com corpo circular, aro, visor e ponteiros. Ponto de força no topo e eletroduto lateral/entradas. Símbolo de planta circular com ponteiros. CONFERIR dimensões e potência.',
  hospedagem: 'nivel',
  parametros: parametrosDispositivoTeto(300, 60, 300, 0),
  corpos: [
    planoCirculo('corpo', 'Corpo do relógio', 'corpo', 'L / 2', 'P / 2', '12', 'min(L, P)', 'A - 12', EL, '24'),
    planoCirculo('aro', 'Aro do relógio', 'tampa', 'L / 2', 'P / 2', '0', 'min(L, P)', '12', CZ, '24'),
    planoCirculo('visor', 'Visor do relógio', 'visor', 'L / 2', 'P / 2', '0', 'min(L, P) * 0.78', '4', VI, '24'),
    planoRetangulo('ponteiroH', 'Ponteiro das horas', 'generico', 'L * 0.56', 'P / 2', '0', 'L * 0.22', '6', '2', PR, '1'),
    planoRetangulo('ponteiroV', 'Ponteiro dos minutos', 'generico', 'L / 2', 'P * 0.44', '0', '6', 'P * 0.22', '2', PR, '1'),
  ],
  ligacoes: ligacoesTeto(),
  ifc: { classe: 'IFCELECTRICAPPLIANCE' },
  tipos: tiposLuminariaNova({ L: 300, A: 60, P: 300, potencia: 0 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircular('REL')],
  montagemTeto: { modo: 'sobreposta' },
});

/** Relógio de parede: caixa circular com aro, visor e ponteiros. */
export const FAMILIA_RELOGIO_PAREDE: Familia = criarPecaEletrica({
  id: 'fam_relogio_parede',
  nome: 'Relógio de parede',
  categoria: 'dispositivo_eletrico',
  descricao:
    'Relógio de parede em caixa circular com aro, visor e ponteiros, na altura de instalação hInst (1,80 m padrão). Ponto de força e eletroduto saem do fundo. Símbolo de planta circular com ponteiros. CONFERIR dimensões e potência.',
  hospedagem: 'parede',
  parametros: parametrosDispositivo(300, 300, 50, 1800, 0),
  corpos: [
    paredeRetangulo('caixa', 'Caixa do relógio', 'corpo', 'L / 2', '0 - P', 'hInst + A / 2', 'L', 'A', 'P', EL, '10'),
    paredeCirculo('aro', 'Aro do relógio', 'tampa', 'L / 2', '0 - P - 8', 'hInst + A / 2', 'min(L, A) * 0.9', '8', CZ, '24'),
    paredeCirculo('visor', 'Visor do relógio', 'visor', 'L / 2', '0 - P - 10', 'hInst + A / 2', 'min(L, A) * 0.78', '2', VI, '24'),
    paredeRetangulo('ponteiroH', 'Ponteiro das horas', 'generico', 'L * 0.55', '0 - P - 12', 'hInst + A / 2', 'L * 0.22', '6', '2', PR, '1'),
    paredeRetangulo('ponteiroV', 'Ponteiro dos minutos', 'generico', 'L / 2', '0 - P - 12', 'hInst + A * 0.62', '6', 'A * 0.22', '2', PR, '1'),
  ],
  ligacoes: ligacoesParedeSala(),
  ifc: { classe: 'IFCELECTRICAPPLIANCE' },
  tipos: tiposPeca([20, 25], { L: 300, A: 300, P: 50, hInst: 1800 }),
  tipoPadrao: 'dn20',
  simbolos: [simboloCircularParede('REL')],
});

/** Peças elétricas novas que substituem os desenhos legados do conjunto padrão. */
export const PECAS_ELETRICAS: Familia[] = [
  FAMILIA_INTERRUPTOR_TOMADA,
  FAMILIA_TOMADA_PISO,
  FAMILIA_CAIXA_PASSAGEM_PISO,
  FAMILIA_BOTAO_CAMPAINHA_PAREDE,
  FAMILIA_BOTAO_CAMPAINHA_PISO,
  FAMILIA_CAMPAINHA,
  FAMILIA_CIGARRA,
  FAMILIA_QUADRO_GERAL,
  FAMILIA_CAIXA_TELEFONE,
  FAMILIA_MEDIDOR,
  FAMILIA_PONTO_LUZ_EMERGENCIA,
  FAMILIA_REFLETOR,
  FAMILIA_LAMPADA_SINALIZACAO,
  FAMILIA_MINUTERIA,
  FAMILIA_SAIDA_SOM_TETO,
  FAMILIA_SAIDA_SOM_PAREDE,
  FAMILIA_RELOGIO_TETO,
  FAMILIA_RELOGIO_PAREDE,
];
