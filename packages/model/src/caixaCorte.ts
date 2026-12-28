/**
 * Caixa de corte da vista 3D: paralelepípedo com giro só na horizontal. O que fica fora dela não é desenhado nem
 * clicado. Campo opcional de `View3DSettings`: ausente = sem caixa (projeto antigo abre igual).
 */
export interface CaixaCorte {
  /** Ligada. Desligada guarda a posição para religar. */
  ativa: boolean;
  /** Centro (m, no modelo). */
  centro: { x: number; y: number; z: number };
  /** Medidas (m) nos eixos da própria caixa: largura, profundidade e altura. */
  tam: { x: number; y: number; z: number };
  /** Giro em torno do eixo vertical (graus, anti-horário). */
  giro: number;
}

export type FaceDaCaixa = 'xMin' | 'xMax' | 'yMin' | 'yMax' | 'zMin' | 'zMax';
export const FACES_DA_CAIXA: readonly FaceDaCaixa[] = ['xMin', 'xMax', 'yMin', 'yMax', 'zMin', 'zMax'];

/** Menor medida (m) de um lado da caixa. */
export const MEDIDA_MINIMA_DA_CAIXA = 0.1;

type P3 = { x: number; y: number; z: number };

/** Plano do recorte: mantém `nx·x + ny·y + nz·z + c >= 0` (normal unitária, para dentro). */
export interface PlanoDaCaixa {
  nx: number;
  ny: number;
  nz: number;
  c: number;
}

/** Eixos horizontais da caixa (unitários). */
export function eixosDaCaixa(giro: number): { u: { x: number; y: number }; v: { x: number; y: number } } {
  const a = (giro * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return { u: { x: cos, y: sin }, v: { x: -sin, y: cos } };
}

/** Normal de uma face, apontando para FORA. */
export function normalDaCaixa(c: CaixaCorte, face: FaceDaCaixa): P3 {
  const { u, v } = eixosDaCaixa(c.giro);
  const s = face.endsWith('Max') ? 1 : -1;
  if (face[0] === 'x') return { x: s * u.x, y: s * u.y, z: 0 };
  if (face[0] === 'y') return { x: s * v.x, y: s * v.y, z: 0 };
  return { x: 0, y: 0, z: s };
}

const eixoDaFace = (face: FaceDaCaixa): 'x' | 'y' | 'z' => face[0] as 'x' | 'y' | 'z';

/** Centro de uma face (m, no modelo). */
export function centroDaFace(c: CaixaCorte, face: FaceDaCaixa): P3 {
  const n = normalDaCaixa(c, face);
  const d = c.tam[eixoDaFace(face)] / 2;
  return { x: c.centro.x + n.x * d, y: c.centro.y + n.y * d, z: c.centro.z + n.z * d };
}

/** Posição da face no seu eixo (coordenada da caixa medida desde a origem do projeto; nas faces z é a cota). */
export function posicaoDaFace(c: CaixaCorte, face: FaceDaCaixa): number {
  const p = centroDaFace(c, face);
  const { u, v } = eixosDaCaixa(c.giro);
  if (face[0] === 'x') return p.x * u.x + p.y * u.y;
  if (face[0] === 'y') return p.x * v.x + p.y * v.y;
  return p.z;
}

/** Caixa com a face movida `delta` metros para fora (negativo encolhe); a face oposta não se mexe. */
export function moverFace(c: CaixaCorte, face: FaceDaCaixa, delta: number): CaixaCorte {
  const eixo = eixoDaFace(face);
  const tam = Math.max(MEDIDA_MINIMA_DA_CAIXA, c.tam[eixo] + delta);
  const d = (tam - c.tam[eixo]) / 2;
  const n = normalDaCaixa(c, face);
  return {
    ...c,
    centro: { x: c.centro.x + n.x * d, y: c.centro.y + n.y * d, z: c.centro.z + n.z * d },
    tam: { ...c.tam, [eixo]: tam },
  };
}

/** Leva a face a uma posição digitada (mesma referência de `posicaoDaFace`). */
export function posicionarFace(c: CaixaCorte, face: FaceDaCaixa, posicao: number): CaixaCorte {
  const s = face.endsWith('Max') ? 1 : -1;
  return moverFace(c, face, s * (posicao - posicaoDaFace(c, face)));
}

/** Os seis planos do recorte, na ordem de `FACES_DA_CAIXA`. `folga` afasta os planos para fora (m). */
export function planosDaCaixaCorte(c: CaixaCorte, folga = 0): PlanoDaCaixa[] {
  return FACES_DA_CAIXA.map((face) => {
    const n = normalDaCaixa(c, face);
    const p = centroDaFace(c, face);
    return { nx: -n.x, ny: -n.y, nz: -n.z, c: n.x * p.x + n.y * p.y + n.z * p.z + folga };
  });
}

export const dentroDosPlanos = (planos: readonly PlanoDaCaixa[], p: P3, tol = 1e-4): boolean =>
  planos.every((q) => q.nx * p.x + q.ny * p.y + q.nz * p.z + q.c >= -tol);

/** Trecho do raio dentro dos planos: `[entrada, saida]` em distância; null quando o raio não passa pela caixa. */
export function trechoDoRaio(planos: readonly PlanoDaCaixa[], o: P3, d: P3): [number, number] | null {
  let t0 = 0;
  let t1 = Infinity;
  for (const q of planos) {
    const dist = q.nx * o.x + q.ny * o.y + q.nz * o.z + q.c;
    const vel = q.nx * d.x + q.ny * d.y + q.nz * d.z;
    if (Math.abs(vel) < 1e-12) {
      if (dist < 0) return null;
    } else if (vel > 0) t0 = Math.max(t0, -dist / vel);
    else t1 = Math.min(t1, -dist / vel);
  }
  return t0 <= t1 ? [t0, t1] : null;
}

/** Caixa que envolve os pontos, nos eixos do `giro`, com `folga` metros de cada lado. */
export function caixaQueEnvolve(pontos: readonly P3[], giro: number, folga: number): CaixaCorte | null {
  if (pontos.length === 0) return null;
  const { u, v } = eixosDaCaixa(giro);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of pontos) {
    const q = [p.x * u.x + p.y * u.y, p.x * v.x + p.y * v.y, p.z];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, q[i]!);
      max[i] = Math.max(max[i]!, q[i]!);
    }
  }
  const meio = (i: number): number => (min[i]! + max[i]!) / 2;
  const lado = (i: number): number => Math.max(MEDIDA_MINIMA_DA_CAIXA, max[i]! - min[i]! + 2 * folga);
  return {
    ativa: true,
    centro: { x: meio(0) * u.x + meio(1) * v.x, y: meio(0) * u.y + meio(1) * v.y, z: meio(2) },
    tam: { x: lado(0), y: lado(1), z: lado(2) },
    giro,
  };
}

/** Caixa gravada é utilizável? Nunca lança. */
export function caixaCorteValida(c: unknown): c is CaixaCorte {
  if (c === null || typeof c !== 'object') return false;
  const x = c as Partial<CaixaCorte>;
  const num = (n: unknown): boolean => typeof n === 'number' && Number.isFinite(n);
  const p3 = (p: unknown): p is P3 => !!p && typeof p === 'object' && num((p as P3).x) && num((p as P3).y) && num((p as P3).z);
  return typeof x.ativa === 'boolean' && num(x.giro) && p3(x.centro) && p3(x.tam) && x.tam.x > 0 && x.tam.y > 0 && x.tam.z > 0;
}
