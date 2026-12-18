import { applyCommand as aplicar, BIBLIOTECA_MEP, createEmptyProject, criarConjuntoSimbolos, type Component, type Project, type SheetViewport } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';

const TOMADA = 'fam_tomada_2p_t';

function projetoCom(ids: string[]): Project {
  const p = createEmptyProject('t');
  for (const id of ids) {
    const f = BIBLIOTECA_MEP.find((x) => x.id === id);
    if (!f) throw new Error(`família ausente: ${id}`);
    aplicar(p, { type: 'upsertFamily', family: structuredClone(f) });
  }
  return p;
}

function componente(p: Project, id: string, familyId: string, x = 0, y = 0): Component {
  const c = { id, kind: 'component', familyId, typeId: null, levelId: p.levels[0]!.id, order: 1, x, y, z: 0, rotation: 0, mirrored: false, mark: id } as Component;
  p.elements[id] = c;
  return c;
}

function viewport(p: Project, view: Parameters<typeof mepSheetSizeMm>[1]): SheetViewport {
  return { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view)!, scale: 100 };
}

describe('legenda com conjunto de símbolos ativo', () => {
  it('desenha o desenho do conjunto no lugar da sigla da legenda', () => {
    const p = projetoCom([TOMADA]);
    componente(p, 't1', TOMADA, 1, 1);
    const view = { kind: 'mepLegend' as const, levelId: 'lv_0' };
    const vp = viewport(p, view);
    const semConjunto = mepSheetPartsOf(p, vp, view);
    // Sem conjunto do escritório, a legenda já desenha o símbolo da família no lugar da sigla.
    expect(semConjunto.texts.map((t) => t.text)).not.toContain('TOM');

    const conjunto = {
      ...criarConjuntoSimbolos('c1', 'Escritório'),
      desenhos: {
        [TOMADA]: { id: 'desenho_tomada', nome: 'Tomada', vistas: ['planta' as const], plano: 'xy' as const, primitivos: [{ tipo: 'linha' as const, de: [-5, 0] as [number, number], ate: [5, 0] as [number, number] }] },
      },
    };
    p.conjuntosSimbolos = [conjunto];
    p.settings.conjuntoSimbolosId = conjunto.id;
    const comConjunto = mepSheetPartsOf(p, vp, view);
    const textos = comConjunto.texts.map((t) => t.text);
    expect(textos).not.toContain('TOM');
    expect(textos).toContain('Tomada baixa (0,30 m)');
    // A caixa da legenda continua; o desenho do conjunto troca o caminho do símbolo da família.
    expect(comConjunto.paths.length).toBeGreaterThan(3);
    expect(JSON.stringify(comConjunto.paths)).not.toBe(JSON.stringify(semConjunto.paths));
  });

  it('sem componente da família, nada muda e o título continua', () => {
    const p = createEmptyProject('vazio');
    const view = { kind: 'mepLegend' as const };
    const vp = viewport(p, view);
    expect(mepSheetPartsOf(p, vp, view).texts.map((t) => t.text)).toContain('Sem itens');
  });
});
