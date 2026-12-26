import { join } from 'node:path';
import { gerarMalhaVegetacao, type GeometriaMalhaVegetacao, type SlotVegetacao } from '../../packages/render/src/vegetacao/gerador.ts';
import { obterEspecieVegetacao, type EspecieVegetacao } from '../../packages/render/src/vegetacao/catalogo.ts';
import { lerPng, type Imagem } from './png.mts';

export type V3 = [number, number, number];

export const PUBLICO = join(import.meta.dirname, '../../apps/web/public');

/** Peça conexa da malha (um tubo, uma fronde ou uma cartela), na ordem em que o gerador a criou. */
export interface Peca {
  slot: SlotVegetacao;
  de: number;
  ate: number;
  tris: number[];
}

export interface Planta3d {
  sp: EspecieVegetacao;
  g: GeometriaMalhaVegetacao;
  pecas: Peca[];
  texturas: Partial<Record<SlotVegetacao, Imagem>>;
  ponto: (i: number) => V3;
}

export function carregarPlanta(especieId: string): Planta3d {
  const sp = obterEspecieVegetacao(especieId);
  const g = gerarMalhaVegetacao({ especieId }).lod0;
  const pai = new Int32Array(g.vertexCount).map((_, i) => i);
  const raiz = (i: number): number => {
    while (pai[i] !== i) i = pai[i] = pai[pai[i]!]!;
    return i;
  };
  for (let i = 0; i < g.indexCount; i += 3) {
    const a = raiz(g.indices[i]!);
    pai[raiz(g.indices[i + 1]!)] = a;
    pai[raiz(g.indices[i + 2]!)] = a;
  }
  const porRaiz = new Map<number, Peca>();
  for (const gr of g.groups) {
    for (let i = gr.start; i < gr.start + gr.count; i += 3) {
      const t = [g.indices[i]!, g.indices[i + 1]!, g.indices[i + 2]!];
      const r = raiz(t[0]!);
      let p = porRaiz.get(r);
      if (!p) porRaiz.set(r, (p = { slot: gr.slot, de: Infinity, ate: -Infinity, tris: [] }));
      p.tris.push(...t);
      p.de = Math.min(p.de, ...t);
      p.ate = Math.max(p.ate, ...t);
    }
  }
  const ler = (uri?: string): Imagem | undefined => (uri && uri.endsWith('.png') ? lerPng(join(PUBLICO, uri)) : undefined);
  const texturas: Planta3d['texturas'] = {};
  const folha = ler(sp.texturaFolha);
  const flor = ler(sp.texturaFlor);
  if (folha) texturas.folha = folha;
  if (flor) texturas.flor = flor;
  return {
    sp,
    g,
    pecas: [...porRaiz.values()].sort((a, b) => a.de - b.de),
    texturas,
    ponto: (i) => [g.positions[i * 3]!, g.positions[i * 3 + 1]!, g.positions[i * 3 + 2]!],
  };
}

/** Linha central e raios de um tubo (tronco, galho): os vértices vêm em anéis de `lados + 1`. */
export function eixoDoTubo(p: Planta3d, peca: Peca): { pts: V3[]; raios: number[] } {
  const [a, b, c] = peca.tris as [number, number, number];
  const lados = Math.max(a, b, c) - Math.min(a, b, c) - 2;
  const pts: V3[] = [];
  const raios: number[] = [];
  for (let i = peca.de; lados > 1 && i + lados <= peca.ate; i += lados + 1) {
    const m: V3 = [0, 0, 0];
    for (let k = 0; k < lados; k++) {
      const q = p.ponto(i + k);
      m[0] += q[0] / lados;
      m[1] += q[1] / lados;
      m[2] += q[2] / lados;
    }
    let r = 0;
    for (let k = 0; k < lados; k++) {
      const q = p.ponto(i + k);
      r += Math.hypot(q[0] - m[0], q[1] - m[1], q[2] - m[2]) / lados;
    }
    pts.push(m);
    raios.push(r);
  }
  return { pts, raios };
}
