import { describe, expect, it } from 'vitest';
import {
  conjuntoSimbolosAtivo,
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  legendaDaVista,
  ProjectStore,
  type Component,
  type Familia,
} from '@hestia/model';
import { simboloAtivoParaLegenda } from '@hestia/engine';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';

/* O símbolo do quadro em planta é o mesmo da legenda, e trocar o uso vale num projeto já desenhado. */

function criar(montagem: 'embutir' | 'sobrepor'): ProjectStore {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = { id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { montagem } };
  return new ProjectStore(p);
}

const mm = (v: number): number => Math.round(v * 100) / 100;
/** Vértices relativos ao canto inferior esquerdo, na ordem. */
const forma = (pts: ReadonlyArray<readonly [number, number]>): number[][] => {
  const x0 = Math.min(...pts.map((q) => q[0]));
  const y0 = Math.min(...pts.map((q) => q[1]));
  const largura = Math.max(...pts.map((q) => q[0])) - x0;
  return pts.map((q) => [mm((q[0] - x0) / largura), mm((q[1] - y0) / largura)]);
};

function naPlanta(s: ProjectStore) {
  return simbolosDePlanta(s.project, s.project.elements.qd as Component, '#000000', 'medium', '#ffffff', 50, conjuntoSimbolosAtivo(s.project));
}

function naLegenda(s: ProjectStore) {
  const item = legendaDaVista(s.project, 'lv_0')[0]!;
  return simboloAtivoParaLegenda(s.project, ID_QUADRO_ELETRICO, conjuntoSimbolosAtivo(s.project), item.variante)!;
}

function conferir(s: ProjectStore, vertices: number): void {
  const planta = naPlanta(s).fills.filter((f) => f.color === '#000000').map((f) => f.polygons[0]![0]!.map((q) => [q.x, q.y] as const));
  const legenda = naLegenda(s).primitivos.flatMap((q) => (q.tipo === 'mascara' && q.preenchimento ? [q.pontos] : []));
  expect(planta).toHaveLength(1);
  expect(legenda).toHaveLength(1);
  expect(planta[0]).toHaveLength(vertices);
  // Os mesmos vértices; a planta e a legenda podem percorrê-los em ordens diferentes.
  expect(forma(planta[0]!).sort()).toEqual(forma(legenda[0]!).sort());
}

describe('símbolo do quadro: planta igual à legenda', () => {
  for (const montagem of ['embutir', 'sobrepor'] as const) {
    it(`${montagem}: distribuição cheia, geral meio cheio, trocando no mesmo projeto`, () => {
      const s = criar(montagem);
      conferir(s, 4);
      s.exec({ type: 'setUsoQuadroEletrico', id: 'qd', uso: 'geral' });
      conferir(s, 3);
      s.undo();
      conferir(s, 4);
      s.exec({ type: 'setUsoQuadroEletrico', id: 'qd', uso: 'distribuicao' });
      conferir(s, 4);
    });
  }

  // As duas faces da mesma parede (0° e 180°) e uma parede inclinada.
  for (const graus of [0, 180, 30, 90, 270]) {
    it(`o nome fica centrado no símbolo, além dele e do mesmo lado da parede (${graus}°)`, () => {
      const s = criar('embutir');
      const c = s.project.elements.qd as Component;
      c.rotation = (graus * Math.PI) / 180;
      const planta = naPlanta(s);
      const t = [Math.cos(c.rotation), Math.sin(c.rotation)] as const;
      const aoLongo = (x: number, y: number): number => x * t[0] + y * t[1];
      const paraFora = (x: number, y: number): number => -x * t[1] + y * t[0];
      const pontos = planta.fills.flatMap((f) => f.polygons.flatMap((pl) => pl[0]!));
      const u = pontos.map((q) => aoLongo(q.x, q.y));
      const v = pontos.map((q) => paraFora(q.x, q.y));
      const nome = planta.labels.find((l) => l.text === 'QD1')!;
      expect(nome.center).toBe(true);
      expect(aoLongo(nome.at.x, nome.at.y)).toBeCloseTo((Math.min(...u) + Math.max(...u)) / 2, 2);
      // O símbolo fica de um lado só da parede (v = 0); o nome, do mesmo lado, mais longe e sem tocar nele.
      expect(Math.max(...v)).toBeLessThan(1e-6);
      expect(paraFora(nome.at.x, nome.at.y)).toBeLessThan(Math.min(...v) - 0.05);
      expect(paraFora(nome.at.x, nome.at.y)).toBeGreaterThan(-0.4);
    });
  }
});
