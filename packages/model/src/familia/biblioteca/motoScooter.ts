import type { Corpo } from '../tiposCorpo.ts';
import { ACO, ALUMINIO, caixa, casca, cascaGirada, circulo, COR, CROMADO, eixoX, GRAFITE, PAR, peca, PLASTICO, PRETO, recorte, torneado, tubo, type P3 } from './motoApoio.ts';
import { amortecedor, revolucao } from './motoChassi.ts';
import { disco, roda } from './motoRodas.ts';

/*
 * Corpos da scooter 125: escudo frontal com farol, piso plano, corpo monobloco com o banco em cima, motor com transmissão automática na
 * balança (lado esquerdo), rodas de 12" na frente (90/90-12, Ø 467) e 10" atrás (100/90-10, Ø 434).
 */

const LENTE = 'comp_vidro_incolor';
const PISCA = 'comp_led_laranja';
const LANTERNA = 'comp_alavanca_vermelho_escuro';

const YD = 233.5;
const ZD = 233.5;
const YT = 1533.5;
const ZT = 217;

// Garfo telescópico inclinado 26°, linha passando pelo eixo da roda.
const S = Math.sin((26 * Math.PI) / 180);
const C = Math.cos((26 * Math.PI) / 180);
const garfo = (x: number, s: number, f = 0): P3 => [x, YD + s * S + f * C, ZD + s * C - f * S];
const GIRO: P3 = [-26, 0, 0];

const rodas: Corpo[] = [
  ...roda('D', 'dianteira', [0, YD, ZD], 45, 31, 44, 75, 5),
  ...roda('T', 'traseira', [0, YT, ZT], 50, 35, 52, 91.5, 5),
  disco(190, [-52, YD, ZD]),
  torneado('aranhaDisco', 'Fixação do disco no cubo', [[9, 2], [60, 2], [60, 5], [40, 7], [36, 14], [9, 14]], [-52, YD, ZD], PRETO, {}, 20),
  caixa('pinca', 'Pinça de freio', 42, 40, 78, garfo(-56, 46, 62), ALUMINIO, GIRO, {}, 8, 5),
  eixoX('eixoD', 'Eixo dianteiro', 14, 176, [-88, YD, ZD], ACO, {}, 12),
  revolucao('bainha', 'Bainha do garfo', [[0, -24], [15, -24], [18, -20], [19, 30], [19, 176], [22, 178], [22, 196], [18, 200], [0, 200]], garfo(70, 0), PRETO, GIRO, 18, PAR),
  revolucao('tuboGarfo', 'Tubo do garfo', [[0, 190], [13.5, 190], [13.5, 372], [0, 372]], garfo(70, 0), CROMADO, GIRO, 14, PAR),
  caixa('mesa', 'Mesa do garfo', 180, 50, 30, garfo(0, 350, 6), PRETO, GIRO, {}, 20),
  revolucao('coluna', 'Coluna de direção', [[0, 372], [22, 372], [22, 790], [0, 790]], garfo(0, 0, 20), PRETO, GIRO, 16),
  casca('paralama', 'Para-lama dianteiro', 'sParalama', COR),
  recorte('suporteParalama', 'Suporte do para-lama', [[292, 452], [330, 448], [346, 410], [322, 390], [296, 402]], 54, 8, PRETO, PAR, { raio: 8 }),
];

const carroceria: Corpo[] = [
  casca('escudo', 'Escudo frontal', 'sEscudo', COR),
  casca('aba', 'Aba lateral do escudo', 'sAba', COR, undefined, PAR),
  casca('interno', 'Painel interno do escudo', 'sInterno', PLASTICO),
  // Porta-objetos do painel interno, com a chave.
  caixa('portaObjetos', 'Tampa do porta-objetos', 250, 12, 170, [0, 567, 590], PRETO, [-10, 0, 0], {}, 5, 4),
  revolucao('chave', 'Miolo da chave', [[0, 0], [17, 0], [17, 8], [13, 12], [0, 12]], [86, 594, 812], ACO, [-90, 0, 0], 16),
  casca('piso', 'Piso com a saia lateral', 'sPiso', PLASTICO),
  ...[-1, 0, 1].map((k) => caixa(`frisoPiso${k}`, 'Friso do piso', 62, 250, 5, [92 * k, 690, 337], PRETO, undefined, {}, 20)),
  casca('corpoTraseiro', 'Corpo traseiro', 'sCorpo', COR),
  casca('banco', 'Banco', 'sBanco', PLASTICO),
  casca('lanterna', 'Lanterna traseira', 'sLanterna', LANTERNA),
  casca('rabicho', 'Para-lama traseiro com o suporte da placa', 'sRabicho', PLASTICO, [0, 'P - 1806', 0]),
  caixa('placa', 'Placa (sem texto)', 200, 170, 2, [0, 'P - 49', 566], 'comp_pintura_branca', [-62, 0, 0], {}, 12),
  caixa('faixaPlaca', 'Faixa da placa', 196, 26, 1, [0, 'P - 49 - 31.4', 629.6], 'comp_pintura_azul', [-62, 0, 0], {}, 4),
  tubo('alca', 'Alça do garupa', 22, [[116, 1440, 800], [136, 1500, 838], [128, 1620, 876], [92, 1732, 898], [0, 1772, 904], [-92, 1732, 898], [-128, 1620, 876], [-136, 1500, 838], [-116, 1440, 800]], PRETO, {}, 10),
  ...[1, -1].map((k) => tubo(`hastePisca${k}`, 'Haste do pisca traseiro', 13, [[50 * k, 1716, 606], [108 * k, 1716, 606]], PLASTICO, {}, 8, [])),
  casca('piscaTraseiro', 'Pisca traseiro', 'pisca', PISCA, [98, 1716, 606], PAR),
];

const frente: Corpo[] = [
  casca('moldura', 'Moldura do farol', 'sMoldura', PLASTICO),
  casca('refletor', 'Refletor do farol', 'sFarol', ACO),
  // Dois blocos ópticos no refletor, virados para a frente.
  ...[-1, 1].map((k) => peca(`parabola${k}`, 'Bloco óptico do farol', 'visor', { tipo: 'revolucao', angulo: '360', segmentos: '24', perfil: { tipo: 'poligono', pontos: [['0', '-14'], ['27', '-14'], ['27', '5'], ['24', '5'], ['18', '0'], ['9', '-1'], ['9', '7'], ['0', '8']] } }, [40 * k, 229, 682], CROMADO, [112, 0, 9 * k])),
  casca('farol', 'Lente do farol', 'sFarol', LENTE, [0, -9, 2]),
  casca('seta', 'Pisca dianteiro', 'sSeta', PISCA, undefined, PAR),
  casca('pescoco', 'Capa da coluna', 'sPescoco', COR),
  casca('carenagemGuidao', 'Carenagem do guidão', 'sGuidao', COR),
  caixa('tela', 'Painel de instrumentos', 128, 46, 3, [0, 622, 1092], 'comp_vidro_automotivo', [-42, 0, 0], {}, 20),
];

const X_PUNHO = 'L / 2 - 122';
const guidao: Corpo[] = [
  tubo('guidao', 'Guidão', 22, [[60, 590, 1000], [130, 596, 1006], ['L / 2 - 130', 642, 1004], ['L / 2 - 8', 678, 994]], PRETO, PAR, 10),
  tubo('manopla', 'Manopla', 33, [[X_PUNHO, 644.5, 1003.4], ['L / 2 - 7', 678.3, 994]], PLASTICO, PAR, 14, []),
  tubo('flangeManopla', 'Flange da manopla', 45, [[`${X_PUNHO} - 1`, 644.2, 1003.5], [`${X_PUNHO} + 6`, 646.2, 1002.9]], PLASTICO, PAR, 16, []),
  tubo('pesoManopla', 'Peso da ponta do guidão', 27, [['L / 2 - 8', 678, 994], ['L / 2 - 3.5', 679.3, 993.6]], ALUMINIO, PAR, 12, []),
  tubo('punhoComandos', 'Punho de comandos', 48, [[`${X_PUNHO} - 60`, 628, 1006], [`${X_PUNHO} - 4`, 643.5, 1003.6]], PLASTICO, PAR, 12, []),
  tubo('manete', 'Manete de freio', 11, [[`${X_PUNHO} - 52`, 606, 1002], [`${X_PUNHO} - 20`, 594, 998], [`${X_PUNHO} + 50`, 606, 992], ['L / 2 - 14', 628, 988]], ALUMINIO, PAR, 8),
  tubo('hasteEspelho', 'Haste do espelho', 10, [[`${X_PUNHO} - 52`, 622, 1016], [`${X_PUNHO} - 51`, 620, 1070], [`${X_PUNHO} - 34`, 612, 'A - 84'], ['L / 2 - 92', 604, 'A - 50']], PRETO, PAR, 8),
  casca('espelho', 'Espelho retrovisor', 'espelho', PLASTICO, ['L / 2 - 72', 616, 'A - 42'], PAR),
];

const motor: Corpo[] = [
  // Caixa da transmissão automática: une o motor à roda e faz o papel de balança.
  recorte('caixaCvt', 'Caixa da transmissão automática', [[1080, 300], [1110, 236], [1190, 206], [1330, 190], [1480, 148], [1560, 150], [1604, 196], [1600, 262], [1540, 296], [1400, 318], [1250, 372], [1150, 380], [1096, 352]], 66, 62, GRAFITE, {}, { curva: true, quina: 10 }),
  torneado('tampaVariador', 'Tampa do variador', [[0, 0], [66, 0], [66, 6], [60, 12], [42, 13], [40, 8], [22, 8], [20, 14], [0, 15]], [126, 1172, 292], PRETO, {}, 32),
  torneado('tampaEmbreagem', 'Tampa da embreagem', [[0, 0], [52, 0], [52, 5], [46, 10], [24, 11], [22, 7], [0, 7]], [126, 1530, 220], PRETO, {}, 28),
  recorte('reducao', 'Caixa de redução', [[1440, 250], [1470, 160], [1560, 130], [1610, 190], [1600, 280], [1520, 320], [1456, 300]], 40, 30, ACO, {}, { curva: true, quina: 5 }),
  recorte('bloco', 'Bloco do motor', [[1060, 300], [1080, 210], [1180, 180], [1290, 196], [1310, 280], [1270, 352], [1120, 372]], -76, 148, ACO, {}, { raio: 24, quina: 9 }),
  // Cilindro quase deitado, para a frente, com a ventoinha do lado direito.
  caixa('cilindro', 'Cilindro', 104, 92, 120, [0, 1096, 290], ACO, [84, 0, 0], {}, 20),
  caixa('aletaCilindro', 'Aleta do cilindro', 126, 112, 4, [0, 1080, 291.7], ACO, [84, 0, 0], { matriz: { tipo: 'linear', quantidade: '7', passo: ['0', '-12', '1.26'] } }, 20),
  torneado('ventoinha', 'Capa da ventoinha', [[0, -52], [30, -52], [34, -46], [78, -40], [86, -28], [88, 0], [0, 0]], [-74, 1188, 276], PLASTICO, {}, 32),
  caixa('caixaFiltro', 'Caixa do filtro de ar', 62, 220, 104, [96, 1330, 360], PLASTICO, [-8, 0, 0], {}, 26, 12),
  recorte('abaFiltro', 'Apoio da caixa do filtro', [[1240, 330], [1420, 320], [1400, 400], [1260, 400]], 72, 20, PRETO, {}, { raio: 8 }),
  ...amortecedor({ x: 112, y0: 1532, z0: 300, y1: 1462, z1: 628 }, {}),
  recorte('abaAmortecedor', 'Aba de baixo do amortecedor', [[1500, 292], [1564, 286], [1556, 326], [1530, 336], [1506, 322]], 84, 16, ACO, {}, { raio: 8 }),
  tubo('longarina', 'Longarina do quadro', 30, [[70, 560, 300], [80, 860, 300], [92, 960, 400], [92, 1200, 500], [96, 1470, 632], [60, 1640, 690]], PRETO, PAR, 10),
  eixoX('pivoMotor', 'Eixo do motor no quadro', 26, 214, [-107, 1076, 372], PRETO, {}, 14),
  recorte('chapaPivo', 'Chapa do eixo do motor', [[930, 380], [1010, 430], [1100, 440], [1106, 366], [1080, 348], [960, 300]], 88, 8, PRETO, PAR, { raio: 10 }),
  eixoX('eixoT', 'Eixo traseiro', 16, 210, [-112, YT, ZT], ACO, {}, 12),
  torneado('tambor', 'Tambor traseiro', [[9, -76], [28, -76], [34, -70], [70, -66], [74, -58], [74, -30], [9, -24]], [0, YT, ZT], ACO, {}, 32),
  // Escapamento curto do lado direito, com protetor térmico.
  tubo('coletor', 'Coletor do escapamento', 28, [[-20, 1010, 262], [-26, 1000, 214], [-50, 1020, 176], [-84, 1110, 160], [-120, 1230, 168], [-150, 1310, 190]], CROMADO, {}, 12),
  revolucao('ponteira', 'Ponteira do escapamento', [[0, 0], [16, 0], [22, 26], [50, 78], [58, 112], [58, 340], [61, 342], [61, 356], [54, 368], [20, 374], [20, 392], [15, 392], [15, 374], [0, 374]], [-170, 1290, 186], GRAFITE, [-76, 0, 0], 32),
  cascaGirada('protetorPonteira', 'Protetor térmico da ponteira', 'protetor', ALUMINIO, [-180, 1290 + 96 * 0.97, 186 + 96 * 0.242], 14),
  recorte('suportePonteira', 'Suporte da ponteira', [[1290, 262], [1480, 176], [1560, 190], [1560, 236], [1480, 246], [1310, 330]], -106, 8, PRETO, {}, { raio: 10 }),
  // Cavalete lateral aberto e cavalete central recolhido.
  recorte('suporteCavalete', 'Suporte do cavalete', [[1000, 196], [1080, 196], [1090, 260], [1000, 290]], 86, 9, PRETO, {}, { raio: 8 }),
  tubo('cavalete', 'Cavalete lateral', 17, [[92, 1040, 224], [120, 1030, 186], [180, 1000, 76], [206, 986, 10]], PRETO, {}, 9),
  caixa('sapataCavalete', 'Sapata do cavalete', 50, 42, 7, [212, 984, 0], PRETO, [0, 0, 20], {}, 13),
  tubo('cavaleteCentral', 'Cavalete central recolhido', 20, [[60, 1060, 170], [84, 1150, 146], [104, 1300, 132], [126, 1350, 128]], PRETO, PAR, 9),
  tubo('travessaCavalete', 'Travessa do cavalete central', 16, [[-84, 1150, 146], [84, 1150, 146]], PRETO, {}, 9, []),
  recorte('suporteCentral', 'Orelha do cavalete central', [[1040, 160], [1080, 156], [1096, 240], [1040, 240]], 50, 10, PRETO, PAR, { raio: 8 }),
  // Paralama interno colado à roda.
  tubo('pedaleiraGarupa', 'Pedaleira do garupa', 24, [[150, 1096, 386], [206, 1104, 384]], PLASTICO, PAR, 10, []),
  peca('suportePedaleira', 'Suporte da pedaleira', 'corpo', { tipo: 'extrusao', perfil: circulo(16, 8), comprimento: '70' }, [90, 1094, 386], PRETO, [90, 0, 90], PAR),
];

export const CORPOS_SCOOTER: Corpo[] = [...rodas, ...carroceria, ...frente, ...guidao, ...motor];
