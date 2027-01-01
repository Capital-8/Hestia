import type { Corpo } from '../tiposCorpo.ts';
import { ALUMINIO, caixa, casca, COR, CROMADO, GIRO_GARFO, noGarfo, PAR, peca, PLASTICO, PRETO, tubo, type P3 } from './motoApoio.ts';

/*
 * O que se vê por cima e por fora: tanque, banco, rabeta, tampas, farol, painel, guidão com os comandos, espelhos, lanterna, piscas,
 * alça do garupa, placa (sem texto) e os cabos.
 */

const BANCO = 'comp_preto_fosco';
const LENTE = 'comp_vidro_incolor';
const REFLETOR = 'comp_aco';
const LANTERNA = 'comp_alavanca_vermelho_escuro';
const PISCA = 'comp_led_laranja';

const X_PUNHO = 'L / 2 - 126';

const corpoDaMoto: Corpo[] = [
  casca('tanque', 'Tanque de combustível', 'tanque', COR),
  peca('tampaTanque', 'Tampa do tanque', 'tampa', { tipo: 'revolucao', angulo: '360', segmentos: '36', perfil: { tipo: 'poligono', pontos: [['0', '-14'], ['46', '-14'], ['46', '2'], ['43', '5'], ['34', '5'], ['32', '2'], ['29', '2'], ['27', '6'], ['0', '7']] } }, [0, 850, 950], ALUMINIO, [10, 0, 0]),
  casca('aleta', 'Aleta lateral do tanque', 'aleta', COR, undefined, PAR),
  casca('tampaLateral', 'Tampa lateral', 'tampaLateral', PLASTICO, undefined, PAR),
  casca('banco', 'Banco em dois níveis', 'banco', BANCO),
  casca('rabeta', 'Rabeta', 'rabeta', COR),
  casca('lanterna', 'Lanterna traseira', 'lanterna', LANTERNA),
  casca('suportePlaca', 'Para-lama traseiro com o suporte da placa', 'suportePlaca', PLASTICO, [0, 'P - 2002', 0]),
  tubo('alca', 'Alça do garupa', 20, [[112, 1610, 792], [134, 1650, 832], [132, 1740, 884], [112, 1830, 934], [60, 1876, 958], [0, 1884, 962], [-60, 1876, 958], [-112, 1830, 934], [-132, 1740, 884], [-134, 1650, 832], [-112, 1610, 792]], PRETO, {}, 9),
];

/** Placa de moto 200 × 170 sem caracteres: chapa branca com a faixa azul. */
const placa: Corpo[] = [
  caixa('placa', 'Placa (sem texto)', 200, 170, 2, [0, 'P - 70', 630], 'comp_pintura_branca', [-52, 0, 0], {}, 12),
  caixa('faixaPlaca', 'Faixa da placa', 196, 26, 1, [0, 'P - 70 - 42.5', 687.5], 'comp_pintura_azul', [-52, 0, 0], {}, 4),
];

const frente: Corpo[] = [
  casca('caixaFarol', 'Caixa do farol', 'caixaFarol', COR),
  casca('refletor', 'Refletor do farol', 'refletor', REFLETOR),
  casca('lente', 'Lente do farol', 'lente', LENTE),
  casca('visor', 'Visor do painel', 'visor', PLASTICO),
  casca('painel', 'Painel de instrumentos', 'painel', PLASTICO),
  caixa('telaPainel', 'Tela do painel', 128, 40, 2.5, [0, 539, 1032.8], 'comp_vidro_automotivo', [-8, 0, 0], {}, 12),
  ...[-1, 1].map((k) => tubo(`suporteFarol${k}`, 'Suporte do farol', 12, [[86 * k, 470, 800], [92 * k, 500, 812], noGarfo(88 * k, 560)], PRETO, {}, 8)),
  tubo('suportePainel', 'Suporte do painel', 18, [[0, 520, 980], [0, 560, 940], noGarfo(0, 655, 0)], PRETO, {}, 8),
  peca('buzina', 'Buzina', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '66', segmentos: '18' }, comprimento: '22' }, [-46, 640, 650], PRETO, [90, 0, 0]),
  tubo('suporteBuzina', 'Suporte da buzina', 12, [[0, 690, 648], [-20, 668, 652], [-46, 638, 652]], PRETO, {}, 8),
  // Piscas: haste flexível e lente âmbar.
  ...([['F', 486, 906, 78], ['T', 1800, 742, 50]] as const).flatMap(([s, y, z, x]): Corpo[] => [
    tubo(`hastePisca${s}`, 'Haste do pisca', 13, [[x, y, z], [x + 52, y, z]], PLASTICO, PAR, 8, []),
    casca(`pisca${s}`, 'Pisca', 'pisca', PISCA, [x + 46, y, z], PAR),
  ]),
];

const barra: P3[] = [[0, 637, 934], [74, 637, 934], [112, 642, 952], [166, 680, 1020], [212, 708, 1040], ['L / 2 - 140', 738, 1034], ['L / 2 - 6', 772, 1024]];
const espelhada = (pts: readonly P3[]): P3[] => pts.map(([x, y, z]): P3 => [typeof x === 'number' ? -x : `-(${x})`, y, z]);

const guidao: Corpo[] = [
  tubo('guidao', 'Guidão', 22, [...espelhada(barra.slice(1)).reverse(), ...barra], PRETO, {}, 10),
  ...[-1, 1].map((k) => caixa(`castelo${k}`, 'Fixador do guidão', 30, 42, 52, noGarfo(44 * k, 671, 26), PRETO, GIRO_GARFO, {}, 8)),
  // Manopla de borracha com a flange, sobre a ponta do guidão.
  tubo('manopla', 'Manopla', 34, [[X_PUNHO, 741.5, 1033], ['L / 2 - 8', 771.5, 1024.1]], PLASTICO, PAR, 16, []),
  tubo('flangeManopla', 'Flange da manopla', 46, [[`${X_PUNHO} - 2`, 741, 1033.2], [`${X_PUNHO} + 5`, 742.7, 1032.7]], PLASTICO, PAR, 18, []),
  tubo('pesoManopla', 'Peso da ponta do guidão', 28, [['L / 2 - 9', 771.3, 1024.2], ['L / 2 - 3.5', 772.7, 1023.8]], ALUMINIO, PAR, 14, []),
  tubo('punhoComandos', 'Punho de comandos', 46, [[`${X_PUNHO} - 52`, 729, 1036.6], [`${X_PUNHO} - 4`, 740.5, 1033.3]], PLASTICO, PAR, 12, []),
  caixa('botoes', 'Botões do punho', 40, 20, 42, [`${X_PUNHO} - 28`, 758, 1014], PLASTICO, [0, 0, 12], PAR, 6),
  tubo('suporteManete', 'Suporte do manete', 34, [[`${X_PUNHO} - 86`, 720, 1038], [`${X_PUNHO} - 58`, 727.5, 1037]], PRETO, PAR, 12, []),
  caixa('articulacaoManete', 'Articulação do manete', 34, 40, 18, [`${X_PUNHO} - 62`, 704, 1026], PRETO, [0, 0, 12], PAR, 8),
  peca('manete', 'Manete', 'corpo', { tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '13', altura: '9', raio: '4' }, caminho: { suave: true, segmentosPorCurva: '3', pontos: [[`L / 2 + ${X_PUNHO} - 62`, '692', '1034'], [`L / 2 + ${X_PUNHO} - 20`, '684', '1030'], [`L / 2 + ${X_PUNHO} + 50`, '700', '1024'], ['L - 16', '724', '1018']] } }, ['-(L / 2)', 0, 0], ALUMINIO, undefined, PAR),
  // Cilindro-mestre do freio, lado direito.
  caixa('reservatorio', 'Reservatório de fluido de freio', 62, 44, 36, [`-(${X_PUNHO} - 74)`, 706, 1046], PLASTICO, [0, 0, -12], {}, 7),
  caixa('tampaReservatorio', 'Tampa do reservatório', 66, 48, 5, [`-(${X_PUNHO} - 74)`, 706, 1081], PRETO, [0, 0, -12], {}, 8),
  // Espelhos: haste rosqueada no suporte do manete; a altura total da moto regula a haste.
  tubo('hasteEspelho', 'Haste do espelho', 10, [[`${X_PUNHO} - 70`, 724, 1046], [`${X_PUNHO} - 69`, 722, 1086], [`${X_PUNHO} - 50`, 712, 'A - 82'], ['L / 2 - 96', 704, 'A - 48']], PRETO, PAR, 8),
  casca('espelho', 'Espelho retrovisor', 'espelho', PLASTICO, ['L / 2 - 72', 716, 'A - 42'], PAR),
];

const cabos: Corpo[] = [
  tubo('caboEmbreagem', 'Cabo da embreagem', 7, [[`${X_PUNHO} - 66`, 700, 1030], [150, 620, 1010], [80, 560, 940], [60, 590, 840], [56, 680, 720], [70, 790, 560]], PLASTICO, {}, 6),
  tubo('caboAcelerador', 'Cabo do acelerador', 7, [[`-(${X_PUNHO} - 30)`, 724, 1018], [-150, 620, 1002], [-76, 570, 930], [-56, 606, 830], [-50, 700, 736]], PLASTICO, {}, 6),
  tubo('mangueiraFreio', 'Mangueira do freio dianteiro', 9, [[`-(${X_PUNHO} - 74)`, 690, 1052], [-170, 600, 1014], [-116, 520, 930], [-112, 510, 800], [-112, 478, 640], [-100, 470, 500], noGarfo(-78, 140, 82)], PLASTICO, {}, 8),
];

/** Bloco óptico: parábola com a lâmpada no centro, por trás da lente. */
const optica: Corpo[] = [
  peca('parabola', 'Parábola do farol', 'visor', { tipo: 'revolucao', angulo: '360', segmentos: '32', perfil: { tipo: 'poligono', pontos: [['0', '0'], ['50', '0'], ['50', '9'], ['46', '9'], ['34', '4'], ['15', '2'], ['15', '14'], ['12', '17'], ['0', '18']] } }, [0, 360, 806], CROMADO, [106.7, 0, 0]),
];

export const CORPOS_CARENAGEM: Corpo[] = [...corpoDaMoto, ...placa, ...frente, ...guidao, ...cabos, ...optica];
