import * as THREE from 'three';
import type { HatchKind } from '@hestia/model';
import type { PlanoDaCaixa } from '@hestia/model';
import { hatchSegments } from '../plan/hatch.ts';

/**
 * Face cortada de um corpo fechado: cruza os triângulos com o plano de uma face da caixa, encadeia os contornos,
 * triangula (com furos) e recorta tudo pelos outros cinco planos. É o que impede parede, laje e pilar de parecerem ocos.
 */

/** Passo da hachura de corte no 3D (m). */
const PASSO_HACHURA = 0.08;
const EPS = 1e-7;
/** Vértices a menos de 0,2 mm um do outro são o mesmo ponto do contorno. */
const SOLDA = 5e3;

/** Saída acumulada: coordenadas xyz (triângulos, pares de contorno e pares de hachura). */
export interface Corte {
  tri: number[];
  contorno: number[];
  hachura: number[];
}

export const corteVazio = (): Corte => ({ tri: [], contorno: [], hachura: [] });

type V3 = [number, number, number];

const distancia = (p: PlanoDaCaixa, x: number, y: number, z: number): number => p.nx * x + p.ny * y + p.nz * z + p.c;

/** Segmentos (pares de pontos) onde os triângulos `[de, ate)` de `tri` (9 números cada) cruzam o plano. */
function segmentos(tri: ArrayLike<number>, de: number, ate: number, plano: PlanoDaCaixa): V3[] {
  const out: V3[] = [];
  const d = [0, 0, 0];
  for (let t = de; t < ate; t++) {
    const o = t * 9;
    let pos = 0;
    for (let k = 0; k < 3; k++) {
      d[k] = distancia(plano, tri[o + k * 3]!, tri[o + k * 3 + 1]!, tri[o + k * 3 + 2]!);
      if (d[k]! >= -EPS) pos++;
    }
    if (pos === 0 || pos === 3) continue;
    for (let k = 0; k < 3; k++) {
      const j = (k + 1) % 3;
      const a = d[k]!;
      const b = d[j]!;
      if (a >= -EPS === b >= -EPS) continue;
      const s = Math.min(1, Math.max(0, a / (a - b)));
      const i0 = o + k * 3;
      const i1 = o + j * 3;
      out.push([
        tri[i0]! + (tri[i1]! - tri[i0]!) * s,
        tri[i0 + 1]! + (tri[i1 + 1]! - tri[i0 + 1]!) * s,
        tri[i0 + 2]! + (tri[i1 + 2]! - tri[i0 + 2]!) * s,
      ]);
    }
  }
  return out;
}

/** Encadeia os pares em contornos fechados; cadeia aberta (superfície sem volume) não vira face. */
function contornos(pontos: readonly V3[]): V3[][] {
  const ids = new Map<string, number>();
  const unicos: V3[] = [];
  const idDe = (p: V3): number => {
    const chave = `${Math.round(p[0] * SOLDA)},${Math.round(p[1] * SOLDA)},${Math.round(p[2] * SOLDA)}`;
    let id = ids.get(chave);
    if (id === undefined) {
      id = unicos.push(p) - 1;
      ids.set(chave, id);
    }
    return id;
  };
  const vizinhos: number[][] = [];
  const arestas: [number, number][] = [];
  for (let i = 0; i + 1 < pontos.length; i += 2) {
    const a = idDe(pontos[i]!);
    const b = idDe(pontos[i + 1]!);
    if (a === b) continue;
    const e = arestas.push([a, b]) - 1;
    (vizinhos[a] ??= []).push(e);
    (vizinhos[b] ??= []).push(e);
  }
  const usada = new Uint8Array(arestas.length);
  const out: V3[][] = [];
  for (let e = 0; e < arestas.length; e++) {
    if (usada[e]) continue;
    usada[e] = 1;
    const inicio = arestas[e]![0];
    let atual = arestas[e]![1];
    const caminho = [inicio];
    while (atual !== inicio) {
      caminho.push(atual);
      const prox = vizinhos[atual]!.find((x) => !usada[x]);
      if (prox === undefined) break;
      usada[prox] = 1;
      atual = arestas[prox]![0] === atual ? arestas[prox]![1] : arestas[prox]![0];
    }
    if (atual === inicio && caminho.length >= 3) out.push(caminho.map((i) => unicos[i]!));
  }
  return out;
}

/** Base 2D do plano: horizontal + vertical nas faces laterais; os eixos da caixa no topo e na base. */
function baseDoPlano(p: PlanoDaCaixa, u: { x: number; y: number }): { e1: THREE.Vector3; e2: THREE.Vector3 } {
  if (Math.abs(p.nz) > 0.5) return { e1: new THREE.Vector3(u.x, u.y, 0), e2: new THREE.Vector3(-u.y, u.x, 0) };
  return { e1: new THREE.Vector3(-p.ny, p.nx, 0).normalize(), e2: new THREE.Vector3(0, 0, 1) };
}

function dentro(q: THREE.Vector2, anel: readonly THREE.Vector2[]): boolean {
  let r = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!;
    const b = anel[j]!;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

/** Recorte convexo (triângulo) pelos planos dados; devolve o polígono que sobra. */
function recortarPoligono(pol: V3[], planos: readonly PlanoDaCaixa[]): V3[] {
  let atual = pol;
  for (const p of planos) {
    if (atual.length === 0) break;
    const prox: V3[] = [];
    for (let i = 0; i < atual.length; i++) {
      const a = atual[i]!;
      const b = atual[(i + 1) % atual.length]!;
      const da = distancia(p, a[0], a[1], a[2]);
      const db = distancia(p, b[0], b[1], b[2]);
      if (da >= 0) prox.push(a);
      if (da >= 0 !== db >= 0) {
        const s = da / (da - db);
        prox.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s]);
      }
    }
    atual = prox;
  }
  return atual;
}

/** Trecho do segmento dentro dos planos, ou null. */
export function recortarSegmento(a: V3, b: V3, planos: readonly PlanoDaCaixa[]): [V3, V3] | null {
  let t0 = 0;
  let t1 = 1;
  for (const p of planos) {
    const da = distancia(p, a[0], a[1], a[2]);
    const db = distancia(p, b[0], b[1], b[2]);
    if (da < 0 && db < 0) return null;
    if (da < 0) t0 = Math.max(t0, da / (da - db));
    else if (db < 0) t1 = Math.min(t1, da / (da - db));
  }
  if (t1 - t0 < 1e-9) return null;
  const em = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  return [em(t0), em(t1)];
}

/**
 * Acrescenta a `saida` as faces cortadas do corpo (triângulos `[de, ate)`) nos planos da caixa. `eixoU` é o eixo X da
 * caixa (orienta a hachura no topo e na base). Devolve quantos planos cortaram o corpo.
 */
export function cortarCorpo(
  tri: ArrayLike<number>,
  de: number,
  ate: number,
  planos: readonly PlanoDaCaixa[],
  eixoU: { x: number; y: number },
  hachura: HatchKind,
  saida: (face: number) => Corte,
  passo: number = PASSO_HACHURA,
): number {
  let cortes = 0;
  for (let f = 0; f < planos.length; f++) {
    const plano = planos[f]!;
    const segs = segmentos(tri, de, ate, plano);
    if (segs.length < 6) continue;
    const aneis = contornos(segs);
    if (aneis.length === 0) continue;
    const outros = planos.filter((_, i) => i !== f);
    const { e1, e2 } = baseDoPlano(plano, eixoU);
    const planos2d = aneis.map((anel) => anel.map((p) => new THREE.Vector2(p[0] * e1.x + p[1] * e1.y + p[2] * e1.z, p[0] * e2.x + p[1] * e2.y + p[2] * e2.z)));
    // Par-ímpar: anel contido num número ímpar de outros é furo do menor que o contém.
    const niveis = planos2d.map((a, i) => planos2d.reduce((n, b, j) => (i !== j && dentro(a[0]!, b) ? n + 1 : n), 0));
    const origem = aneis[0]![0]!;
    const altura = origem[0] * plano.nx + origem[1] * plano.ny + origem[2] * plano.nz;
    let alvo: Corte | null = null;
    for (let i = 0; i < aneis.length; i++) {
      if (niveis[i]! % 2 !== 0) continue;
      const furos = planos2d.map((_, j) => j).filter((j) => niveis[j] === niveis[i]! + 1 && dentro(planos2d[j]![0]!, planos2d[i]!));
      const todos = [aneis[i]!, ...furos.map((j) => aneis[j]!)].flat();
      const faces = THREE.ShapeUtils.triangulateShape([...planos2d[i]!], furos.map((j) => [...planos2d[j]!]));
      for (const [a, b, c] of faces) {
        const pol = recortarPoligono([todos[a!]!, todos[b!]!, todos[c!]!], outros);
        for (let k = 1; k + 1 < pol.length; k++) {
          alvo ??= saida(f);
          alvo.tri.push(...pol[0]!, ...pol[k]!, ...pol[k + 1]!);
        }
      }
      // Hachura do contorno externo com os furos, nas coordenadas do plano (contínua entre corpos).
      const poligono = [planos2d[i]!, ...furos.map((j) => planos2d[j]!)].map((anel) => anel.map((q) => ({ x: q.x, y: q.y })));
      const em3d = (q: { x: number; y: number }): V3 => [
        e1.x * q.x + e2.x * q.y + plano.nx * altura,
        e1.y * q.x + e2.y * q.y + plano.ny * altura,
        e1.z * q.x + e2.z * q.y + plano.nz * altura,
      ];
      for (const s of hatchSegments(poligono, hachura, passo)) {
        const t = recortarSegmento(em3d(s.a), em3d(s.b), outros);
        if (!t) continue;
        alvo ??= saida(f);
        alvo.hachura.push(...t[0], ...t[1]);
      }
    }
    for (const anel of aneis) {
      for (let i = 0; i < anel.length; i++) {
        const t = recortarSegmento(anel[i]!, anel[(i + 1) % anel.length]!, outros);
        if (!t) continue;
        alvo ??= saida(f);
        alvo.contorno.push(...t[0], ...t[1]);
      }
    }
    if (alvo) cortes++;
  }
  return cortes;
}
