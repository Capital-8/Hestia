/*
 * Subtração de sólidos A − B sobre malhas triangulares fechadas. Mesmo método de `crates/geom-wasm/src/solido/`:
 * soldar pontos → marcar encontros → retalhar faces → classificar → escolher → limpar.
 */
import { Pontos, TOL, campo, lerSolido, unitario } from './solidoBase.ts';
import type { Face, Solido, V3 } from './solidoBase.ts';
import { DENTRO, FORA, SOBRE_OPOSTO, classificar } from './solidoClasse.ts';
import type { Pedaco } from './solidoClasse.ts';
import { fecharJuntas, melhorarForma, sanear, semAgulhas, semDuplas, unirPlanos } from './solidoLimpeza.ts';
import type { Tri } from './solidoLimpeza.ts';
import { marcarEncontros } from './solidoPares.ts';
import { retalhar } from './solidoRetalho.ts';
import { tampar } from './solidoTampa.ts';

export interface MalhaCrua {
  positions: number[];
  normals: number[];
  indices: number[];
}

type Entrada = { positions: ArrayLike<number>; normals: ArrayLike<number>; indices: ArrayLike<number> };

function escrever(tris: Tri[], pontos: Pontos): MalhaCrua {
  const r: MalhaCrua = { positions: [], normals: [], indices: [] };
  for (const t of tris) {
    if (!t.vivo) continue;
    for (let k = 0; k < 3; k++) {
      r.indices.push(r.indices.length);
      r.positions.push(...pontos.p[t.v[k]!]!);
      r.normals.push(...t.cn[k]!);
    }
  }
  return r;
}

/** A sem cortes: os mesmos triângulos, com vértices próprios. */
function copiar(a: Entrada): MalhaCrua {
  const r: MalhaCrua = { positions: [], normals: [], indices: [] };
  const nv = Math.floor(a.positions.length / 3);
  for (let t = 0; t + 2 < a.indices.length; t += 3) {
    const i = [a.indices[t]!, a.indices[t + 1]!, a.indices[t + 2]!];
    if (i.some((k) => !(k < nv))) continue;
    for (const k of i) {
      r.indices.push(r.indices.length);
      for (let e = 0; e < 3; e++) {
        r.positions.push(a.positions[k * 3 + e]!);
        r.normals.push(a.normals[k * 3 + e] ?? 0);
      }
    }
  }
  return r;
}

function separados(a: Solido, b: Solido): boolean {
  return [0, 1, 2].some((k) => a.max[k]! < b.min[k]! - TOL || b.max[k]! < a.min[k]! - TOL);
}

export function subtrairSolidos(a: Entrada, b: Entrada): MalhaCrua {
  if (a.indices.length < 3) return { positions: [], normals: [], indices: [] };
  const pontos = new Pontos();
  const sa = lerSolido(a.positions, a.normals, a.indices, pontos);
  const sb = lerSolido(b.positions, b.normals, b.indices, pontos);
  sanear(sa, pontos);
  sanear(sb, pontos);
  if (!sa.faces.length || !sb.faces.length || separados(sa, sb)) return copiar(a);
  const faces: Face[] = [...sa.faces, ...sb.faces];
  const na = sa.faces.length;
  const marcas = marcarEncontros(faces, na, pontos);

  const pedacos: Pedaco[] = [];
  // Pontos por onde o encontro passa: aresta entre dois deles não serve de ponte na classificação.
  const tocados = new Set<number>();
  let fimA = 0;
  for (let i = 0; i < faces.length; i++) {
    if (i === na) fimA = pedacos.length;
    const r = retalhar(faces, i, marcas, pontos);
    for (const v of r.tris) pedacos.push({ v, face: i, classe: FORA });
    for (const [x, y] of r.cortes) tocados.add(x).add(y);
  }
  classificar(pedacos, 0, fimA, faces, marcas.planas, sb, pontos, tocados);
  classificar(pedacos, fimA, pedacos.length, faces, marcas.planas, sa, pontos, tocados);

  const tris: Tri[] = [];
  let tirouDeA = false, deB = 0;
  for (let i = 0; i < pedacos.length; i++) {
    const t = pedacos[i]!;
    const deA = i < fimA;
    const fica = deA ? t.classe === FORA || t.classe === SOBRE_OPOSTO : t.classe === DENTRO;
    if (!fica) { if (deA) tirouDeA = true; continue; }
    if (!deA) deB++;
    const f = faces[t.face]!;
    const v: [number, number, number] = deA ? t.v : [t.v[0], t.v[2], t.v[1]];
    const sinal = deA ? 1 : -1;
    const n: V3 = [f.n[0] * sinal, f.n[1] * sinal, f.n[2] * sinal];
    const cn = v.map((id): V3 => {
      const k = f.v.indexOf(id);
      const m = k >= 0 ? f.cn[k]! : unitario(campo(pontos.p[f.v[0]]!, pontos.p[f.v[1]]!, pontos.p[f.v[2]]!, f.cn, pontos.p[id]!), f.n);
      return [m[0] * sinal, m[1] * sinal, m[2] * sinal];
    }) as [V3, V3, V3];
    tris.push({ v, n, cn, vivo: true });
  }
  // Sem contato que mude algo: A volta como veio.
  if (!tirouDeA && deB === 0) return copiar(a);
  if (!marcas.houve) return escrever(tris, pontos);

  semDuplas(tris);
  fecharJuntas(tris, pontos);
  semAgulhas(tris, pontos);
  semDuplas(tris);
  unirPlanos(tris, pontos);
  melhorarForma(tris, pontos);
  semDuplas(tris);
  tampar(tris, pontos);
  return escrever(tris, pontos);
}
