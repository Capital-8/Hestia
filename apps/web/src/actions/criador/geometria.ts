/**
 * Medidas resolvidas do móvel (mm), usadas pelos encaixes e pela conferência: a mesma resolução e as mesmas malhas do 3D.
 */

import { malhaDosCorpos, resolverFamilia, type CorpoResolvido, type Malha, type PecaResolvida } from '@hestia/engine';
import { familiaDaBiblioteca, type Corpo, type Familia } from '@hestia/model';
import type { Vec } from './formas.ts';

export interface Limites {
  min: Vec;
  max: Vec;
}

export interface Solido extends Limites {
  id: string;
  nome: string;
  origem: 'corpo' | 'peca';
  material: string | null;
  /** Triângulos (metros, coordenadas do móvel). */
  posicoes: ArrayLike<number>;
  indices: ArrayLike<number>;
}

/** Triângulos do corpo `indice` dentro da malha conjunta (os vértices são os mesmos). */
function malhaDoIndice(m: Malha, indice: number): Malha {
  const indices: number[] = [];
  for (let t = 0; t < m.pecaDoTriangulo.length; t++) {
    if (m.pecaDoTriangulo[t] === indice) indices.push(m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!);
  }
  return { positions: m.positions, normals: m.normals, indices, pecaDoTriangulo: [] };
}

export function limitesDe(posicoes: ArrayLike<number>, indices: ArrayLike<number>): Limites | null {
  if (indices.length === 0) return null;
  const min: Vec = [Infinity, Infinity, Infinity];
  const max: Vec = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < indices.length; k++) {
    const i = indices[k]! * 3;
    for (let d = 0; d < 3; d++) {
      const v = posicoes[i + d]! * 1000;
      if (v < min[d]!) min[d] = v;
      if (v > max[d]!) max[d] = v;
    }
  }
  return { min, max };
}

export function uniao(lista: readonly Limites[]): Limites | null {
  if (lista.length === 0) return null;
  return {
    min: [0, 1, 2].map((d) => Math.min(...lista.map((l) => l.min[d]!))) as Vec,
    max: [0, 1, 2].map((d) => Math.max(...lista.map((l) => l.max[d]!))) as Vec,
  };
}

export function resolver(f: Familia): { pecas: PecaResolvida[]; corpos: CorpoResolvido[]; erros: string[] } {
  const r = resolverFamilia(f, { biblioteca: (id: string) => familiaDaBiblioteca(id) });
  return { pecas: r.pecas, corpos: r.corpos ?? [], erros: r.erros.map((e) => `${e.onde}: ${e.mensagem}`) };
}

function solido(id: string, nome: string, origem: 'corpo' | 'peca', material: string | null, malha: Malha): Solido | null {
  const l = limitesDe(malha.positions, malha.indices);
  return l && { id, nome, origem, material, posicoes: malha.positions, indices: malha.indices, ...l };
}

/** Um sólido por cópia de corpo e de peça, com a malha final (cortes e furos incluídos). */
export function solidosDe(f: Familia): { solidos: Solido[]; triangulos: number; erros: string[] } {
  const r = resolver(f);
  const { solidas, erros } = malhaDosCorpos([...r.corpos]);
  const solidos: Solido[] = [];
  let triangulos = 0;
  r.corpos.forEach((c, i) => {
    if (c.vazio) return;
    const m = malhaDoIndice(solidas, i);
    triangulos += m.indices.length / 3;
    const s = solido(c.id, c.nome, 'corpo', c.material, m);
    if (s) solidos.push(s);
  });
  for (const p of r.pecas) {
    if (p.vazio || (f.corposSubstituemPecas3d === true && r.corpos.length > 0)) continue;
    const [x, y, z] = p.origem;
    const [dx, dy, dz] = p.extensao;
    const posicoes = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((v) => [x + (v & 1 ? dx : 0), y + (v & 2 ? dy : 0), z + (v & 4 ? dz : 0)]);
    const indices = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
    triangulos += 12;
    const s = solido(p.id, p.nome, 'peca', p.material, { positions: posicoes, normals: [], indices, pecaDoTriangulo: [] });
    if (s) solidos.push(s);
  }
  return { solidos, triangulos, erros: [...r.erros, ...erros] };
}

/** Caixa de um corpo sozinho, sem matriz, espelho nem cortes; `null` se não gera malha. */
export function limitesDoCorpo(f: Familia, corpo: Corpo): { limites: Limites | null; erros: string[] } {
  const so: Corpo = { ...corpo };
  delete so.matriz;
  delete so.espelho;
  delete so.repetir;
  delete so.furar;
  delete so.quando;
  delete so.vazio;
  const r = resolver({ ...f, pecas: [], aninhados: [], ferragens: [], corpos: [so] });
  const { solidas, erros } = malhaDosCorpos([...r.corpos]);
  return { limites: limitesDe(solidas.positions, solidas.indices), erros: [...r.erros, ...erros] };
}
