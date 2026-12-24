import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  conjuntoSimbolosAtivo,
  createEmptyProject,
  emptyTitleBlock,
  familiaDaBiblioteca,
  type Component,
  type Familia,
  type Id,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { levelBox } from '../plan/build.ts';
import { simbolosDePlanta } from '../plan/planComponentsSimbolos.ts';
import { LIGHT } from '../plan/types.ts';
import { toPaper, viewMappingOf } from './convert.ts';
import type { ViewportParts } from './types.ts';
import { planPartsOf } from './viewports.ts';

const LV = 'lv_0';

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente na biblioteca: ${id}`);
  return structuredClone(f);
};

interface Item {
  id: Id;
  familia: Familia;
  x: number;
  y: number;
}

const itensDe = (ids: readonly string[]): Item[] =>
  ids.map((id, i) => ({ id: `c_${id}`, familia: familia(id), x: 0.5 + i * 2.1, y: 1.2 }));

const vp = (id = 'vp_arq'): SheetViewport => ({
  id,
  view: { kind: 'plan', levelId: LV },
  at: { x: 20, y: 20 },
  size: { w: 200, h: 150 },
  scale: 50,
});

function prancha(viewports: SheetViewport[], discipline: string): Sheet {
  return {
    id: 'sh1',
    number: 'A-101',
    name: 'Plantas de arquitetura',
    size: 'A3',
    orientation: 'landscape',
    margin: 10,
    titleBlock: emptyTitleBlock(),
    discipline,
    viewports,
  };
}

function projeto(itens: readonly Item[], discipline: string, disciplinaDoNivel?: string): Project {
  const s = new ProjectStore(createEmptyProject('arq-loucas-simbolos'));
  for (const it of itens) s.exec({ type: 'upsertFamily', family: structuredClone(it.familia) });
  itens.forEach((it, i) => {
    const c: Component = {
      id: it.id,
      kind: 'component',
      familyId: it.familia.id,
      typeId: null,
      levelId: LV,
      order: i + 1,
      x: it.x,
      y: it.y,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: it.id,
    };
    s.exec({ type: 'addComponent', component: c });
  });
  const p = s.project;
  return {
    ...p,
    levels: p.levels.map((l) => (l.id === LV && disciplinaDoNivel !== undefined ? { ...l, discipline: disciplinaDoNivel } : l)),
    sheets: [prancha([vp()], discipline)],
  };
}

const centroDoNivel = (p: Project) => {
  const b = levelBox(p, LV);
  return b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : { x: 0, y: 0 };
};

/** Traço do símbolo de planta da família, já na folha (mm de papel), com o mesmo esquema de `planPartsOf`. */
function tracosDoSimboloNaFolha(p: Project, e: Component, v: SheetViewport): Array<{ pts: Array<{ x: number; y: number }>; closed: boolean }> {
  const simb = simbolosDePlanta(p, e, LIGHT.inkSoft, 'medium', LIGHT.bg, v.scale, conjuntoSimbolosAtivo(p));
  const m = viewMappingOf(v, centroDoNivel(p));
  const to = toPaper(v, m);
  return simb.strokes.map((s) => ({ pts: s.pts.map(to), closed: s.closed }));
}

function contemTraco(parts: ViewportParts, esperado: { pts: Array<{ x: number; y: number }>; closed: boolean }): boolean {
  return parts.paths.some((path) => {
    if (path.closed !== esperado.closed || path.pts.length !== esperado.pts.length) return false;
    return path.pts.every((q, i) => {
      const r = esperado.pts[i]!;
      return Math.abs(q.x - r.x) < 1e-6 && Math.abs(q.y - r.y) < 1e-6;
    });
  });
}

describe('louça com símbolo 2D na prancha de arquitetura', () => {
  // Pontos por traço dos símbolos de planta (literais: máscara/contornos dos três aparelhos).
  const TRACOS_ESPERADOS: Record<string, readonly number[]> = {
    fam_vaso_sanitario: [29, 4, 24, 36, 36],
    fam_banheira_apoio: [66, 66, 36],
    fam_ducha_teto: [4, 4, 36],
  };

  it('vaso, banheira e ducha saem com os traços do símbolo na prancha de arquitetura', () => {
    const ids = Object.keys(TRACOS_ESPERADOS);
    const p = projeto(itensDe(ids), 'Arquitetura');
    const parts = planPartsOf(p, LV, vp(), 'pt');
    for (const id of ids) {
      const e = p.elements[`c_${id}`] as Component;
      const tracos = tracosDoSimboloNaFolha(p, e, vp());
      expect(tracos.map((t) => t.pts.length), id).toEqual(TRACOS_ESPERADOS[id]);
      for (const traco of tracos) expect(contemTraco(parts, traco), `${id}: traço do símbolo ausente`).toBe(true);
    }
  });

  it('a planta hidráulica continua com os mesmos símbolos (o ajuste é só da arquitetura)', () => {
    const ids = Object.keys(TRACOS_ESPERADOS);
    const p = projeto(itensDe(ids), 'Hidrossanitário', 'hidrossanitario');
    const parts = planPartsOf(p, LV, vp(), 'pt');
    for (const id of ids) {
      const e = p.elements[`c_${id}`] as Component;
      const tracos = tracosDoSimboloNaFolha(p, e, vp());
      expect(tracos.map((t) => t.pts.length), id).toEqual(TRACOS_ESPERADOS[id]);
      for (const traco of tracos) expect(contemTraco(parts, traco), `${id}: símbolo mudou na hidráulica`).toBe(true);
    }
  });
});
