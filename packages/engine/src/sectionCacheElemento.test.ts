import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, makeSlab, type Component, type Project } from '@hestia/model';
import { sectionOfComponents } from './sectionComponents.ts';
import { computeSection } from './section.ts';
import { classificarAnelNaFaixa, limparCacheSecaoElementos } from './sectionCacheElemento.ts';

/* Os caches do corte por elemento têm de dar o mesmo resultado do cálculo a frio depois de uma edição. */

const FAMILIA = 'fam_churrasqueira_bancada';
const LINHA = { a: { x: -2, y: 1 }, b: { x: 6, y: 1 }, depth: 5 };

/** Chaminé presa ao nível de cima: a altura dela depende da cota de um nível que não é o seu. */
function projeto(): Project {
  const p = createEmptyProject('corte-cache');
  p.componentFamilies = { [FAMILIA]: structuredClone(familiaDaBiblioteca(FAMILIA)!) };
  const ch: Component = {
    id: 'ch', kind: 'component', familyId: FAMILIA, typeId: null, levelId: 'lv_0', order: 1,
    x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: 'CH', topLevelId: 'lv_1',
  };
  p.elements.ch = ch;
  return p;
}

describe('cache do corte por elemento', () => {
  it('mudar a cota do nível de topo refaz o componente preso a ele', () => {
    const p = projeto();
    const antes = sectionOfComponents(p, 'lv_0', LINHA);
    const q: Project = { ...p, levels: p.levels.map((l) => (l.id === 'lv_1' ? { ...l, elevation: l.elevation + 1 } : l)) };
    const quente = sectionOfComponents(q, 'lv_0', LINHA);
    limparCacheSecaoElementos();
    const frio = sectionOfComponents(q, 'lv_0', LINHA);
    expect(frio.zMax).toBeGreaterThan(antes.zMax + 0.5);
    expect(quente).toEqual(frio);
  });

  it('piso em duas partes, todo além do corte, não vira um retângulo só', () => {
    const p = createEmptyProject('corte-piso');
    const boundary = [{ x: 0, y: 2 }, { x: 8, y: 2 }, { x: 8, y: 4 }, { x: 0, y: 4 }];
    const hole = [{ x: 3, y: 1.999 }, { x: 5, y: 1.999 }, { x: 5, y: 4.001 }, { x: 3, y: 4.001 }];
    p.elements.lj = { ...makeSlab({ id: 'lj', typeId: 'ls_mac15', levelId: 'lv_1', boundary, holes: [hole] }), order: 1 };
    const s = computeSection(p, { a: { x: -1, y: 0 }, b: { x: 9, y: 0 }, depth: 6 });
    const larguras = s.beyond.filter((b) => b.slabId === 'lj').flatMap((b) => b.polygons.map((pg) => {
      const xs = pg[0]!.map((v) => v.x);
      return Math.max(...xs) - Math.min(...xs);
    }));
    expect(larguras.length).toBeGreaterThan(0);
    expect(Math.max(...larguras)).toBeLessThan(5);
  });

  it('o atalho "dentro" dá a mesma profundidade do recorte booleano (grade de 1e-7 m)', () => {
    // 3.1 - (-5.8) = 8.899999999999999 em ponto flutuante; o recorte devolve 8.9 e a oclusão desempata por igualdade.
    const anel = [{ x: 1, y: 3.1 }, { x: 2, y: 3.1 }, { x: 2, y: 4 }, { x: 1, y: 4 }];
    const c = classificarAnelNaFaixa(anel, { x: 0, y: -5.8 }, { x: 1, y: 0 }, { x: 0, y: 1 }, 10, 20);
    expect(c.classe).toBe('dentro');
    expect(c.wMin).toBe(Math.round((3.1 + 5.8) * 1e7) / 1e7);
  });
});
