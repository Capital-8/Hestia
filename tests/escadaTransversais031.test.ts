import { describe, expect, it } from 'vitest';
import { barrasDoElemento } from '@hestia/model';
import { CASOS } from './escada/basicos.ts';
import { salvarEReabrir } from './escada/projetos.ts';

describe('toda transversal da escada cruza uma longitudinal', () => {
  it.each(CASOS)('%s', (_nome, criar) => {
    const o = criar();
    const { projeto } = salvarEReabrir(o.store.project);
    const barras = barrasDoElemento(projeto, o.stairId);
    const segs = barras.map((b) => b.pontos.slice(1).map((q, i) => [b.pontos[i]!, q] as const));
    const vet = ([a, b]: readonly [readonly number[], readonly number[]]): number[] => [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const emPlanta = (v: number[]): number => Math.hypot(v[0]!, v[1]!);
    const maior = (lista: (typeof segs)[number]) => [...lista].sort((u, v) => emPlanta(vet(v)) - emPlanta(vet(u)))[0]!;
    const distancia = (p: number[], [a, b]: readonly [readonly number[], readonly number[]]): number => {
      const v = vet([a, b]);
      const t = Math.max(0, Math.min(1, v.reduce((s, x, i) => s + x * (p[i]! - a[i]!), 0) / (v.reduce((s, x) => s + x * x, 0) || 1)));
      return Math.hypot(...p.map((x, i) => x - a[i]! - v[i]! * t));
    };
    // Transversais: a posição de menor bitola da malha, atravessada no lance.
    const fina = Math.min(...barras.map((b) => b.bitolaMm));
    const soltas: string[] = [];
    barras.forEach((b, i) => {
      if (b.bitolaMm !== fina || b.lanceIndice === undefined) return;
      const [a, c] = maior(segs[i]!);
      const toca = barras.some((outra, k) => {
        if (outra.bitolaMm === fina) return false;
        for (let t = 0; t <= 1; t += 0.01) {
          const p = [0, 1, 2].map((j) => a[j]! + (c[j]! - a[j]!) * t);
          if (segs[k]!.some((s) => distancia(p, s) < 0.022)) return true;
        }
        return false;
      });
      if (!toca) soltas.push(`${b.lanceIndice}: ${a.map((x) => x.toFixed(3))}`);
    });
    expect(soltas).toEqual([]);
  });
});
