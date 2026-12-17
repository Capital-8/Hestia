import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { pegadaDoComponente } from './instancia.ts';
import { resolverComponente } from './instancia.ts';

const TUBO = 'fam_pvc_esgoto_tubo_corte';

function projeto(): Project {
  const base = createEmptyProject('t');
  return { ...base, componentFamilies: { [TUBO]: familiaDaBiblioteca(TUBO)! } };
}

function tubo(id: string, x: number, y: number): Component {
  return { id, kind: 'component', familyId: TUBO, typeId: null, levelId: 'lv_0', order: 0, x, y, z: 0.5, rotation: 0, mirrored: false, mark: '', values: { DN: 100, L: 1000 } } as Component;
}

const xs = (m: ReturnType<typeof pegadaDoComponente>): number[] => m.flatMap((poly) => poly.flatMap((anel) => anel.map((q) => q.x)));

describe('pegadaDoComponente em cache por instância e resolução', () => {
  it('a segunda chamada devolve a mesma pegada; outra instância (deslocada) tem a sua, deslocada', () => {
    const p = projeto();
    const a = tubo('a', 0, 0);
    const b = tubo('b', 2, 0);
    const pa = pegadaDoComponente(p, a);
    expect(pegadaDoComponente(p, a)).toBe(pa);
    const pb = pegadaDoComponente(p, b);
    expect(pb).not.toBe(pa);
    expect(Math.min(...xs(pb)) - Math.min(...xs(pa))).toBeCloseTo(2, 6);
    expect(resolverComponente(p, a)).toBe(resolverComponente(p, a));
  });

  it('editar a instância (objeto novo) refaz a pegada', () => {
    const p = projeto();
    const a = tubo('a', 0, 0);
    const pa = pegadaDoComponente(p, a);
    const movida = { ...a, x: 5 };
    const pm = pegadaDoComponente(p, movida);
    expect(pm).not.toBe(pa);
    expect(Math.min(...xs(pm)) - Math.min(...xs(pa))).toBeCloseTo(5, 6);
  });
});
