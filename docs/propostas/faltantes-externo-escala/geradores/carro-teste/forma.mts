// Carro generico: linhas-guia -> secoes -> criador.contornos. mm. y=0 frente.
import { bancada, EXTRA } from './story.mts';
import { monotona } from '/home/claude/engdennylsonsantos-cloud/hestia/apps/web/src/actions/criador/forma/interpolar.ts';
EXTRA.pintura_carro = { color: '#9a1c15', gloss: 0.8, aparencia: { rugosidade: 0.2, metal: 0.12 } };
EXTRA.borracha = { color: '#1d1e20', gloss: 0.1, aparencia: { rugosidade: 0.85 } };
type Q = number[][];
const f = (l: Q) => monotona(l.map((p) => ({ y: p[0]!, v: p[1]!, ...(p[2] === 1 ? { quina: true } : {}) })));
export const CX = 870, L = 1740, P = 4000, A = 1480, EIXO_F = 790, EIXO_T = 3340, R_RODA = 302, R_ARCO = 348;
// --- as linhas que a pessoa desenha ---
export const TOPO: Q = [[0, 560], [10, 650], [38, 735], [95, 797], [240, 858], [520, 922], [820, 966], [985, 985, 1], [1250, 1150], [1500, 1298], [1720, 1404], [1950, 1459], [2230, 1480], [2550, 1476], [2900, 1454], [3250, 1414], [3530, 1368, 1], [3680, 1215], [3830, 1040], [3900, 950, 1], [3940, 880], [3972, 790], [3990, 660], [4000, 580]];
export const BASE: Q = [[0, 330], [25, 255], [80, 215], [250, 190], [600, 180], [1300, 178], [2800, 178], [3400, 195], [3800, 235], [3930, 270], [3985, 330], [4000, 400]];
export const LARG: Q = [[0, 470], [20, 590], [60, 690], [130, 765], [260, 815], [480, 846], [790, 862], [1200, 866], [2200, 868], [3000, 866], [3340, 862], [3600, 842], [3800, 800], [3900, 752], [3960, 690], [3990, 600], [4000, 540]];
export const CINT: Q = [[0, 540], [60, 660], [200, 755], [500, 828], [900, 885], [1400, 922], [2200, 956], [2800, 984], [3300, 1012], [3650, 1018], [3850, 960], [3980, 700], [4000, 560]]; // linha de cintura (ombro)
export const topo = f(TOPO), base = f(BASE), larg = f(LARG), cint = f(CINT);
const s01 = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const inclin = 0.33; // lado da cabine fecha para dentro
function bez(a: number[], c: number[], b: number[], n: number): Q { return Array.from({ length: n }, (_, i) => { const t = (i + 1) / n; const u = 1 - t; return [u * u * a[0]! + 2 * u * t * c[0]! + t * t * b[0]!, u * u * a[1]! + 2 * u * t * c[1]! + t * t * b[1]!]; }); }
/** meia secao em y: assoalho, lado, ombro (quina-guia), lado da cabine, beira do teto (quina-guia), teto. */
export function secao(y: number): Q {
  const zt = topo(y), zb = base(y), W = larg(y), h = zt - zb; const zc = Math.min(cint(y), zt - 0.10 * h);
  const hc = zc - zb; const r: Q = [[0, zb]];
  const fx = W * 0.80; r.push([fx, zb]);
  r.push(...bez([fx, zb], [W * 0.955, zb], [W * 0.972, zb + 0.20 * hc], 6));
  r.push(...bez([W * 0.972, zb + 0.20 * hc], [W * 0.962, zb + 0.50 * hc], [W * 0.997, zb + 0.70 * hc], 6));
  const xo = W * 0.955; r.push(...bez([W * 0.997, zb + 0.70 * hc], [W * 1.004, zc - 0.10 * hc], [xo, zc], 6));
  r[r.length - 1]!.push(1);
  // cabine: entra um degrau e sobe inclinada; no capo vira o para-lama
  const cab = s01((y - 930) / 250) * (1 - s01((y - 3860) / 60)); const coroa = 14 + 50 * s01((y - 900) / 120) * (1 - s01((y - 1500) / 500)) + 22 * s01((y - 200) / 300);
  const zBeira = zt - Math.min(coroa, 0.35 * (zt - zc)) ; const hb = zBeira - zc;
  const xCab = xo - 30 - hb * inclin; const xCapo = xo - Math.max(60, 0.24 * W); const xb = Math.max(W * 0.3, cab * xCab + (1 - cab) * xCapo);
  const rb = Math.min(75, hb * 0.45) * cab; // raio da beira do teto
  const dx = xo - xb, n = Math.hypot(dx, hb) || 1; const p1 = [xo - 26 * cab, zc + 6 * cab];
  if (cab > 0.02) r.push(...bez([xo, zc], [xo - 14 * cab, zc + 3], p1, 2));
  const a = [xb + (p1[0]! - xb) * (rb / n), zBeira - (zBeira - p1[1]!) * (rb / n)];
  const meio = [(p1[0]! + a[0]!) / 2 + (cab * 12 + (1 - cab) * 0.10 * n), (p1[1]! + a[1]!) / 2 + (1 - cab) * 0.20 * n];
  r.push(...bez(cab > 0.02 ? p1 : [xo, zc], meio, a, 10));
  const d = [xb - (40 + rb), zBeira + 0.3 * (zt - zBeira)];
  const m = bez(a, [xb, zBeira], d, 8); m[3]!.push(1); r.push(...m);
  r.push(...bez(d, [d[0]! * 0.55, zt], [0, zt], 14)); r[r.length - 1] = [0, zt];
  return r;
}
export const CORTES = [0, 60, 260, 790, 940, 1080, 1250, 1500, 1950, 3300, 3530, 3680, 3900, 4000];
export function spec(extra: any = {}) { return { id: 'carro', material: 'pintura_carro', topo: TOPO, base: BASE, meiaLargura: LARG, centroX: CX, secoes: CORTES.map((y) => ({ y, pontos: secao(y) })), passo: 32, pontosSecao: 38, espessura: 14, ...extra }; }
export const ARCOS = [{ y: EIXO_F, z: R_RODA, raio: R_ARCO, desde: 560 }, { y: EIXO_T, z: R_RODA, raio: R_ARCO, desde: 560 }];
export async function novo() { const b = bancada(); (b.projeto as any).materials.pintura_carro = { ...(Object.values(b.projeto.materials ?? {})[0] as any), id: 'pintura_carro', name: 'Pintura' }; (b.projeto as any).materials.borracha = { ...(Object.values(b.projeto.materials ?? {})[0] as any), id: 'borracha', name: 'Borracha' }; await b.chamar('criador.criar', { nome: 'Carro', tipo: 'livre', largura: L, profundidade: P, altura: A }); return b; }
