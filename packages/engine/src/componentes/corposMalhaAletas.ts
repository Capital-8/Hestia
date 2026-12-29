import type { Malha } from './malha.ts';
import type { FormaCorpoResolvida } from './corposTipos.ts';
import { adicionarTriangulo, malhaVazia, type Ponto3, type Pt2 } from './corposMalhaApoio.ts';
import { malhaExtrusao } from './corposMalhaExtrusao.ts';
import { tampaFechada } from './corposTampa.ts';
import { subtrairMalha } from './corposCsg.ts';

/*
 * Grelha de aletas: moldura extrudada, lâminas contínuas recortadas pela área útil e montantes. A lâmina é um prisma inclinado
 * (a face de cima deslocada), levemente rebaixado em relação à moldura para não haver faces coplanares. Cada peça é fechada.
 */

const REBAIXO = 0.06;

function acrescentar(destino: Malha, m: Malha): void {
  const base = destino.positions.length / 3;
  for (const v of m.positions) destino.positions.push(v);
  for (const v of m.normals) destino.normals.push(v);
  for (const i of m.indices) destino.indices.push(base + i);
  for (let t = 0; t < m.indices.length / 3; t++) destino.pecaDoTriangulo.push(0);
}

function prisma(anel: Pt2[], z0: number, z1: number, du: number, dv: number): Malha {
  const m = malhaVazia();
  const n = anel.length;
  const em = (i: number, topo: boolean): Ponto3 => [anel[i]![0] + (topo ? du : 0), anel[i]![1] + (topo ? dv : 0), topo ? z1 : z0];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [a, b, c, d] = [em(i, false), em(j, false), em(j, true), em(i, true)];
    const u = [b[0] - a[0], b[1] - a[1], 0];
    const v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const x = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const t = Math.hypot(x[0]!, x[1]!, x[2]!) || 1;
    const base = m.positions.length / 3;
    for (const p of [a, b, c, d]) {
      m.positions.push(p[0], p[1], p[2]);
      m.normals.push(x[0]! / t, x[1]! / t, x[2]! / t);
    }
    adicionarTriangulo(m, base, base + 1, base + 2);
    adicionarTriangulo(m, base, base + 2, base + 3);
  }
  tampaFechada(m, [anel], (u, v) => [u, v, z0], [0, 0, -1]);
  tampaFechada(m, [anel], (u, v) => [u + du, v + dv, z1], [0, 0, 1]);
  return m;
}

const aneis = (planos: number[][]): Pt2[][] =>
  planos.map((l) => Array.from({ length: l.length / 2 }, (_, i): Pt2 => [l[i * 2]!, l[i * 2 + 1]!]));

export function malhaAletas(f: Extract<FormaCorpoResolvida, { tipo: 'aletas' }>): Malha {
  const e = f.espessura;
  const m = malhaExtrusao(f.moldura, e);
  const [du, dv] = f.deslocamento;
  const z0 = e * REBAIXO;
  const z1 = e * (1 - REBAIXO);
  // Cortador: tudo o que fica fora da área útil. As pontas de cada lâmina seguem o contorno, inclusive nos cantos.
  const fora = malhaExtrusao({ externo: [-50, -50, 50, -50, 50, 50, -50, 50], furos: f.limite.map((l) => inverter(l)) }, e * 3);
  for (let i = 2; i < fora.positions.length; i += 3) fora.positions[i] = fora.positions[i]! - e;
  for (const lamina of aneis(f.laminas)) acrescentar(m, subtrairMalha(prisma(lamina, z0, z1, du, dv), fora));
  // O montante passa à frente das lâminas e fica abaixo da moldura: nenhuma face coplanar com elas.
  for (const montante of aneis(f.montantes)) acrescentar(m, prisma(montante, e * 0.01, e * 0.975, 0, 0));
  return m;
}

function inverter(plano: number[]): number[] {
  const saida: number[] = [];
  for (let i = plano.length - 2; i >= 0; i -= 2) saida.push(plano[i]!, plano[i + 1]!);
  return saida;
}
