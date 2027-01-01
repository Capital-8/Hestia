// gera os vértices (dado fixo) da louça do mictório; uso: npx vite-node k2_mict.mts
import { writeFileSync } from 'node:fs';
import { subdividir, problemaDaMalha, type MalhaControle } from '../k2/packages/model/src/familia/malhaEditavel.ts';
const N = 20;
type R = { b: [number, number]; l: [number, number, number]; t: [number, number]; pc?: number; ps?: number; tp?: number };
// b/t: [y,z] embaixo/em cima; l: [meia largura, y, z] do lado. pc/ps: expoentes da superelipse.
const aneis: R[] = [
  { b: [1, 0.32], l: [0.22, 1, 0.52], t: [1, 0.74] },
  { b: [1, 0.10], l: [0.455, 1, 0.50], t: [1, 0.945], pc: 0.5, ps: 0.46, tp: 0.13 },
  { b: [0.80, 0.085], l: [0.478, 0.88, 0.50], t: [0.93, 0.955], pc: 0.5, ps: 0.46, tp: 0.13 },
  { b: [0.45, 0.105], l: [0.494, 0.76, 0.49], t: [0.86, 0.985], pc: 0.5, ps: 0.46, tp: 0.13 },
  { b: [0.16, 0.17], l: [0.50, 0.67, 0.48], t: [0.82, 1.0], pc: 0.5, ps: 0.46, tp: 0.13 },
  { b: [0.02, 0.245], l: [0.497, 0.615, 0.475], t: [0.795, 0.995], pc: 0.5, ps: 0.46, tp: 0.13 },
  { b: [0.0, 0.30], l: [0.477, 0.60, 0.47], t: [0.785, 0.978], pc: 0.5, ps: 0.46, tp: 0.13 },
  { b: [0.03, 0.327], l: [0.425, 0.615, 0.47], t: [0.79, 0.925], pc: 0.5, ps: 0.46, tp: 0.11 },
  { b: [0.075, 0.312], l: [0.398, 0.645, 0.47], t: [0.805, 0.898], pc: 0.5, ps: 0.48, tp: 0.09 },
  { b: [0.13, 0.25], l: [0.385, 0.71, 0.465], t: [0.835, 0.88], pc: 0.54, ps: 0.54, tp: 0.07 },
  { b: [0.22, 0.18], l: [0.36, 0.79, 0.46], t: [0.86, 0.855], pc: 0.6, ps: 0.62 },
  { b: [0.36, 0.15], l: [0.30, 0.85, 0.46], t: [0.875, 0.80], pc: 0.76, ps: 0.78 },
  { b: [0.55, 0.165], l: [0.22, 0.88, 0.47], t: [0.885, 0.71] },
  { b: [0.72, 0.24], l: [0.12, 0.89, 0.48], t: [0.89, 0.62] },
];
const V: number[][] = [];
for (const r of aneis) for (let i = 0; i < N; i++) {
  const th = (2 * Math.PI * i) / N, c = Math.cos(th), s = Math.sin(th);
  const cc = Math.sign(c) * Math.abs(c) ** (r.pc ?? 1), ss = Math.sign(s) * Math.abs(s) ** (r.ps ?? 1);
  const alvo = s >= 0 ? r.t : r.b; const w = Math.abs(ss); const wy = Math.abs(s) ** 1.35;
  V.push([0.5 + r.l[0] * (1 - (r.tp ?? 0) * Math.max(0, ss)) * (Math.abs(c) < 1e-9 ? 0 : cc), r.l[1] + (alvo[0] - r.l[1]) * wy, r.l[2] + (alvo[1] - r.l[2]) * w]);
}
const F: number[][] = [];
const K = aneis.length;
// visto de frente (y menor vem primeiro), θ anti-horário em (x,z): o anel do fundo olha para +y
F.push(Array.from({ length: N }, (_, i) => i));
for (let k = 0; k + 1 < K; k++) for (let i = 0; i < N; i++) { const j = (i + 1) % N; F.push([k * N + i, (k + 1) * N + i, (k + 1) * N + j, k * N + j]); }
F.push(Array.from({ length: N }, (_, i) => (K - 1) * N + (N - 1 - i)));
const vincos: Record<string, number> = {};
for (let i = 0; i < N; i++) { const a = N + i, b = N + ((i + 1) % N); vincos[`${Math.min(a, b)}-${Math.max(a, b)}`] = 99; }
let m: MalhaControle = { vertices: V.flat(), faces: F, vincos };
// normal para fora? volume com sinal
const vol = (q: MalhaControle) => { let v = 0; for (const f of q.faces) for (let k = 1; k + 1 < f.length; k++) { const [a, b, c] = [f[0]!, f[k]!, f[k + 1]!].map((i) => q.vertices.slice(i * 3, i * 3 + 3)); v += (a![0]! * (b![1]! * c![2]! - b![2]! * c![1]!) - a![1]! * (b![0]! * c![2]! - b![2]! * c![0]!) + a![2]! * (b![0]! * c![1]! - b![1]! * c![0]!)) / 6; } return v; };
if (vol(m) < 0) m = { ...m, faces: m.faces.map((f) => f.slice().reverse()) };
for (let it = 0; it < 6; it++) {
  const s = subdividir(m, 2).vertices; const lo = [9, 9, 9], hi = [-9, -9, -9];
  s.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3]!, v); hi[i % 3] = Math.max(hi[i % 3]!, v); });
  m = { ...m, vertices: m.vertices.map((v, i) => { const b = i % 3 === 2 ? 0.085 : 0; return b + (1 - b) * (v - lo[i % 3]!) / (hi[i % 3]! - lo[i % 3]!); }) };
}
m.vertices = m.vertices.map((v) => Math.round(v * 1e4) / 1e4);
console.log('problema', problemaDaMalha(m, 2), 'vol', vol(m), 'faces', m.faces.length);
const s = subdividir(m, 2);
const perto = (x: number, y: number) => { let best = 9, r = 0; for (let i = 0; i < s.vertices.length; i += 3) { const z = s.vertices[i + 2]!; if (z > 0.3) continue; const d = Math.hypot(s.vertices[i]! - x, s.vertices[i + 1]! - y); const ehDentro = z > 0.1; if (ehDentro && d < best) { best = d; r = z; } } return [r, best]; };
for (const y of [0.25, 0.3, 0.35, 0.4, 0.45, 0.5]) console.log('chão y', y, perto(0.5, y), perto(0.58, y));
const topo = s.vertices.filter((_, i) => i % 3 === 2).map((z, i) => [z, s.vertices[i * 3]!, s.vertices[i * 3 + 1]!]).filter((p) => Math.abs(p[1]! - 0.5) < 0.02 && p[0]! > 0.9).map((p) => p.map((x) => x!.toFixed(3)).join(' '));
console.log('meio do topo', topo.join(' | '));
const f4 = (a: number[], n: number, sep = ', ') => { const l: string[] = []; for (let i = 0; i < a.length; i += n) l.push('  ' + a.slice(i, i + n).join(sep) + ','); return l.join('\n'); };
writeFileSync('/tmp/oficina/obra/packages/model/src/familia/biblioteca/mictorioMalha.ts', `/*
 * Malha de controle da louça do mictório (dado fixo, em frações de L, P e A): anéis de ${N} vértices, do encosto na parede,
 * passando pela borda, até o fundo da concha. Abre e edita no criador como malha editável; o encosto tem vinco vivo.
 */
export const MICTORIO_VERTICES: number[] = [
${f4(m.vertices, 15)}
];

export const MICTORIO_FACES: number[][] = [
${(() => { const l: string[] = []; const fs = m.faces.map((f) => '[' + f.join(', ') + ']'); for (let i = 0; i < fs.length; i += 8) l.push('  ' + fs.slice(i, i + 8).join(', ') + ','); return l.join('\n'); })()}
];

export const MICTORIO_VINCOS: Record<string, number> = { ${Object.entries(m.vincos!).map(([k, v]) => `'${k}': ${v}`).join(', ')} };
`);
