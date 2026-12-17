import { CORES_PLACA, createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { buildComponentSolids } from './componentSolids.ts';
import { corDoCorpo } from '../familia/corposVisual.ts';

const placa = (): Familia => structuredClone(familiaDaBiblioteca('fam_inc_placa_saida') as Familia);

function projetoCom(valores: Record<string, string>): { p: Project; c: Component } {
  const p = createEmptyProject('pt');
  const f = placa();
  p.componentFamilies = { [f.id]: f };
  const c: Component = {
    id: 'p1', kind: 'component', familyId: f.id, typeId: null, levelId: p.levels[0]!.id, order: 1, x: 2, y: 3, z: 0, rotation: 0, mirrored: false, mark: 'P1', values: valores,
  };
  p.elements[c.id] = c;
  return { p, c };
}

const hex = (cor: string): number => parseInt(cor.replace('#', ''), 16);

describe('placa de sinalização na cena 3D, prévia e captura', () => {
  it('fotoluminescente: a face aparece com as cores da paleta (verde e claro), não como chapa preta', () => {
    const { p } = projetoCom({ modo: 'texto', texto: 'SAIDA' });
    const lotes = buildComponentSolids(p, p.levels[0]!.id);
    const ids = lotes.map((l) => l.materialId);
    expect(ids).toContain('comp_placa_verde');
    expect(ids).toContain('comp_placa_claro_foto');
    for (const lote of lotes.filter((l) => l.materialId.startsWith('comp_placa_'))) {
      expect(lote.positions.length).toBeGreaterThan(0);
      expect(lote.indices.length % 3).toBe(0);
      expect(lote.category).toBe('plumbingFixture');
    }
  });

  it('iluminada no modo texto: letras e seta vermelhas sobre fundo branco', () => {
    const { p } = projetoCom({ modo: 'texto', tecnologia: 'iluminada', texto: 'SAIDA' });
    const ids = buildComponentSolids(p, p.levels[0]!.id).map((l) => l.materialId);
    expect(ids).toContain('comp_placa_branco');
    expect(ids).toContain('comp_placa_vermelho');
    expect(ids).not.toContain('comp_placa_verde');
  });

  it('face dupla gera mais geometria colorida que a simples e os corpos resolvem a cor do catálogo', () => {
    const simples = resolverComponente(projetoCom({ modo: 'texto', texto: 'SAIDA' }).p, projetoCom({ modo: 'texto', texto: 'SAIDA' }).c);
    const duplo = resolverComponente(projetoCom({ modo: 'texto', face: 'dupla', texto: 'SAIDA' }).p, projetoCom({ modo: 'texto', face: 'dupla', texto: 'SAIDA' }).c);
    expect((duplo.corpos ?? []).length).toBeGreaterThan(0);
    expect((duplo.corpos ?? []).reduce((s, c) => s + (c.forma.tipo === 'malha' ? c.forma.indices.length : 0), 0))
      .toBeGreaterThan((simples.corpos ?? []).reduce((s, c) => s + (c.forma.tipo === 'malha' ? c.forma.indices.length : 0), 0));
    const verde = (duplo.corpos ?? []).find((c) => c.material === 'comp_placa_verde')!;
    expect(corDoCorpo(verde)).toBe(hex(CORES_PLACA.verde));
    const claro = (duplo.corpos ?? []).find((c) => c.material === 'comp_placa_claro_foto')!;
    expect(corDoCorpo(claro)).toBe(hex(CORES_PLACA.claroFotoluminescente));
  });
});
