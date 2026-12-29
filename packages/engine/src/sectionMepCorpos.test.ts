import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca } from '@hestia/model';
import { computeSection } from './section.ts';
import { corposNoCorte } from './componentes/cortarCorpos.ts';
import { posicionarConexao } from './componentes/posicaoConexao.ts';
import { trechoDeTubo } from './componentes/orientarSegmento.ts';

/**
 * Verificação prévia P5a (ficha M20): confere se tubos e conexões MEP aparecem em corte e elevação
 * via `computeSection` e `corposNoCorte` (corpos geométricos cortados pelo plano ou projetados além dele).
 */
describe('P5a — corpos MEP em corte e elevação', () => {
  it('tubo e conexão aparecem em corposNoCorte no corte (cut) e na elevação além do plano (beyond)', () => {
    const p = createEmptyProject('p5a');
    const fTubo = familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte')!;
    const fJoe = familiaDaBiblioteca('fam_pvc_esgoto_joelho90')!;
    p.componentFamilies = { [fTubo.id]: structuredClone(fTubo), [fJoe.id]: structuredClone(fJoe) };
    const lv = p.levels[0]!.id;

    const t1 = trechoDeTubo([0, 2, 0.5], [2, 2, 0.5], fTubo, 100, { id: 't1', levelId: lv })!;
    const t2 = trechoDeTubo([2, 2, 0.5], [2, 4, 0.5], fTubo, 100, { id: 't2', levelId: lv })!;
    const pos = posicionarConexao(fJoe, [2, 2, 0.5], {
      tipo: 'curva90',
      familiaId: fJoe.id,
      direcoes: [[-1, 0, 0], [0, 1, 0]],
      diametros: [100, 100],
    })!;
    p.elements[t1.id] = { ...t1, order: 1 };
    p.elements[t2.id] = { ...t2, order: 2 };
    p.elements.j1 = {
      id: 'j1',
      kind: 'component',
      familyId: fJoe.id,
      typeId: pos.typeId ?? null,
      levelId: lv,
      order: 3,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      inclinacao: pos.inclinacao,
      mirrored: false,
      values: pos.values,
      mark: '',
    };

    // Plano de corte atravessando o tubo vertical/longitudinal t2 (y = 3, olhando para +Y).
    const secCorte = computeSection(p, { a: { x: 0, y: 3 }, b: { x: 5, y: 3 }, depth: 2 });
    expect(secCorte.cut).toEqual([]);
    const corposCorte = corposNoCorte(p, { a: { x: 0, y: 3 }, b: { x: 5, y: 3 }, depth: 2 });
    expect(corposCorte.cut.some((c) => c.componentId === 't2')).toBe(true);

    // Plano de elevação na frente do tubo t1 e do joelho j1 (y = 0, olhando para +Y com depth = 5).
    const corposElev = corposNoCorte(p, { a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, depth: 5 });
    expect(corposElev.beyond.some((b) => b.componentId === 't1')).toBe(true);
    expect(corposElev.beyond.some((b) => b.componentId === 'j1')).toBe(true);
  });

  // Além do plano, o corpo sai na mesma coordenada t do resto do corte: a distância ao começo da linha, não a posição no mundo.
  it.each([
    ['linha começando antes da origem', { x: -3, y: 0 }, { x: 5, y: 0 }, 3, 5],
    ['linha começando depois da origem', { x: 1, y: 0 }, { x: 5, y: 0 }, 0, 1],
    ['linha no sentido contrário', { x: 5, y: 6 }, { x: -1, y: 6 }, 3, 5],
  ])('o corpo além do plano acompanha o começo da linha: %s', (_nome, a, b, t0, t1) => {
    const p = createEmptyProject('p5a-t');
    const f = familiaDaBiblioteca('fam_pvc_esgoto_tubo_corte')!;
    p.componentFamilies = { [f.id]: structuredClone(f) };
    p.elements.t1 = { ...trechoDeTubo([0, 2, 0.5], [2, 2, 0.5], f, 100, { id: 't1', levelId: p.levels[0]!.id })!, order: 1 };
    const xs = corposNoCorte(p, { a, b, depth: 5 }).beyond.flatMap((c) => c.polygons.flat(2).map((q) => q.x));
    expect(Math.min(...xs)).toBeCloseTo(t0, 2);
    expect(Math.max(...xs)).toBeCloseTo(t1, 2);
  });
});
