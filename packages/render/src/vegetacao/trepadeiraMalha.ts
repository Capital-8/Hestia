import type { FolhaTrepadeira, RamoTrepadeira, Trepada } from '@hestia/engine';
import type { GeometriaMalhaVegetacao } from './gerador.ts';
import { CONTORNO_LAMINA, uvDaCelula, type FolhaDaEspecie } from './trepadeiraFolha.ts';

/**
 * Malha da trepadeira: ramos (tubos que afinam, com os cabinhos) e, para o render, os cartões de folhagem. UV com
 * origem no topo, como nas demais plantas. Peso de vento só nas folhas; os ramos ficam parados.
 */

type P3 = [number, number, number];

class Construtor {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  ventos: number[] = [];
  indices: number[] = [];

  v(p: P3, n: P3, u: number, v: number, folha: number, altura: number): number {
    this.positions.push(p[0], p[1], p[2]);
    this.normals.push(n[0], n[1], n[2]);
    this.uvs.push(u, v);
    this.ventos.push(0, 0, folha, altura);
    return this.positions.length / 3 - 1;
  }

  geometria(grupos: GeometriaMalhaVegetacao['groups']): GeometriaMalhaVegetacao {
    const min: P3 = [Infinity, Infinity, Infinity];
    const max: P3 = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.positions.length; i++) {
      const e = i % 3;
      min[e] = Math.min(min[e]!, this.positions[i]!);
      max[e] = Math.max(max[e]!, this.positions[i]!);
    }
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      windWeights: new Float32Array(this.ventos),
      indices: new Uint32Array(this.indices),
      groups: grupos,
      vertexCount: this.positions.length / 3,
      indexCount: this.indices.length,
      boundsMin: min,
      boundsMax: max,
    };
  }
}

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cruz = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/** Tubo afinado de `a` a `b`, com 4 lados no caule e 3 nas pontas. */
function tubo(c: Construtor, r: RamoTrepadeira, o: P3): void {
  const dir = unit(sub(r.b, r.a));
  const e1 = unit(cruz(dir, Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const e2 = cruz(dir, e1);
  const lados = r.ra > 0.006 ? 4 : 3;
  const comp = Math.hypot(...sub(r.b, r.a));
  const base = c.positions.length / 3;
  for (let s = 0; s <= lados; s++) {
    const ang = (s / lados) * Math.PI * 2;
    const n: P3 = [e1[0] * Math.cos(ang) + e2[0] * Math.sin(ang), e1[1] * Math.cos(ang) + e2[1] * Math.sin(ang), e1[2] * Math.cos(ang) + e2[2] * Math.sin(ang)];
    for (const [p, raio, v] of [[r.a, r.ra, 0], [r.b, r.rb, comp * 2.5]] as const) {
      // Ponta um pouco além da junta: os trechos emendam sem fresta nas curvas.
      const q = sub(p, o);
      const alem = v === 0 ? -raio * 0.4 : raio * 0.4;
      c.v([q[0] + n[0] * raio + dir[0] * alem, q[1] + n[1] * raio + dir[1] * alem, q[2] + n[2] * raio + dir[2] * alem], n, s / lados, v, 0, 0);
    }
  }
  for (let s = 0; s < lados; s++) {
    const a = base + s * 2;
    c.indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
  }
}

/** Cabinho: uma lâmina fina do ramo até o cartão, virada para fora da parede. */
function cabinho(c: Construtor, f: FolhaTrepadeira, o: P3): void {
  const d = sub(f.pos, f.ancora);
  if (Math.hypot(...d) < 0.04) return;
  const n: P3 = [f.normal.x, f.normal.y, 0];
  const l = unit(cruz(d, n));
  const a = sub(f.ancora, o);
  const b = sub(f.pos, o);
  const i0 = c.v([a[0] - l[0] * 0.0022, a[1] - l[1] * 0.0022, a[2] - l[2] * 0.0022], n, 0, 0, 0, 0);
  const i1 = c.v([a[0] + l[0] * 0.0022, a[1] + l[1] * 0.0022, a[2] + l[2] * 0.0022], n, 1, 0, 0, 0);
  const i2 = c.v(b, n, 0.5, 0.3, 0, 0);
  // Anti-horário visto de fora.
  const g = cruz(sub([c.positions[i1 * 3]!, c.positions[i1 * 3 + 1]!, c.positions[i1 * 3 + 2]!], [c.positions[i0 * 3]!, c.positions[i0 * 3 + 1]!, c.positions[i0 * 3 + 2]!]), sub(b, a));
  if (g[0] * n[0] + g[1] * n[1] >= 0) c.indices.push(i0, i1, i2);
  else c.indices.push(i1, i0, i2);
}

function construirRamos(c: Construtor, ramos: readonly RamoTrepadeira[], folhas: readonly FolhaTrepadeira[], o: P3): void {
  for (const r of ramos) tubo(c, r, o);
  for (const f of folhas) cabinho(c, f, o);
}

/** Ramos e cabinhos (slot `casca`), relativos a `origem`. */
export function malhaDosRamos(ramos: readonly RamoTrepadeira[], folhas: readonly FolhaTrepadeira[], origem: P3): GeometriaMalhaVegetacao {
  const c = new Construtor();
  construirRamos(c, ramos, folhas, origem);
  return c.geometria([{ start: 0, count: c.indices.length, slot: 'casca' }]);
}

/** Vértices (x, y no cartão, de -0,5 a 0,5) e triângulos de um cartão da espécie. */
export function contornoDoCartao(folha: FolhaDaEspecie): { pontos: ReadonlyArray<readonly [number, number]>; tris: number[] } {
  if (!folha.lamina) return { pontos: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], tris: [0, 1, 2, 0, 2, 3] };
  return { pontos: CONTORNO_LAMINA, tris: CONTORNO_LAMINA.slice(2).flatMap((_, i) => [0, i + 1, i + 2]) };
}

/**
 * Cartões de folhagem. `passo` > 1 é o nível distante: fica um cartão a cada `passo`, maior na raiz de `passo`, para a
 * área coberta não mudar.
 */
function cartoes(c: Construtor, t: Trepada, folha: FolhaDaEspecie, o: P3, passo: number): void {
  const forma = contornoDoCartao(folha);
  const k = Math.sqrt(passo);
  for (let i = 0; i < t.folhas.length; i += passo) {
    const f = t.folhas[i]!;
    const n = unit(cruz(f.eixoX, f.eixoY));
    const centro = sub(f.pos, o);
    const uv = uvDaCelula(folha, f.celula);
    const altura = Math.max(0, Math.min(1, (f.pos[2] - t.base) / (t.altura || 1)));
    const base = c.positions.length / 3;
    for (const [x, y] of forma.pontos) {
      const p: P3 = [
        centro[0] + (f.eixoX[0] * x + f.eixoY[0] * y) * k,
        centro[1] + (f.eixoX[1] * x + f.eixoY[1] * y) * k,
        centro[2] + (f.eixoX[2] * x + f.eixoY[2] * y) * k,
      ];
      // O topo do cartão é o lado do cabinho (parado); a ponta de baixo é a que mais balança.
      c.v(p, n, uv.u0 + (x + 0.5) * uv.lado, uv.v0 + (0.5 - y) * uv.lado, 0.25 + 0.55 * (0.5 - y), altura);
    }
    for (const j of forma.tris) c.indices.push(base + j);
  }
}

/** Trecho inteiro para o render: ramos (casca) e folhas, relativos a `origem`. */
export function malhaDoTrecho(t: Trepada, folha: FolhaDaEspecie, origem: P3, lod: 0 | 1 | 2): GeometriaMalhaVegetacao {
  const c = new Construtor();
  // Longe, os raminhos finos e os cabinhos somem.
  const ramos = lod === 0 ? t.ramos : t.ramos.filter((r) => r.ra > (lod === 1 ? 0.0032 : 0.006));
  construirRamos(c, ramos, lod === 0 ? t.folhas : [], origem);
  const corte = c.indices.length;
  cartoes(c, t, folha, origem, lod === 0 ? 1 : lod === 1 ? 2 : 4);
  const grupos: GeometriaMalhaVegetacao['groups'] = [];
  if (corte > 0) grupos.push({ start: 0, count: corte, slot: 'casca' });
  if (c.indices.length > corte) grupos.push({ start: corte, count: c.indices.length - corte, slot: 'folha' });
  return c.geometria(grupos);
}

/** Divide a trepadeira em trechos de ~`lado` metros no chão (recorte por visibilidade e limite de malha). */
export function trechosDaTrepada(t: Trepada, lado = 4): Array<{ parte: Trepada; origem: P3 }> {
  const partes = new Map<string, { parte: Trepada; origem: P3 }>();
  const de = (p: P3): Trepada => {
    const i = Math.floor(p[0] / lado);
    const j = Math.floor(p[1] / lado);
    let r = partes.get(`${i}|${j}`);
    if (!r) {
      r = { parte: { ...t, folhas: [], ramos: [] }, origem: [(i + 0.5) * lado, (j + 0.5) * lado, t.base] };
      partes.set(`${i}|${j}`, r);
    }
    return r.parte;
  };
  for (const r of t.ramos) de(r.a).ramos.push(r);
  for (const f of t.folhas) de(f.pos).folhas.push(f);
  return [...partes.values()];
}
