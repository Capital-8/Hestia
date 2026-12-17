import { BIBLIOTECA_MEP, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { agruparTriangulos, silhuetaMep, type TrianguloComProfundidade } from './miniaturaMep.ts';

const tri = (i: number, cor = `rgb(${i % 5},2,3)`): TrianguloComProfundidade => ({
  d: `M${i} 0 L${i} 1 L${i} 2 Z`,
  cor,
  prof: i,
});

describe('miniaturas MEP agrupadas (ficha h-busca)', () => {
  it('listas pequenas continuam com um caminho por triângulo', () => {
    const tris = Array.from({ length: 10 }, (_, i) => tri(i));
    expect(agruparTriangulos(tris, 120)).toHaveLength(10);
  });

  it('milhares de triângulos da mesma cor viram um caminho por faixa de profundidade', () => {
    const tris = Array.from({ length: 1000 }, (_, i) => tri(i, 'rgb(10,20,30)'));
    const grupos = agruparTriangulos(tris, 120);
    expect(grupos.length).toBeLessThanOrEqual(24);
    expect(grupos.length).toBeGreaterThan(1);
    const d = grupos.map((g) => g.d).join(' ');
    for (const t of [tris[0]!, tris[500]!, tris[999]!]) expect(d).toContain(t.d);
    expect(grupos.every((g) => g.cor === 'rgb(10,20,30)')).toBe(true);
  });

  it('o tê de esgoto Krona (~4.500 triângulos) desenha em dezenas de caminhos, não milhares', () => {
    const familia = BIBLIOTECA_MEP.find((f) => f.id === 'fam_pvc_esgoto_te') as Familia | undefined;
    expect(familia).toBeDefined();
    const s = silhuetaMep(familia!, 120, 64);
    expect(s).not.toBeNull();
    expect(s!.triangulos.length).toBeGreaterThan(4);
    expect(s!.triangulos.length).toBeLessThan(200);
  });
});
