/* Subtração de sólidos, etapa 3: cada pedaço fica dentro, fora ou sobre o outro sólido. */
import { TOL, altura, chave, cross, dot, norma, sub } from './solidoBase.ts';
import type { Face, Pontos, Solido, V3 } from './solidoBase.ts';

export const FORA = 0;
export const DENTRO = 1;
export const SOBRE_IGUAL = 2;
export const SOBRE_OPOSTO = 3;

export interface Pedaco {
  v: [number, number, number];
  /** Face de origem. */
  face: number;
  classe: number;
}

/** Número de voltas da superfície em torno de `p` (≈1 dentro, ≈0 fora de um sólido fechado). */
function voltas(s: Solido, pontos: Pontos, p: V3): number {
  let soma = 0;
  for (const f of s.faces) {
    const a = sub(pontos.p[f.v[0]]!, p), b = sub(pontos.p[f.v[1]]!, p), c = sub(pontos.p[f.v[2]]!, p);
    const la = norma(a), lb = norma(b), lc = norma(c);
    soma += Math.atan2(dot(a, cross(b, c)), la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb);
  }
  return soma / (2 * Math.PI);
}

function centro(pontos: Pontos, v: [number, number, number]): V3 {
  const a = pontos.p[v[0]]!, b = pontos.p[v[1]]!, c = pontos.p[v[2]]!;
  return [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
}

/** `p` cai sobre a face `g` (no plano e dentro do triângulo)? */
function sobre(pontos: Pontos, g: Face, p: V3): boolean {
  if (Math.abs(dot(sub(p, pontos.p[g.v[0]]!), g.n)) > 4 * TOL) return false;
  for (let k = 0; k < 3; k++) {
    const a = pontos.p[g.v[k]!]!;
    const m = cross(g.n, sub(pontos.p[g.v[(k + 1) % 3]!]!, a));
    if (dot(sub(p, a), m) < -TOL * norma(m)) return false;
  }
  return true;
}

/**
 * O grupo está dentro de `outro`? Basta o maior pedaço quando ele tem corpo e o número de voltas sai inteiro (sólido
 * fechado, longe da superfície); nos outros casos os três maiores decidem por maioria.
 */
function decidir(grupo: number[], pedacos: Pedaco[], outro: Solido, pontos: Pontos): boolean {
  const maiores = grupo
    .map((j) => {
      const v = pedacos[j]!.v;
      return { j, area: norma(cross(sub(pontos.p[v[1]]!, pontos.p[v[0]]!), sub(pontos.p[v[2]]!, pontos.p[v[0]]!))) };
    })
    .sort((a, b) => b.area - a.area || a.j - b.j)
    .slice(0, 3);
  let dentro = 0, vistos = 0;
  for (const { j } of maiores) {
    const v = pedacos[j]!.v;
    const c = centro(pontos, v);
    const fora = [0, 1, 2].some((k) => c[k]! < outro.min[k]! - TOL || c[k]! > outro.max[k]! + TOL);
    const w = fora ? 0 : Math.abs(voltas(outro, pontos, c));
    if (w > 0.5) dentro++;
    vistos++;
    if (vistos === 1 && Math.abs(w - Math.round(w)) < 1e-3
      && altura(pontos.p[v[0]]!, pontos.p[v[1]]!, pontos.p[v[2]]!) > 100 * TOL) return w > 0.5;
    // Maioria já formada: o que falta não muda o resultado.
    if (2 * dentro > maiores.length || 2 * (vistos - dentro) >= maiores.length) break;
  }
  return 2 * dentro > maiores.length;
}

/**
 * Classifica os pedaços de um sólido (`[de, ate)`) contra `outro`. Os que estão no plano de uma face do outro são
 * testados um a um; o restante é agrupado por vizinhança sem atravessar arestas do encontro, e cada grupo é testado uma vez.
 */
export function classificar(
  pedacos: Pedaco[], de: number, ate: number, faces: Face[], planas: number[][], outro: Solido,
  pontos: Pontos, tocados: Set<number>,
): void {
  const feito: boolean[] = [];
  const porAresta = new Map<number, number[]>();
  for (let i = de; i < ate; i++) {
    const t = pedacos[i]!;
    const coplanares = planas[t.face]!;
    if (coplanares.length) {
      const c = centro(pontos, t.v);
      for (const j of coplanares) {
        if (!sobre(pontos, faces[j]!, c)) continue;
        t.classe = dot(faces[t.face]!.n, faces[j]!.n) > 0 ? SOBRE_IGUAL : SOBRE_OPOSTO;
        feito[i] = true;
        break;
      }
    }
    if (feito[i]) continue;
    for (let k = 0; k < 3; k++) {
      if (tocados.has(t.v[k]!) && tocados.has(t.v[(k + 1) % 3]!)) continue;
      const c = chave(t.v[k]!, t.v[(k + 1) % 3]!);
      const lista = porAresta.get(c);
      if (lista) lista.push(i); else porAresta.set(c, [i]);
    }
  }
  for (let i = de; i < ate; i++) {
    if (feito[i]) continue;
    const grupo = [i];
    feito[i] = true;
    for (let g = 0; g < grupo.length; g++) {
      const t = pedacos[grupo[g]!]!;
      for (let k = 0; k < 3; k++) {
        const vizinhos = porAresta.get(chave(t.v[k]!, t.v[(k + 1) % 3]!));
        // Aresta com mais de dois pedaços (dobra sem espessura) também não serve de ponte.
        if (vizinhos?.length !== 2) continue;
        for (const j of vizinhos) {
          if (!feito[j]) { feito[j] = true; grupo.push(j); }
        }
      }
    }
    const classe = decidir(grupo, pedacos, outro, pontos) ? DENTRO : FORA;
    for (const j of grupo) pedacos[j]!.classe = classe;
  }
}
