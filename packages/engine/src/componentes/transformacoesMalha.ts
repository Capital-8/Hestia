import type { EixoGeometrico } from '@hestia/model';
import type { Malha } from './malha.ts';
import type { DeformadorResolvido, TransformacaoResolvida } from './transformacoesTipos.ts';

/*
 * GEOMETRIA dos deformadores, da matriz e do espelho (0.2.9, etapa B). Pura e numérica: entra a malha já posicionada (peça em
 * mm→m, corpo no quadro da família), a faixa de vértices/triângulos do item e a pilha resolvida; saem posições e normais
 * novas. Nada aqui avalia fórmula nem conhece a família.
 *
 * A deformação não muda a topologia: os mesmos triângulos, com a normal recalculada por face depois do último passo (o
 * sombreamento do editor é chapado). A grade FFD usa a caixa do próprio item e a base trivariada de Bernstein.
 */

const INDICE_EIXO: Record<EixoGeometrico, number> = { x: 0, y: 1, z: 2 };

/** Matriz afim 3×4 identidade (ordem de linha). */
export const MATRIZ_IDENTIDADE: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

export function identidade(): number[] {
  return [...MATRIZ_IDENTIDADE];
}

/** `a · b` (aplicar `b` antes de `a`). */
export function multiplicarMatrizes(a: readonly number[], b: readonly number[]): number[] {
  const r = new Array<number>(12).fill(0);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 4; j++) {
      let soma = 0;
      for (let k = 0; k < 3; k++) soma += (a[i * 4 + k] ?? 0) * (b[k * 4 + j] ?? 0);
      if (j === 3) soma += a[i * 4 + 3] ?? 0;
      r[i * 4 + j] = soma;
    }
  }
  return r.map((v) => (Math.abs(v) < 1e-12 ? 0 : v));
}

export function translacao(x: number, y: number, z: number): number[] {
  return [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
}

/** Giro de `angulo` radianos ao redor de um eixo paralelo a X, Y ou Z, passando por `centro` (m). */
export function rotacaoEmEixo(eixo: EixoGeometrico, angulo: number, centro: readonly [number, number, number]): number[] {
  const c = Math.cos(angulo);
  const s = Math.sin(angulo);
  const f = INDICE_EIXO[eixo];
  const base = identidade();
  if (f === 0) {
    // (y, z) -> (y c − z s, y s + z c)
    base[5] = c; base[6] = -s; base[9] = s; base[10] = c;
  } else if (f === 1) {
    // (z, x) -> (z c − x s, z s + x c)
    base[0] = c; base[2] = s; base[8] = -s; base[10] = c;
  } else {
    // (x, y) -> (x c − y s, x s + y c)
    base[0] = c; base[1] = -s; base[4] = s; base[5] = c;
  }
  const t = translacao(centro[0], centro[1], centro[2]);
  const volta = translacao(-centro[0], -centro[1], -centro[2]);
  return multiplicarMatrizes(t, multiplicarMatrizes(base, volta));
}

/** Reflexão no plano perpendicular a `eixo`, na coordenada `posicao` (m). */
export function reflexao(eixo: EixoGeometrico, posicao: number): number[] {
  const f = INDICE_EIXO[eixo];
  const m = identidade();
  m[f * 4 + f] = -1;
  m[f * 4 + 3] = 2 * posicao;
  return m;
}

/** Aplica a matriz à faixa de vértices `[inicioV, fim)` e inverte a ordem dos triângulos quando o determinante é negativo. */
export function aplicarTransformacao(m: Malha, inicioV: number, inicioT: number, t: TransformacaoResolvida): void {
  const a = t.matriz;
  for (let v = inicioV; v < m.positions.length / 3; v++) {
    const x = m.positions[v * 3]!;
    const y = m.positions[v * 3 + 1]!;
    const z = m.positions[v * 3 + 2]!;
    m.positions[v * 3] = (a[0]! * x + a[1]! * y + a[2]! * z + a[3]!);
    m.positions[v * 3 + 1] = (a[4]! * x + a[5]! * y + a[6]! * z + a[7]!);
    m.positions[v * 3 + 2] = (a[8]! * x + a[9]! * y + a[10]! * z + a[11]!);
    const nx = m.normals[v * 3]!;
    const ny = m.normals[v * 3 + 1]!;
    const nz = m.normals[v * 3 + 2]!;
    m.normals[v * 3] = (a[0]! * nx + a[1]! * ny + a[2]! * nz);
    m.normals[v * 3 + 1] = (a[4]! * nx + a[5]! * ny + a[6]! * nz);
    m.normals[v * 3 + 2] = (a[8]! * nx + a[9]! * ny + a[10]! * nz);
  }
  if (!t.espelha) return;
  for (let t3 = inicioT * 3; t3 + 2 < m.indices.length; t3 += 3) {
    const b = m.indices[t3 + 1]!;
    m.indices[t3 + 1] = m.indices[t3 + 2]!;
    m.indices[t3 + 2] = b;
  }
}

interface Caixa {
  min: [number, number, number];
  max: [number, number, number];
}

function caixaDaFaixa(m: Malha, inicioV: number): Caixa | null {
  if (inicioV * 3 >= m.positions.length) return null;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let v = inicioV; v < m.positions.length / 3; v++) {
    for (let k = 0; k < 3; k++) {
      const valor = m.positions[v * 3 + k]!;
      if (valor < min[k]!) min[k] = valor;
      if (valor > max[k]!) max[k] = valor;
    }
  }
  return { min, max };
}

function fracao(valor: number, min: number, max: number): number {
  const d = max - min;
  if (Math.abs(d) < 1e-12) return 0;
  return Math.min(1, Math.max(0, (valor - min) / d));
}

/** Outros dois eixos, na ordem do triedro direito, para girar em torno de `eixo`. */
function planoDe(eixo: EixoGeometrico): [EixoGeometrico, EixoGeometrico] {
  if (eixo === 'x') return ['y', 'z'];
  if (eixo === 'y') return ['z', 'x'];
  return ['x', 'y'];
}

function aplicarCurvar(m: Malha, inicioV: number, b: Caixa, d: Extract<DeformadorResolvido, { tipo: 'curvar' }>): void {
  if (Math.abs(d.angulo) < 1e-12) return;
  const e = INDICE_EIXO[d.eixo];
  const p = INDICE_EIXO[d.para];
  const comprimento = b.max[e]! - b.min[e]!;
  if (!(comprimento > 1e-9)) return;
  const raio = comprimento / d.angulo;
  for (let v = inicioV; v < m.positions.length / 3; v++) {
    const a = m.positions[v * 3 + e]! - b.min[e]!;
    const bCoord = m.positions[v * 3 + p]! - b.min[p]!;
    const theta = (a / comprimento) * d.angulo;
    const r = raio - bCoord;
    m.positions[v * 3 + e] = b.min[e]! + r * Math.sin(theta);
    m.positions[v * 3 + p] = b.min[p]! + raio - r * Math.cos(theta);
  }
}

function aplicarAfunilar(m: Malha, inicioV: number, b: Caixa, d: Extract<DeformadorResolvido, { tipo: 'afunilar' }>): void {
  const e = INDICE_EIXO[d.eixo];
  const [q1, q2] = planoDe(d.eixo).map((x) => INDICE_EIXO[x]) as [number, number];
  const comprimento = b.max[e]! - b.min[e]!;
  if (!(comprimento > 1e-9)) return;
  for (let v = inicioV; v < m.positions.length / 3; v++) {
    const t = fracao(m.positions[v * 3 + e]!, b.min[e]!, b.max[e]!);
    const s = 1 + (d.escala - 1) * t;
    for (const q of [q1, q2]) {
      const centro = (b.min[q]! + b.max[q]!) / 2;
      m.positions[v * 3 + q] = centro + (m.positions[v * 3 + q]! - centro) * s;
    }
  }
}

function aplicarTorcer(m: Malha, inicioV: number, b: Caixa, d: Extract<DeformadorResolvido, { tipo: 'torcer' }>): void {
  if (Math.abs(d.angulo) < 1e-12) return;
  const e = INDICE_EIXO[d.eixo];
  const comprimento = b.max[e]! - b.min[e]!;
  if (!(comprimento > 1e-9)) return;
  const [q1, q2] = planoDe(d.eixo).map((x) => INDICE_EIXO[x]) as [number, number];
  const c1 = (b.min[q1]! + b.max[q1]!) / 2;
  const c2 = (b.min[q2]! + b.max[q2]!) / 2;
  for (let v = inicioV; v < m.positions.length / 3; v++) {
    const t = fracao(m.positions[v * 3 + e]!, b.min[e]!, b.max[e]!);
    const theta = d.angulo * t;
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    const y = m.positions[v * 3 + q1]! - c1;
    const z = m.positions[v * 3 + q2]! - c2;
    m.positions[v * 3 + q1] = c1 + y * c - z * s;
    m.positions[v * 3 + q2] = c2 + y * s + z * c;
  }
}

/** Normal média por posição coincidente (mantém a malha fechada ao inflar). */
function normaisMedias(m: Malha, inicioV: number): { indice: Map<string, number>; normais: number[] } {
  const indice = new Map<string, number>();
  const soma: number[] = [];
  const contagem: number[] = [];
  const chave = (v: number): string =>
    `${Math.round(m.positions[v * 3]! * 1e5)}:${Math.round(m.positions[v * 3 + 1]! * 1e5)}:${Math.round(m.positions[v * 3 + 2]! * 1e5)}`;
  for (let v = inicioV; v < m.positions.length / 3; v++) {
    const k = chave(v);
    let i = indice.get(k);
    if (i === undefined) {
      i = soma.length / 3;
      indice.set(k, i);
      soma.push(0, 0, 0);
      contagem.push(0);
    }
    soma[i * 3] = (soma[i * 3] ?? 0) + (m.normals[v * 3] ?? 0);
    soma[i * 3 + 1] = (soma[i * 3 + 1] ?? 0) + (m.normals[v * 3 + 1] ?? 0);
    soma[i * 3 + 2] = (soma[i * 3 + 2] ?? 0) + (m.normals[v * 3 + 2] ?? 0);
    contagem[i] = (contagem[i] ?? 0) + 1;
  }
  for (let i = 0; i < contagem.length; i++) {
    const n = Math.hypot(soma[i * 3]!, soma[i * 3 + 1]!, soma[i * 3 + 2]!);
    if (n > 1e-12) {
      soma[i * 3] = soma[i * 3]! / n;
      soma[i * 3 + 1] = soma[i * 3 + 1]! / n;
      soma[i * 3 + 2] = soma[i * 3 + 2]! / n;
    }
  }
  return { indice, normais: soma };
}

function aplicarInflar(m: Malha, inicioV: number, d: Extract<DeformadorResolvido, { tipo: 'inflar' }>): void {
  if (Math.abs(d.distancia) < 1e-12) return;
  const { indice, normais } = normaisMedias(m, inicioV);
  for (let v = inicioV; v < m.positions.length / 3; v++) {
    const chave = `${Math.round(m.positions[v * 3]! * 1e5)}:${Math.round(m.positions[v * 3 + 1]! * 1e5)}:${Math.round(m.positions[v * 3 + 2]! * 1e5)}`;
    const i = indice.get(chave)!;
    m.positions[v * 3] = m.positions[v * 3]! + normais[i * 3]! * d.distancia;
    m.positions[v * 3 + 1] = m.positions[v * 3 + 1]! + normais[i * 3 + 1]! * d.distancia;
    m.positions[v * 3 + 2] = m.positions[v * 3 + 2]! + normais[i * 3 + 2]! * d.distancia;
  }
}

/** Coeficientes de Bernstein de grau `n` para `t` em [0, 1]. */
export function bernstein(n: number, t: number): number[] {
  const saida: number[] = [];
  let combinacao = 1;
  for (let i = 0; i <= n; i++) {
    if (i > 0) combinacao = (combinacao * (n - i + 1)) / i;
    saida.push(combinacao * t ** i * (1 - t) ** (n - i));
  }
  return saida;
}

function aplicarGrade(m: Malha, inicioV: number, b: Caixa, d: Extract<DeformadorResolvido, { tipo: 'grade' }>): void {
  const [dx, dy, dz] = d.divisoes;
  const total = dx * dy * dz;
  if (total < 8 || d.pontos.length < total * 3) return;
  for (let v = inicioV; v < m.positions.length / 3; v++) {
    const s = fracao(m.positions[v * 3]!, b.min[0], b.max[0]);
    const t = fracao(m.positions[v * 3 + 1]!, b.min[1], b.max[1]);
    const u = fracao(m.positions[v * 3 + 2]!, b.min[2], b.max[2]);
    const wx = bernstein(dx - 1, s);
    const wy = bernstein(dy - 1, t);
    const wz = bernstein(dz - 1, u);
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let k = 0; k < dz; k++) {
      for (let j = 0; j < dy; j++) {
        for (let i = 0; i < dx; i++) {
          const w = wx[i]! * wy[j]! * wz[k]!;
          const p = (i + dx * (j + dy * k)) * 3;
          sx += w * d.pontos[p]!;
          sy += w * d.pontos[p + 1]!;
          sz += w * d.pontos[p + 2]!;
        }
      }
    }
    m.positions[v * 3] = m.positions[v * 3]! + sx;
    m.positions[v * 3 + 1] = m.positions[v * 3 + 1]! + sy;
    m.positions[v * 3 + 2] = m.positions[v * 3 + 2]! + sz;
  }
}

function normalizarVetor(x: number, y: number, z: number): [number, number, number] {
  const n = Math.hypot(x, y, z);
  if (n < 1e-12) return [0, 0, 1];
  return [x / n, y / n, z / n];
}

/** Recalcula a normal chapada (uma por triângulo) dos triângulos a partir de `inicioT`. */
function recalcularNormais(m: Malha, inicioT: number): void {
  for (let t = inicioT * 3; t + 2 < m.indices.length; t += 3) {
    const a = m.indices[t]!;
    const b = m.indices[t + 1]!;
    const c = m.indices[t + 2]!;
    const ux = m.positions[b * 3]! - m.positions[a * 3]!;
    const uy = m.positions[b * 3 + 1]! - m.positions[a * 3 + 1]!;
    const uz = m.positions[b * 3 + 2]! - m.positions[a * 3 + 2]!;
    const vx = m.positions[c * 3]! - m.positions[a * 3]!;
    const vy = m.positions[c * 3 + 1]! - m.positions[a * 3 + 1]!;
    const vz = m.positions[c * 3 + 2]! - m.positions[a * 3 + 2]!;
    const [nx, ny, nz] = normalizarVetor(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    for (const v of [a, b, c]) {
      m.normals[v * 3] = nx;
      m.normals[v * 3 + 1] = ny;
      m.normals[v * 3 + 2] = nz;
    }
  }
}

/**
 * Aplica a pilha de deformadores à faixa da peça/corpo `[inicioV, fim)`. `inicioT` é o primeiro triângulo do item (as normais
 * são recalculadas de `inicioT` ao fim). Sem deformadores, não toca em nada.
 */
export function aplicarDeformadores(m: Malha, inicioV: number, inicioT: number, defs: readonly DeformadorResolvido[]): void {
  if (defs.length === 0) return;
  for (const d of defs) {
    const b = caixaDaFaixa(m, inicioV);
    if (b === null) return;
    switch (d.tipo) {
      case 'curvar': aplicarCurvar(m, inicioV, b, d); break;
      case 'afunilar': aplicarAfunilar(m, inicioV, b, d); break;
      case 'torcer': aplicarTorcer(m, inicioV, b, d); break;
      case 'inflar': aplicarInflar(m, inicioV, d); break;
      case 'grade': aplicarGrade(m, inicioV, b, d); break;
    }
  }
  recalcularNormais(m, inicioT);
}

/**
 * Aplica os deformadores e, DEPOIS, a transformação de matriz/espelho ao item recém-emitido na malha. A ordem importa: a
 * deformação acontece no lugar do item (o mesmo formato em todas as cópias) e a matriz/espelho reposiciona a cópia pronta —
 * o espelho de uma peça curva fica simétrico, e a matriz circular repete a mesma forma em cada posição.
 */
export function aplicarTransformacoesDoItem(
  m: Malha,
  inicioV: number,
  inicioT: number,
  transformacao: TransformacaoResolvida | undefined,
  defs: readonly DeformadorResolvido[] | undefined,
): void {
  if (defs !== undefined && defs.length > 0) aplicarDeformadores(m, inicioV, inicioT, defs);
  if (transformacao !== undefined) aplicarTransformacao(m, inicioV, inicioT, transformacao);
}
