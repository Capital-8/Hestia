import type { Corpo } from '../tiposCorpo.ts';
import { ACO, ALTURA_EIXO, ALUMINIO, caixa, casca, circulo, COR, CROMADO, eixoX, EIXO_T, GIRO_GARFO, LATERAL, noGarfo, PAR, peca, PLASTICO, PRETO, recorte, torneado, tubo, type P3 } from './motoApoio.ts';

/*
 * Chassi da moto: quadro de tubo em berço, coluna de direção, garfo telescópico, balança com dois amortecedores de mola, pedaleiras,
 * pedais e cavalete lateral.
 */

const MOLA_VOLTAS = 8;
const MOLA_PASSOS = 6;

/** Hélice da mola do amortecedor, no quadro local (eixo = Z); a altura livre é de 196 mm. */
const helice: [string, string, string][] = Array.from({ length: MOLA_VOLTAS * MOLA_PASSOS + 1 }, (_, k) => {
  const a = (2 * Math.PI * k) / MOLA_PASSOS;
  return [(23 * Math.cos(a)).toFixed(2), (23 * Math.sin(a)).toFixed(2), ((k / (MOLA_VOLTAS * MOLA_PASSOS)) * 196).toFixed(2)]; // units-ok: coordenada de fórmula em mm
});

export const revolucao = (id: string, nome: string, pontos: readonly (readonly [number, number])[], em: P3, material: string, rot: P3, seg = 18, extra: Partial<Corpo> = {}): Corpo =>
  peca(id, nome, 'corpo', { tipo: 'revolucao', angulo: '360', segmentos: String(seg), perfil: { tipo: 'poligono', pontos: pontos.map(([r, h]) => [String(r), String(h)]) } }, em, material, rot, extra);

/** Pinos do amortecedor da moto: na balança e no quadro. */
const AM: PinosAmortecedor = { x: 124, y0: 1598, z0: 346, y1: 1436, z1: 664 };

const garfo: Corpo[] = [
  // Bainha de alumínio com o retentor em cima e a ponteira do eixo embaixo; o tubo cromado entra nela.
  revolucao('bainha', 'Bainha do garfo', [[0, -26], [17, -26], [20, -22], [21, 30], [22, 200], [22, 268], [25, 270], [25, 296], [21, 300], [0, 300]], noGarfo(88, 0), ALUMINIO, GIRO_GARFO, 22, PAR),
  eixoX('ponteiraEixo', 'Ponteira do garfo no eixo', 50, 40, [68, 309, ALTURA_EIXO], ALUMINIO, PAR, 20),
  revolucao('tuboGarfo', 'Tubo do garfo', [[0, 290], [15.5, 290], [15.5, 684], [13, 688], [0, 688]], noGarfo(88, 0), CROMADO, GIRO_GARFO, 18, PAR),
  caixa('mesaInferior', 'Mesa inferior', 222, 52, 34, noGarfo(0, 520, 8), PRETO, GIRO_GARFO, {}, 24),
  caixa('mesaSuperior', 'Mesa superior', 222, 52, 22, noGarfo(0, 652, 8), ALUMINIO, GIRO_GARFO, {}, 24),
  caixa('mesaCentro', 'Centro da mesa superior', 120, 72, 20, noGarfo(0, 653, 26), ALUMINIO, GIRO_GARFO, {}, 20),
  revolucao('colunaDirecao', 'Coluna de direção', [[0, 548], [29, 548], [31, 552], [31, 566], [26, 570], [26, 632], [31, 636], [31, 650], [0, 650]], noGarfo(0, 0, 35), PRETO, GIRO_GARFO, 24),
];

const quadro: Corpo[] = [
  tubo('trave', 'Trave superior do quadro', 44, [noGarfo(0, 606, 50), [0, 740, 752], [0, 900, 716], [0, 1040, 704], [0, 1110, 640], [0, 1150, 520], [0, 1156, 400]], PRETO, {}, 14),
  tubo('tuboFrontal', 'Tubo frontal do quadro', 36, [noGarfo(0, 566, 54), [0, 690, 640], [0, 724, 480], [0, 742, 390]], PRETO, {}, 14),
  // Berço duplo: nasce do tubo frontal, passa por baixo do motor e sobe até o eixo da balança.
  tubo('berco', 'Tubo do berço', 25, [[10, 736, 420], [44, 752, 330], [62, 776, 250], [66, 830, 208], [70, 960, 202], [76, 1080, 206], [84, 1146, 250], [90, 1160, 340], [88, 1156, 420]], PRETO, PAR, 9),
  tubo('longarina', 'Longarina do banco', 22, [[30, 1060, 690], [84, 1180, 688], [104, 1330, 700], [108, 1460, 716], [96, 1640, 772], [60, 1800, 838]], PRETO, PAR, 10),
  tubo('reforco', 'Reforço do quadro', 22, [[88, 1158, 440], [104, 1270, 556], [110, 1400, 676], [108, 1440, 706]], PRETO, PAR, 10),
  recorte('chapaPivo', 'Chapa do eixo da balança', [[1130, 222], [1168, 214], [1196, 268], [1214, 330], [1206, 402], [1176, 470], [1140, 462], [1128, 380]], 92, 7, PRETO, PAR, { raio: 14 }),
  eixoX('pinoAmortecedor', 'Pino superior do amortecedor', 20, 38, [102, AM.y1, AM.z1], PRETO, PAR, 12),
  recorte('abaAmortecedor', 'Aba de fixação do amortecedor', [[1408, 690], [1462, 700], [1454, 650], [1436, 644], [1418, 652]], 100, 6, PRETO, PAR, { raio: 6 }),
];

const balanca: Corpo[] = [
  tubo('eixoBalanca', 'Tubo do eixo da balança', 40, [[-98, 1172, 345], [98, 1172, 345]], PRETO, {}, 16, []),
  peca('bracoBalanca', 'Braço da balança', 'corpo', { tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '24', altura: '44', raio: '7' }, caminho: { pontos: [['90', '1172', '345'], ['100', '1290', '337'], ['106', '1400', '329'], ['106', '1668', '306']], raios: ['120', '120'], segmentosPorCurva: '4' } }, [0, 0, 0], PRETO, undefined, PAR),
  caixa('travessaBalanca', 'Travessa da balança', 190, 26, 34, [0, 1268, 321], PRETO, undefined, {}, 8),
  caixa('esticador', 'Esticador da corrente', 7, 74, 34, [121, 1640, ALTURA_EIXO - 17], ACO, undefined, PAR, 3),
  eixoX('porcaEixo', 'Porca do eixo', 30, 14, [124, EIXO_T, ALTURA_EIXO], ACO, PAR, 6),
  recorte('protetorCorrente', 'Protetor da corrente', [[1160, 398], [1240, 412], [1420, 414], [1580, 414], [1690, 402], [1708, 394], [1690, 390], [1570, 402], [1420, 396], [1250, 388], [1170, 380]], 62, 26, PLASTICO, {}, { quina: 3 }),
  recorte('abaProtetor', 'Aba do protetor da corrente', [[1200, 402], [1560, 408], [1620, 406], [1600, 380], [1540, 372], [1240, 366], [1200, 376]], 85, 3, PLASTICO),
];

export interface PinosAmortecedor { x: number; y0: number; z0: number; y1: number; z1: number }

/** Amortecedor com mola helicoidal, do pino de baixo (y0, z0) ao de cima (y1, z1). `extra` = PAR para os dois lados. */
export function amortecedor({ x, y0, z0, y1, z1 }: PinosAmortecedor, extra: Partial<Corpo>): Corpo[] {
  const comp = Math.hypot(y0 - y1, z1 - z0);
  const giroAm: P3 = [(Math.atan2(y0 - y1, z1 - z0) * 180) / Math.PI, 0, 0];
  const em = (s: number): P3 => [x, y0 + ((y1 - y0) * s) / comp, z0 + ((z1 - z0) * s) / comp];
  return [
    revolucao('corpoAmortecedor', 'Corpo do amortecedor', [[0, 20], [14, 20], [17, 24], [17, 52], [27, 56], [27, 62], [15, 64], [15, 150], [9, 152], [9, 270], [27, 272], [27, 284], [20, 290], [20, comp - 20], [0, comp - 20]], em(0), PRETO, giroAm, 18, extra),
    peca('mola', 'Mola do amortecedor', 'corpo', { tipo: 'varredura', perfil: circulo(8, 5), caminho: { pontos: helice, suave: true, segmentosPorCurva: '2' } }, em(70), ACO, giroAm, extra),
    eixoX('olhalInferior', 'Olhal inferior do amortecedor', 34, 26, [x - 13, y0, z0], PRETO, extra, 16),
    eixoX('olhalSuperior', 'Olhal superior do amortecedor', 36, 26, [x - 13, y1, z1], PRETO, extra, 16),
    eixoX('porcaSuperior', 'Porca do amortecedor', 22, 9, [x + 13, y1, z1], CROMADO, extra, 6),
    eixoX('porcaInferior', 'Porca inferior do amortecedor', 20, 8, [x + 13, y0, z0], CROMADO, extra, 6),
    eixoX('pinoInferior', 'Pino inferior do amortecedor', 16, 30, [x - 20, y0, z0], ACO, extra, 10),
  ];
}

/** Borracha de pedaleira: barra de cantos redondos com frisos. */
const pedaleira = (id: string, nome: string, x: number, y: number, z: number, comp: number): Corpo[] => [
  peca(id, nome, 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '34', altura: '24', raio: '8' }, comprimento: String(comp) }, [x, y, z], PLASTICO, LATERAL, PAR),
  peca(`${id}Friso`, 'Friso da borracha', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '36', altura: '26' }, comprimento: '5' }, [x + 12, y, z], PLASTICO, LATERAL, { ...PAR, matriz: { tipo: 'linear', quantidade: '5', passo: ['14', '0', '0'] } }),
];

const comandosPe: Corpo[] = [
  tubo('barraPedaleira', 'Barra das pedaleiras', 20, [[-172, 1092, 284], [-120, 1092, 284], [-92, 1100, 222], [92, 1100, 222], [120, 1092, 284], [172, 1092, 284]], PRETO, {}, 10, [24, 24, 24, 24]),
  ...pedaleira('pedaleira', 'Pedaleira do piloto', 158, 1092, 286, 92),
  // Pedaleira do garupa no suporte em V preso ao quadro.
  tubo('suporteGarupa', 'Suporte da pedaleira do garupa', 16, [[106, 1268, 566], [132, 1330, 466], [136, 1352, 438], [132, 1366, 470], [110, 1392, 660]], PRETO, PAR, 8),
  ...pedaleira('pedaleiraGarupa', 'Pedaleira do garupa', 140, 1350, 438, 84),
  // Câmbio, lado esquerdo; freio, lado direito.
  tubo('pedalCambio', 'Pedal de câmbio', 11, [[112, 1040, 282], [136, 1036, 282], [138, 1000, 280], [140, 925, 268]], ACO, {}, 8, [8, 20]),
  eixoX('borrachaCambio', 'Borracha do pedal de câmbio', 19, 46, [134, 925, 268], PLASTICO, {}, 10, 3),
  eixoX('eixoCambio', 'Eixo do câmbio', 18, 34, [96, 1040, 282], ACO, {}, 10),
  tubo('pedalFreio', 'Pedal de freio', 13, [[-98, 1128, 262], [-146, 1120, 258], [-152, 1060, 246], [-156, 950, 252], [-172, 918, 262]], ACO, {}, 8, [14, 30, 20]),
  caixa('sapataFreio', 'Sapata do pedal de freio', 46, 34, 9, [-186, 912, 258], PLASTICO, undefined, {}, 8),
  tubo('varaoFreio', 'Varão do freio traseiro', 7, [[-96, 1136, 250], [-98, 1360, 240], [-94, EIXO_T - 40, 254]], ACO, {}, 6),
  // Cavalete lateral aberto, com a sapata no chão.
  recorte('suporteCavalete', 'Suporte do cavalete lateral', [[1046, 180], [1100, 184], [1104, 232], [1046, 230]], 84, 10, PRETO, {}, { raio: 8 }),
  tubo('cavalete', 'Cavalete lateral', 19, [[98, 1076, 204], [126, 1058, 170], [196, 1010, 62], [226, 988, 12]], PRETO, {}, 10),
  caixa('sapataCavalete', 'Sapata do cavalete', 54, 44, 8, [232, 984, 0], PRETO, [0, 0, 20], {}, 14),
  torneado('molaCavalete', 'Mola do cavalete', [[0, 0], [9, 0], [9, 12], [0, 12]], [94, 1076, 204], ACO, {}, 10),
];

const paraLamas: Corpo[] = [
  casca('paralamaDianteiro', 'Para-lama dianteiro', 'paralama', COR),
  recorte('suporteParalama', 'Suporte do para-lama dianteiro', [[368, 566], [408, 578], [446, 560], [462, 520], [446, 494], [424, 500]], 60, 9, PRETO, PAR, { raio: 10 }),
];

export const CORPOS_CHASSI: Corpo[] = [...garfo, ...quadro, ...balanca, ...amortecedor(AM, PAR), ...comandosPe, ...paraLamas];
