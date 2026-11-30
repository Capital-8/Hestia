import { describe, expect, it } from 'vitest';
import { quantifyLevel, resolveLevel, type ResolvedLevel } from '@hestia/engine';
import { view3dOf, type Project } from '@hestia/model';
import { projetoParedeSobLaje } from '../../../../tests/termino-camada-casos.ts';
import { ModelScene } from './scene3d.ts';
import { sobreposicaoDeMalhas, trianguloDaCena } from './sobreposicaoMalhas3d.ts';

/** A cena do projeto, com todas as paredes como geometria (o caminho de referência, sem caixas instanciadas). */
function cena(p: Project): ModelScene {
  const ms = new ModelScene({ instanciar: false });
  const pv: Project = { ...p, view3d: { ...view3dOf(p), style: 'realistic' } };
  const niveis: ResolvedLevel[] = pv.levels.map((l) => resolveLevel(pv, l.id));
  ms.update(pv, niveis, { edges: false, shadows: false, dark: false });
  return ms;
}

describe('3D: a laje com término por camada não se sobrepõe à parede, reta ou anexada ao telhado', () => {
  for (const anexar of [false, true]) {
    it(`parede ${anexar ? 'anexada ao telhado (topo inclinado)' : 'reta'}: volume comum entre a malha de cada parede e a da laje é zero`, () => {
      const tris = trianguloDaCena(cena(projetoParedeSobLaje(anexar)));
      for (const w of ['w0', 'w1', 'w2', 'w3', 'wi']) {
        const r = sobreposicaoDeMalhas(tris, (id) => id === w, (id) => id === 'laje');
        expect(r.volA, `${w} tem malha`).toBeGreaterThan(1);
        expect(r.volB, 'a laje tem malha').toBeGreaterThan(1);
        expect(r.volume, `${w}: volume comum`).toBeLessThan(1e-6);
      }
      // Tempo medido: 6–12 s no caso reta com a máquina ocupada (o padrão de 5 s estourava; o cálculo não mudou).
    }, 60_000);
  }

  it('a parede anexada perde só o que a laje ocupa: o volume cortado é o da região comum de 2,88 a 3,00 m', () => {
    const projeto = projetoParedeSobLaje(true);
    const tris = trianguloDaCena(cena(projeto));
    const w1 = sobreposicaoDeMalhas(tris, (id) => id === 'w1', (id) => id === 'laje');
    // sem a junção a parede ocuparia 0,014 m³ a mais (valor medido antes da correção, parede x = 6 de 4 m): o volume da parede fica abaixo do bruto
    expect(w1.volA).toBeLessThan(2.3728);
    expect(w1.volA).toBeGreaterThan(2.35);
  });

  it('W73 preservado: as paredes paralelas à cumeeira alcançam o selo no 3D sem alterar quantitativos', () => {
    const projeto = projetoParedeSobLaje(true);
    const lv = resolveLevel(projeto, 'lv_0');
    const tris = trianguloDaCena(cena(projeto));
    for (const id of ['w0', 'w2']) {
      const rw = lv.walls[id]!;
      expect(rw.profileTopSeal).toBeDefined();
      const maxSeal = Math.max(...rw.profileTopSeal!.map((pt) => rw.baseZ + pt.h));
      const maxCut = Math.max(...rw.profileTop!.map((pt) => rw.baseZ + pt.h));
      const maxBand = Math.max(...rw.layers.flatMap((l) => l.bands.map((b) => rw.baseZ + b.z1)));
      expect(maxSeal).toBeGreaterThan(maxCut + 0.01);
      expect(maxBand).toBeCloseTo(maxCut, 5);
      const maxMeshZ = tris.reduce((m, t) => (t.id === id ? Math.max(m, t.v[2], t.v[5], t.v[8]) : m), -Infinity);
      expect(maxMeshZ).toBeCloseTo(maxSeal, 4);
    }
    const q = quantifyLevel(projeto, lv);
    expect(q.walls.find((w) => w.wallId === 'w0')!.volume).toBeGreaterThan(0);
    expect(q.walls.find((w) => w.wallId === 'w2')!.volume).toBeGreaterThan(0);
  });
});
