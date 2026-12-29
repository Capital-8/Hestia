import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, type Project } from '@hestia/model';
import { computeEnds, joinStatus } from './joins.ts';
import { clusterWalls, levelFrames, resolveLevel } from './resolve.ts';
import { cenaEmMalha, resumoDaResolucao } from './cenasDeReferencia.ts';
import referencia from './__referencias__/resolucaoEmMalha.json';

/** `n` paredes soltas de 3 m em grade (uma ao lado da outra, sem se tocar). */
function soltas(n: number): Project {
  const base = createEmptyProject('Soltas');
  const elements = { ...base.elements };
  const colunas = Math.ceil(Math.sqrt(n * 1.5));
  for (let i = 0; i < n; i++) {
    const x = (i % colunas) * 4;
    const y = Math.floor(i / colunas) * 3;
    elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: i % 2 ? 'wt_alv14' : 'wt_ext19', levelId: 'lv_0', a: { x, y }, b: { x: x + 3, y } }), order: i } as never;
  }
  return { ...base, elements };
}

const melhorDe = (vezes: number, f: () => void): number => {
  let m = Infinity;
  for (let i = 0; i < vezes; i++) {
    const t = performance.now();
    f();
    m = Math.min(m, performance.now() - t);
  }
  return m;
};

describe('resolução do nível: resultado igual ao de antes das grades de vizinhança', () => {
  it('malha 3x2 (cantos, T, diagonal, arco e paredes soltas): pontas, junções e áreas idênticas', () => {
    expect(JSON.parse(JSON.stringify(resumoDaResolucao(cenaEmMalha(3, 2))))).toEqual((referencia as Record<string, unknown>).malha_3x2);
  });
  it('malha 6x4: pontas, junções e áreas idênticas', () => {
    expect(JSON.parse(JSON.stringify(resumoDaResolucao(cenaEmMalha(6, 4))))).toEqual((referencia as Record<string, unknown>).malha_6x4);
  });
});

describe('resolução do nível: custo cresce de forma subquadrática com o número de paredes', () => {
  it('pontas, situação das junções e agrupamento: 4x mais paredes custa bem menos que 16x', () => {
    const custo = (n: number): number => {
      const frames = levelFrames(soltas(n), 'lv_0');
      return melhorDe(3, () => {
        const ends = computeEnds(frames);
        for (const f of frames) {
          joinStatus(frames, f.wall.id, 'a');
          joinStatus(frames, f.wall.id, 'b');
        }
        clusterWalls(frames, ends);
      });
    };
    custo(200); // aquece
    const pequeno = custo(500);
    const grande = custo(2000);
    // Quadrático daria ~16x; com grade fica perto de 4x. 9x deixa folga para ruído de máquina carregada.
    expect(grande / Math.max(pequeno, 0.5)).toBeLessThan(9);
  });

  it('resolveLevel: 3x mais paredes soltas custa bem menos que 9x', () => {
    const t = (n: number): number => {
      const p = soltas(n);
      return melhorDe(1, () => resolveLevel(p, 'lv_0', new Map()));
    };
    t(100);
    const pequeno = t(300);
    const grande = t(900);
    expect(grande / Math.max(pequeno, 1)).toBeLessThan(6.5);
  }, 120000);
});
