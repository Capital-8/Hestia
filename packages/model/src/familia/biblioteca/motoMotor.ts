import type { Corpo } from '../tiposCorpo.ts';
import { ACO, ALUMINIO, caixa, cascaGirada, circulo, CROMADO, eixoX, FUNDIDO, GRAFITE, PAR, peca, PLASTICO, PRETO, recorte, torneado, tubo, type P3 } from './motoApoio.ts';

/*
 * Motor monocilíndrico de 4 tempos arrefecido a ar (150 a 160 cc): cárter fundido com as tampas laterais, cilindro inclinado 12° para a
 * frente com aletas, cabeçote, corpo de injeção, vela e escapamento 1 em 1 pelo lado direito.
 */

const INCL = 12;
const SI = Math.sin((INCL * Math.PI) / 180);
const CI = Math.cos((INCL * Math.PI) / 180);
const GIRO: P3 = [INCL, 0, 0];
/** Ponto na linha do cilindro: `s` mm acima da junta com o cárter, `f` mm para trás. */
const cil = (x: number, s: number, f = 0): P3 => [x, 872 - s * SI + f * CI, 438 + s * CI + f * SI];

/** Parafusos em volta de uma tampa lateral. */
const parafusos = (id: string, x: number, pts: readonly (readonly [number, number])[]): Corpo[] =>
  pts.map(([y, z], k) => eixoX(`${id}${k}`, 'Parafuso da tampa', 11, 7, [x, y, z], ACO, {}, 6));

const aleta = (id: string, nome: string, s: number, n: number, dx: number, dy: number): Corpo =>
  caixa(id, nome, dx, dy, 3, cil(0, s), FUNDIDO, GIRO, { matriz: { tipo: 'linear', quantidade: String(n), passo: ['0', String(-Math.round(1040 * SI) / 100), String(Math.round(1040 * CI) / 100)] } }, 22);

export const CORPOS_MOTOR: Corpo[] = [
  recorte('carter', 'Cárter', [[772, 300], [800, 244], [880, 222], [1050, 222], [1118, 250], [1136, 320], [1128, 392], [1080, 438], [985, 452], [800, 446], [772, 400]], -86, 172, FUNDIDO, {}, { raio: 26, quina: 10 }),
  // Lado esquerdo: tampa do magneto, redonda, e tampa do pinhão.
  torneado('tampaMagneto', 'Tampa do magneto', [[0, 0], [90, 0], [90, 20], [87, 27], [80, 30], [62, 31], [60, 38], [38, 39], [36, 33], [20, 32], [18, 37], [0, 38]], [84, 884, 346], GRAFITE, {}, 40),
  recorte('tampaEsquerda', 'Tampa esquerda do cárter', [[842, 262], [900, 244], [1020, 244], [1062, 280], [1062, 400], [1010, 436], [880, 440], [806, 400], [800, 310]], 84, 16, GRAFITE, {}, { raio: 24, quina: 6 }),
  recorte('tampaPinhao', 'Tampa do pinhão', [[1020, 292], [1060, 276], [1120, 284], [1142, 330], [1136, 384], [1092, 408], [1040, 402], [1014, 360]], 84, 30, GRAFITE, {}, { raio: 20, quina: 9 }),
  ...parafusos('parafusoE', 97, [[826, 292], [900, 255], [1000, 256], [1046, 426 - 24], [990, 424], [900, 430], [818, 398]]),
  // Lado direito: tampa da embreagem, maior, com o bujão de óleo.
  recorte('tampaEmbreagem', 'Tampa da embreagem', [[800, 312], [838, 258], [930, 240], [1030, 246], [1086, 290], [1096, 360], [1060, 418], [980, 440], [870, 436], [806, 392]], -112, 28, GRAFITE, {}, { raio: 30, quina: 10 }),
  torneado('tampaDiscos', 'Alojamento da embreagem', [[0, -44], [26, -44], [30, -40], [62, -38], [72, -28], [74, 0], [0, 0]], [-106, 990, 350], GRAFITE, {}, 36),
  ...parafusos('parafusoD', -117, [[826, 322], [856, 268], [940, 252], [1030, 262], [1078, 306], [1048, 410], [960, 428], [850, 416]]),
  eixoX('bujao', 'Bujão do óleo', 24, 14, [-124, 1052, 292], PRETO, {}, 12, 3),
  eixoX('motorPartida', 'Motor de partida', 52, 104, [-52, 800, 470], PRETO, {}, 18, 5),
  recorte('suporteMotor', 'Suporte do motor no quadro', [[1000, 436], [1060, 428], [1150, 452], [1158, 520], [1120, 528], [1040, 476]], 40, 7, PRETO, PAR, { raio: 8 }),
  // Cilindro e cabeçote, com as aletas em chapa fina.
  caixa('cilindro', 'Cilindro', 126, 124, 96, cil(0, -6), FUNDIDO, GIRO, {}, 30),
  aleta('aletaCilindro', 'Aleta do cilindro', 14, 7, 158, 156),
  caixa('cabecote', 'Cabeçote', 134, 130, 62, cil(0, 88), FUNDIDO, GIRO, {}, 26),
  aleta('aletaCabecote', 'Aleta do cabeçote', 92, 4, 170, 166),
  caixa('tampaValvulas', 'Tampa de válvulas', 118, 122, 44, cil(0, 140), GRAFITE, GIRO, {}, 24, 12),
  torneado('tampaComando', 'Tampa do comando', [[0, 0], [33, 0], [33, 12], [28, 18], [0, 20]], cil(58, 120), GRAFITE, {}, 24),
  ...[-1, 1].map((k) => peca(`parafusoValvula${k}`, 'Parafuso da tampa de válvulas', 'corpo', { tipo: 'extrusao', perfil: circulo(13, 6), comprimento: '7' }, cil(38 * k, 183, 30 * k), ACO, GIRO)),
  // Admissão: coletor, corpo de injeção e mangote até a caixa do filtro, atrás da tampa lateral.
  tubo('coletorAdmissao', 'Coletor de admissão', 40, [cil(0, 120, 50), cil(0, 128, 92), [0, 965, 594], [0, 1010, 590]], PRETO, {}, 14),
  caixa('injecao', 'Corpo de injeção', 74, 50, 62, [0, 985, 562], FUNDIDO, undefined, {}, 10, 5),
  tubo('mangote', 'Mangote do filtro', 54, [[0, 1005, 592], [0, 1050, 596], [0, 1090, 600]], PLASTICO, {}, 14),
  caixa('caixaFiltro', 'Caixa do filtro de ar', 172, 190, 176, [0, 1170, 505], PLASTICO, undefined, {}, 24),
  tubo('caboVela', 'Cabo da vela', 8, [cil(-62, 112, -10), cil(-92, 118, -4), cil(-88, 168, 30), [-46, 930, 660], [-20, 985, 690]], PLASTICO, {}, 6),
  eixoX('vela', 'Cachimbo da vela', 20, 42, cil(-100, 112, -10), PLASTICO, {}, 10, 4),
  // Escapamento: coletor curvo na frente, passagem por baixo e ponteira do lado direito.
  tubo('coletor', 'Coletor do escapamento', 32, [cil(-18, 112, -50), cil(-26, 112, -84), [-44, 722, 522], [-58, 712, 440], [-70, 724, 330], [-80, 752, 232], [-88, 820, 192], [-96, 940, 186], [-112, 1080, 200], [-150, 1200, 236], [-186, 1290, 268]], CROMADO, {}, 12),
  torneadoPonteira(),
  cascaGirada('protetorPonteira', 'Protetor térmico da ponteira', 'protetor', ALUMINIO, [-186, 1280 + 212 * 0.951, 264 + 212 * 0.309], 18),
  recorte('suportePonteira', 'Suporte da ponteira', [[1385, 350], [1412, 345], [1445, 452], [1418, 470], [1392, 462]], -150, 6, PRETO, {}, { raio: 6 }),
];

/** Ponteira: cone de entrada, corpo cilíndrico e tampa com a saída, inclinada 18° para cima. */
function torneadoPonteira(): Corpo {
  return peca('ponteira', 'Ponteira do escapamento', 'corpo', {
    tipo: 'revolucao', angulo: '360', segmentos: '36',
    perfil: { tipo: 'poligono', pontos: [['0', '0'], ['18', '0'], ['22', '30'], ['40', '120'], ['50', '170'], ['51', '186'], ['54', '188'], ['54', '204'], ['52', '206'], ['52', '500'], ['54', '502'], ['54', '516'], ['48', '528'], ['26', '534'], ['20', '534'], ['20', '562'], ['16', '562'], ['16', '536'], ['0', '536']] },
  }, [-186, 1280, 264], GRAFITE, [-72, 0, 0]);
}
