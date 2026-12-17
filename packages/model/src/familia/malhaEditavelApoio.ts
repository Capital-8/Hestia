import { mapaDeArestas, posicao, problemaDaMalha, type MalhaControle, type Vec3 } from './malhaEditavel.ts';

/* Apoio comum das operações de modelagem da malha editável (vetores, escala física e fechamento com validação). */

export type ResultadoOp = { malha: MalhaControle; faces?: number[] } | string;

const ehTexto = (r: ResultadoOp): r is string => typeof r === 'string';
export { ehTexto as ehMotivo };

export type V3 = Vec3;
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const comp = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => {
  const n = comp(a);
  return n > 1e-12 ? mul(a, 1 / n) : [0, 0, 0];
};

export function fis(m: MalhaControle, i: number, esc: Vec3): V3 {
  const p = posicao(m, i);
  return [p[0] * esc[0], p[1] * esc[1], p[2] * esc[2]];
}

export function empurrarFis(m: MalhaControle, p: V3, esc: Vec3): number {
  m.vertices.push(esc[0] > 0 ? p[0] / esc[0] : 0, esc[1] > 0 ? p[1] / esc[1] : 0, esc[2] > 0 ? p[2] / esc[2] : 0);
  return m.vertices.length / 3 - 1;
}

export function acrescentarFace(m: MalhaControle, face: number[], material: string): void {
  m.faces.push(face);
  if (m.materiais !== undefined) m.materiais.push(material);
  else if (material !== '') {
    m.materiais = m.faces.map((_, i) => (i === m.faces.length - 1 ? material : ''));
  }
}

export function aparar(m: MalhaControle): MalhaControle {
  if (m.vincos === undefined) return m;
  const existentes = new Set(mapaDeArestas(m).keys());
  const vincos: Record<string, number> = {};
  for (const [k, v] of Object.entries(m.vincos)) if (existentes.has(k)) vincos[k] = v;
  if (Object.keys(vincos).length > 0) m.vincos = vincos;
  else delete m.vincos;
  return m;
}

export function fechar(m: MalhaControle, faces?: number[]): ResultadoOp {
  const motivo = problemaDaMalha(m);
  if (motivo !== null) return `a operação deixaria a malha inválida: ${motivo}`;
  return faces === undefined ? { malha: aparar(m) } : { malha: aparar(m), faces };
}


export function facesDoVertice(m: MalhaControle, v: number): number[] {
  const out: number[] = [];
  m.faces.forEach((f, i) => {
    if (f.includes(v)) out.push(i);
  });
  return out;
}

