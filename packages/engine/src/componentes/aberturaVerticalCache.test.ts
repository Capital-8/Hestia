import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, makeWall, type Component, type Project, type Wall } from '@hestia/model';
import { projetoComAberturaVertical } from './aberturaVertical.ts';

const parede = (): Wall => ({
  ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }),
  order: 1,
});

/** Conta quantas vezes a varredura do projeto leu o `kind` dos elementos. */
function contarLeituras(elements: Project['elements']): { p: Project; leituras: () => number } {
  const p = createEmptyProject('Cache');
  let n = 0;
  for (const [id, e] of Object.entries(elements)) {
    Object.defineProperty(e, 'kind', {
      get() { n += 1; return (e as unknown as { _kind: string })._kind; },
      enumerable: true,
      configurable: true,
    });
    p.elements[id] = e;
  }
  return { p, leituras: () => n };
}

function elemento<K extends string>(base: Record<string, unknown>, kind: K): Record<string, unknown> {
  return { ...base, _kind: kind, kind };
}

const FAMILIA = 'fam_churrasqueira_bancada';

function chamine(): Component {
  const ch: Component = {
    id: 'ch', kind: 'component', familyId: FAMILIA, typeId: null, levelId: 'lv_0', order: 1,
    x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: 'CH',
  };
  return ch;
}

describe('projetoComAberturaVertical: cache por elementos + famílias', () => {
  it('sem componente com abertura: a segunda consulta não varre os elementos de novo', () => {
    const w = elemento(parede() as unknown as Record<string, unknown>, 'wall');
    const { p, leituras } = contarLeituras({ w: w as unknown as Wall });
    expect(projetoComAberturaVertical(p)).toBe(false);
    const primeira = leituras();
    expect(primeira).toBeGreaterThan(0);
    expect(projetoComAberturaVertical(p)).toBe(false);
    expect(leituras()).toBe(primeira);
  });

  it('com a chaminé de abertura vertical: devolve true e também reaproveita a consulta', () => {
    const p = createEmptyProject('Cache');
    const fam = familiaDaBiblioteca(FAMILIA)!;
    p.componentFamilies = { [FAMILIA]: structuredClone(fam) };
    const c = chamine();
    let n = 0;
    Object.defineProperty(c, 'kind', {
      get() { n += 1; return 'component'; },
      enumerable: true,
      configurable: true,
    });
    p.elements.ch = c;
    expect(projetoComAberturaVertical(p)).toBe(true);
    const primeira = n;
    expect(primeira).toBeGreaterThan(0);
    expect(projetoComAberturaVertical(p)).toBe(true);
    expect(n).toBe(primeira);
  });

  it('trocar a biblioteca de famílias (mesmos elementos) invalida o cache', () => {
    const p = createEmptyProject('Cache');
    const fam = familiaDaBiblioteca(FAMILIA)!;
    p.componentFamilies = { [FAMILIA]: structuredClone(fam) };
    const c = chamine();
    p.elements.ch = c;
    expect(projetoComAberturaVertical(p)).toBe(true);
    const semAbertura = structuredClone(fam);
    delete semAbertura.aberturaVertical;
    const p2: Project = { ...p, componentFamilies: { [FAMILIA]: semAbertura } };
    expect(p2.elements).toBe(p.elements);
    expect(projetoComAberturaVertical(p2)).toBe(false);
  });
});
