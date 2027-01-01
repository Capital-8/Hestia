import { topo, base, larg, cint, CX, EIXO_F, EIXO_T, R_RODA, R_ARCO, secao, TOPO, BASE, LARG } from './forma.mts';
type Q = number[][];
/** altura da beira do teto em y (segunda quina-guia da secao) */
export const beira = (y: number) => { const q = secao(y).filter((p) => p[2] === 1); return q[1]!; };
const lin = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
/** arredonda os cantos de um poligono */
export function cantos(p: Q, r: number | number[], n = 6): Q { return p.flatMap((c, i) => { const a = p[(i + p.length - 1) % p.length]!, b = p[(i + 1) % p.length]!; const rr = Array.isArray(r) ? r[i]! : r; if (!rr) return [c]; const da = Math.hypot(a[0]! - c[0]!, a[1]! - c[1]!), db = Math.hypot(b[0]! - c[0]!, b[1]! - c[1]!); const ra = Math.min(rr, da * 0.45), rb = Math.min(rr, db * 0.45); const A = [c[0]! + ((a[0]! - c[0]!) * ra) / da, c[1]! + ((a[1]! - c[1]!) * ra) / da], B = [c[0]! + ((b[0]! - c[0]!) * rb) / db, c[1]! + ((b[1]! - c[1]!) * rb) / db]; return Array.from({ length: n + 1 }, (_, k) => { const t = k / n, u = 1 - t; return [u * u * A[0]! + 2 * u * t * c[0]! + t * t * B[0]!, u * u * A[1]! + 2 * u * t * c[1]! + t * t * B[1]!]; }); }); }
const peit = (y: number) => cint(y) + 30; const alto = (y: number) => beira(y)[1]! - 52;
export const YB = [2215, 2300]; // coluna do meio
export const JAN_F: Q = cantos([[1330, peit(1330)], [YB[0]!, peit(YB[0]!)], [YB[0]!, alto(YB[0]!)], [2000, alto(2000)], [1840, alto(1840)], [1680, alto(1680)], [1520, alto(1520)], [1420, alto(1420)]], [30, 22, 22, 0, 60, 60, 60, 40]);
export const JAN_T: Q = cantos([[YB[1]!, peit(YB[1]!)], [3060, peit(3060) + 4], [3230, 1190], [3215, alto(3215)], [2900, alto(2900)], [2600, alto(2600)], [YB[1]!, alto(YB[1]!)]], [22, 90, 70, 60, 0, 0, 22]);
export const COLUNA: Q = [[YB[0]! - 6, peit(YB[0]!) - 2], [YB[1]! + 6, peit(YB[1]!) - 2], [YB[1]! + 6, alto(YB[1]!) + 4], [YB[0]! - 6, alto(YB[0]!) + 4]];
export const PARA_BRISA: Q = cantos([[CX - 700, 1010], [CX - 350, 1034], [CX, 1042], [CX + 350, 1034], [CX + 700, 1010], [CX + 590, 1356], [CX + 300, 1388], [CX, 1398], [CX - 300, 1388], [CX - 590, 1356]], [50, 0, 0, 0, 50, 60, 0, 0, 0, 60]);
export const VIGIA: Q = cantos([[CX - 590, 1045], [CX, 1030], [CX + 590, 1045], [CX + 510, 1290], [CX, 1318], [CX - 510, 1290]], [60, 0, 60, 60, 0, 60]);
/** linha das portas (lado): soleira em 250, acompanha o arco traseiro */
const soleira = 262;
const arco = (a0: number, a1: number, r: number) => lin(a0, a1, 7).map((g) => [EIXO_T + r * Math.cos((g * Math.PI) / 180), R_RODA + r * Math.sin((g * Math.PI) / 180)]);
export const PORTA_F: Q = [...cantos([[1210, soleira], [2258, soleira], [2258, 1100], [2258, alto(2258) + 26]], [70, 40, 0, 30]), [2000, alto(2000) + 26], [1840, alto(1840) + 26], [1680, alto(1680) + 25], [1520, alto(1520) + 24], [1400, alto(1400) + 22], [1262, peit(1262) + 20], [1206, 900], [1190, 700], [1190, 420]];
export const PORTA_T: Q = [...cantos([[2258, 1100], [2258, soleira], [EIXO_T - 420, soleira]], [0, 40, 60]), ...arco(168, 122, R_ARCO + 60), [3150, 800], [3225, 960], [3290, 1190], [3275, alto(3275) + 14], [3215, alto(3215) + 25], [2900, alto(2900) + 26], [2600, alto(2600) + 26], [2258, alto(2258) + 26]];
export const CAPO: Q = [[CX - 742, 940], [CX - 735, 700], [CX - 700, 400], [CX - 640, 190], [CX - 520, 130], [CX - 260, 104], [CX, 98], [CX + 260, 104], [CX + 520, 130], [CX + 640, 190], [CX + 700, 400], [CX + 735, 700], [CX + 742, 940]];
// farol: olhado de frente [x,z]
export const FAROL: Q = cantos([[CX - 800, 800], [CX - 640, 785], [CX - 400, 738], [CX - 412, 694], [CX - 600, 672], [CX - 760, 690], [CX - 800, 735]], [30, 0, 22, 26, 0, 40, 30]);
export const GRADE_BAIXA: Q = cantos([[CX - 400, 292], [CX + 400, 292], [CX + 520, 452], [CX - 520, 452]], 40);
export const GRADE_ALTA: Q = cantos([[CX - 378, 690], [CX + 378, 690], [CX + 366, 738], [CX - 366, 738]], 16);
export const LUZ_BAIXA: Q = cantos([[CX - 735, 330], [CX - 610, 318], [CX - 640, 470], [CX - 730, 520]], 28);
export const LANTERNA: Q = cantos([[CX - 800, 700], [CX - 520, 720], [CX - 540, 850], [CX - 700, 930], [CX - 800, 960]], 35);
const faixa = (a: number, b: number): Q => [...lin(a, b, 12).map((y) => [y, base(y) - 8]), ...lin(b, a, 12).map((y) => [y, base(y) + 62])];
const drl: Q = [[CX - 772, 778], [CX - 640, 768], [CX - 425, 724]];
export const recortes = [
  { id: 'janela_f', tipo: 'vidro', eixo: 'x', lado: '-', pontos: JAN_F, espelhar: true, moldura: 14, material: 'comp_vidro_fume' },
  { id: 'janela_t', tipo: 'vidro', eixo: 'x', lado: '-', pontos: JAN_T, espelhar: true, moldura: 14, material: 'comp_vidro_fume' },
  { id: 'coluna', tipo: 'peca', eixo: 'x', lado: '-', pontos: COLUNA, espelhar: true, saliencia: 2, material: 'comp_alavanca_preta' },
  { id: 'parabrisa', tipo: 'vidro', eixo: 'y', lado: '-', pontos: PARA_BRISA, moldura: 16, material: 'comp_vidro_fume' },
  { id: 'vigia', tipo: 'vidro', eixo: 'y', lado: '+', pontos: VIGIA, moldura: 16, material: 'comp_vidro_fume' },
  { id: 'porta_f', tipo: 'friso', eixo: 'x', lado: '-', pontos: PORTA_F, espelhar: true, diametro: 7, saliencia: 0 },
  { id: 'porta_t', tipo: 'friso', eixo: 'x', lado: '-', pontos: PORTA_T, espelhar: true, diametro: 7, saliencia: 0 },
  { id: 'capo', tipo: 'friso', eixo: 'z', lado: '+', pontos: CAPO, fechado: false, diametro: 7, saliencia: 0 },
  { id: 'farol_i', tipo: 'peca', vazar: true, recuo: 45, eixo: 'y', lado: '-', pontos: FAROL, espelhar: true, material: 'comp_grafite' },
  { id: 'farol', tipo: 'vidro', eixo: 'y', lado: '-', pontos: FAROL, espelhar: true, moldura: 7, material: 'comp_vidro_incolor' },
  { id: 'drl', tipo: 'friso', fechado: false, eixo: 'y', lado: '-', pontos: drl, espelhar: true, diametro: 15, saliencia: -16, material: 'comp_lampada_acesa_6500' },
  { id: 'grade_b', tipo: 'peca', vazar: true, recuo: 22, eixo: 'y', lado: '-', pontos: GRADE_BAIXA, material: 'comp_alavanca_preta' },
  ...[335, 372, 409].map((z, k) => ({ id: 'lamina' + k, tipo: 'friso', fechado: false, eixo: 'y', lado: '-', pontos: [[CX - 400 - (z - 292) * 0.6, z], [CX + 400 + (z - 292) * 0.6, z]], diametro: 13, saliencia: -9, material: 'comp_alavanca_preta' })),
  { id: 'grade_a', tipo: 'peca', vazar: true, recuo: 12, eixo: 'y', lado: '-', pontos: GRADE_ALTA, material: 'mat_laca_preta' },
  { id: 'luz_b', tipo: 'peca', vazar: true, recuo: 14, eixo: 'y', lado: '-', pontos: LUZ_BAIXA, espelhar: true, material: 'comp_alavanca_preta' },
  { id: 'saia', tipo: 'peca', eixo: 'x', lado: '-', pontos: faixa(1150, 2980), espelhar: true, saliencia: 5, espessura: 9, material: 'comp_alavanca_preta' },
  { id: 'lanterna', tipo: 'peca', vazar: true, recuo: 2, eixo: 'y', lado: '+', pontos: LANTERNA, espelhar: true, moldura: 8, material: 'comp_vidro_ampola_vermelho' },
];
/** miolo escuro: assoalho, painel e bancos, para o vidro nao mostrar lata */
const menos = (l: Q, d: number) => l.map((p) => [p[0]!, p[1]! + d, ...(p[2] ? [p[2]] : [])]);
export const miolo = { id: 'miolo', material: 'mat_preto_fosco', centroX: CX, topo: [[130, 560], [300, 700], [900, 860], [1150, 920], [1400, 930], [1700, 900], [2400, 900], [3000, 925], [3500, 950], [3800, 920], [3900, 700]], base: BASE.filter((p) => p[0]! > 120 && p[0]! < 3920).map((p) => [p[0]!, p[1]! + 18]).concat([[130, 240], [3900, 290]]), meiaLargura: [[130, 640], ...LARG.filter((p) => p[0]! > 200 && p[0]! < 3850).map((p) => [p[0]!, p[1]! - 46]), [3900, 690]], arredondamento: 0.25, arcos: [{ y: EIXO_F, z: R_RODA, raio: R_ARCO + 16, desde: 540 }, { y: EIXO_T, z: R_RODA, raio: R_ARCO + 16, desde: 540 }] };
const roda2 = { matriz: { tipo: 'linear', quantidade: 2, passo: [0, EIXO_T - EIXO_F, 0] }, espelho: { eixo: 'x' } };
export const XR = 30; // face externa do pneu
export const PNEU: Q = [[206, 14], [214, 3], [245, 0], [278, 6], [296, 20], [302, 42], [302, 143], [296, 165], [278, 179], [245, 185], [214, 182], [206, 171], [206, 14]];
const R = (r: number, g: number) => [r * Math.cos((g * Math.PI) / 180), r * Math.sin((g * Math.PI) / 180)];
const jan = (g: number) => { const q = [R(82, g - 17), R(176, g - 25), R(183, g - 12), R(185, g), R(183, g + 12), R(176, g + 25), R(82, g + 17), R(74, g)]; return { tipo: 'pontos', pontos: cantos(q, [14, 20, 0, 0, 0, 20, 14, 0], 4).map((p) => p.map((v) => Math.round(v * 10) / 10)), curva: false }; };
export const rodas = [
  { id: 'pneu', material: 'borracha', forma: { tipo: 'torneado', eixo: 'x', pontos: PNEU, suave: true }, posicao: [XR, EIXO_F - 302, 0], ...roda2 },
  { id: 'aro', material: 'comp_aluminio', forma: { tipo: 'torneado', eixo: 'x', pontos: [[212, 0], [216, 8], [210, 15], [200, 28], [200, 160], [193, 160], [193, 24], [204, 3], [212, 0]] }, posicao: [XR + 9, EIXO_F - 216, R_RODA - 216], ...roda2 },
  { id: 'raios', material: 'comp_aluminio', forma: { tipo: 'contorno', eixo: 'x', pontos: lin(0, 354, 59).map((g) => R(203, g)), comprimento: 26, boleado: 5, furos: [0, 1, 2, 3, 4].map((k) => jan(90 + 36 + 72 * k)) }, posicao: [XR + 24, EIXO_F - 203, R_RODA - 203], ...roda2 },
  { id: 'cubo', material: 'comp_grafite', forma: { tipo: 'torneado', eixo: 'x', pontos: [[0, 0], [24, 1], [29, 6], [30, 20], [0, 20]] }, posicao: [XR + 17, EIXO_F - 30, R_RODA - 30], ...roda2 },
  { id: 'disco', material: 'comp_aco', forma: { tipo: 'cilindro', diametro: 270, altura: 22, eixo: 'x' }, posicao: [XR + 92, EIXO_F - 135, R_RODA - 135], ...roda2 },
  { id: 'fundo_roda', material: 'mat_preto_fosco', forma: { tipo: 'cilindro', diametro: 390, altura: 12, eixo: 'x' }, posicao: [XR + 130, EIXO_F - 195, R_RODA - 195], ...roda2 },
];
const esp = { espelho: { eixo: 'x' } };
const banco = (id: string, x: number, y: number, l: number) => [
  { id: id + '_a', material: 'comp_tecido_blackout', forma: { tipo: 'macia', tamanho: [l, 480, 150], raio: 50, abaulamento: 15 }, posicao: [x, y, 560], ...esp },
  { id: id + '_e', material: 'comp_tecido_blackout', forma: { tipo: 'macia', tamanho: [l, 130, 640], raio: 55, abaulamento: 8 }, rotacao: [-14, 0, 0], posicao: [x, y + 400, 640], ...esp },
  { id: id + '_c', material: 'comp_tecido_blackout', forma: { tipo: 'macia', tamanho: [260, 90, 170], raio: 40, abaulamento: 8 }, rotacao: [-8, 0, 0], posicao: [x + (l - 260) / 2, y + 570, 1215], ...esp },
];
export const resto = [
  ...banco('bf', CX - 620, 1750, 500), ...banco('bt', CX - 610, 2650, 590),
  { id: 'volante', material: 'mat_preto_fosco', forma: { tipo: 'torneado', eixo: 'y', pontos: [[170, 0], [180, 8], [188, 16], [180, 26], [170, 30], [162, 16], [170, 0]], suave: true }, rotacao: [22, 0, 0], posicao: [CX - 560, 1500, 850] },
  // retrovisor: braco + concha + espelho
  { id: 'retro', material: 'pintura_carro', forma: { tipo: 'macia', tamanho: [172, 84, 108], raio: 41, abaulamento: 8 }, posicao: [-116, 1368, 1000], ...esp },
  { id: 'retro_p', material: 'mat_preto_fosco', forma: { tipo: 'macia', tamanho: [130, 52, 36], raio: 17 }, posicao: [-50, 1392, 975], ...esp },
  { id: 'macan_f', material: 'pintura_carro', forma: { tipo: 'macia', tamanho: [26, 190, 30], raio: 13 }, posicao: [-4, 2030, 838], ...esp },
  { id: 'macan_t', material: 'pintura_carro', forma: { tipo: 'macia', tamanho: [26, 190, 30], raio: 13 }, posicao: [-5, 2985, 866], ...esp },
  // farol por dentro: fundo claro e projetor
  { id: 'placa', material: 'comp_placa_branco', forma: { tipo: 'caixa', tamanho: [400, 10, 130], raio: 8 }, posicao: [CX - 200, -6, 485], },
  { id: 'limp', material: 'mat_preto_fosco', forma: { tipo: 'barra', pontos: [[CX - 480, 1012, 1003], [CX - 120, 1052, 1036], [CX + 60, 1062, 1043]], diametro: 14, suave: true } },
];
