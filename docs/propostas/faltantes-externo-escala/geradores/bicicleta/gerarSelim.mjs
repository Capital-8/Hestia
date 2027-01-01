// Gera a gaiola do selim (desenho próprio): 9 seções da ponta (v = 0) à traseira (v = 1), 12 pontos por seção, mais as tampas.
import { writeFileSync } from 'node:fs';
// v, meia largura, topo no centro, topo no ombro, borda (z da aba), fundo
const S = [
  [0.000, 0.060, 0.700, 0.680, 0.560, 0.540],
  [0.035, 0.115, 0.800, 0.770, 0.470, 0.500],
  [0.160, 0.130, 0.840, 0.800, 0.330, 0.470],
  [0.330, 0.145, 0.820, 0.780, 0.230, 0.450],
  [0.490, 0.185, 0.790, 0.760, 0.160, 0.420],
  [0.630, 0.290, 0.810, 0.800, 0.160, 0.420],
  [0.770, 0.430, 0.880, 0.890, 0.290, 0.460],
  [0.900, 0.490, 0.950, 0.960, 0.430, 0.540],
  [0.975, 0.430, 0.950, 0.940, 0.530, 0.600],
  [1.000, 0.300, 0.880, 0.860, 0.640, 0.660],
];
const V = [], F = []; const N = 10;
for (const [v, h, tc, to, b, f] of S) {
  const a = [[0, tc - 0.035], [0.6, (tc + to) / 2 + 0.01], [0.97, to - 0.16], [1.0, (to + b) / 2 - 0.06], [0.93, b], [0.72, b + 0.06]];
  const met = a.map(([u, z]) => [u, z]);
  // anel: centro em cima, lado +x até embaixo, centro embaixo, volta pelo lado -x
  const anel = [[0, met[0][1]], ...met.slice(1, 5), [0, f], ...met.slice(1, 5).reverse().map(([u, z]) => [-u, z])];
  for (const [u, z] of anel) V.push(0.5 + u * h, v, z);
}
const n = S.length;
for (let k = 0; k < n - 1; k++) for (let i = 0; i < N; i++) { const j = (i + 1) % N; F.push([k * N + i, (k + 1) * N + i, (k + 1) * N + j, k * N + j]); }
const tampa = (k, inv) => { const q = []; for (let i = 0; i < N / 2 - 1; i++) q.push([0, 0, 0, 0]); const r = (i) => k * N + ((i + N) % N);
  // tampa em faixas: (0),(1,11),(2,10)...(6)
  const out = [[r(0), r(1), r(9)]]; for (let i = 1; i < 4; i++) out.push([r(i), r(i + 1), r(N - i - 1), r(N - i)]); out.push([r(4), r(5), r(6)]);
  return inv ? out.map((f) => f.slice().reverse()) : out; };
F.push(...tampa(0, false), ...tampa(n - 1, true));
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const zs = V.filter((_, i) => i % 3 === 2); console.log('z', Math.min(...zs), Math.max(...zs), V.length / 3, F.length);
let s = `/*\n * Gaiola de controle do selim (dado fixo, em frações da largura, do comprimento e da altura): dez seções da ponta à traseira, dez\n * pontos cada. Desenho próprio; abre e edita no criador como malha editável. Frente (ponta) em y = 0.\n */\n\nexport const SELIM_VERTICES: number[] = [\n`;
for (let i = 0; i < V.length; i += 30) s += '  ' + V.slice(i, i + 30).map(r4).join(', ') + ',\n';
s += '];\n\nexport const SELIM_FACES: number[][] = [\n'; for (let i = 0; i < F.length; i += 12) s += '  ' + F.slice(i, i + 12).map((f) => `[${f.join(', ')}]`).join(', ') + ',\n'; s += '];\n';
writeFileSync('/home/user/s_bici/obra/packages/model/src/familia/biblioteca/bicicletaSelim.gerado.ts', s);
