import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computeSection, definirGerenciadorDoKernel } from '@hestia/engine';
import { createEmptyProject, makeWall, type Project, type Wall } from '@hestia/model';
import { gerenciadorFalso } from '../../../geom/src/kernel/v2/falso.ts';
import { SectionFrame, type SectionFrameInput } from '../section/frame.ts';
import { LIGHT } from '../plan/types.ts';
import { cachedViewportParts, computeSectionCached, sheetCacheStats } from './partsCache.ts';
import type { ViewportParts } from './types.ts';

const pronto = gerenciadorFalso().ger;
function espionarPronto(ligado: boolean): void {
  definirGerenciadorDoKernel(ligado ? pronto : null);
}

function projeto(): Project {
  const p = createEmptyProject();
  const w = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } });
  p.elements[w.id] = { ...w, order: 1 } as Wall;
  p.nextOrder = 2;
  return p;
}

const linha = { a: { x: 2, y: -1 }, b: { x: 2, y: 2 }, depth: 3 };
const vista = { id: 'v1', view: { kind: 'section' as const, sectionId: 'sv' }, at: { x: 0, y: 0 }, size: { w: 100, h: 80 }, scale: 100 };
const vazio: ViewportParts = { fills: [], paths: [], texts: [] };
const cheio: ViewportParts = { fills: [], paths: [{ pts: [{ x: 0, y: 0 }, { x: 1, y: 1 }], closed: false, widthMm: 0.2, color: '#000' }], texts: [] };

beforeEach(() => {
  sheetCacheStats.clear();
  definirGerenciadorDoKernel(null);
});
afterEach(() => definirGerenciadorDoKernel(null));

describe('caches do desenho/corte quando o kernel fica pronto depois', () => {
  it('corte vazio com o kernel pendente não fica em cache e é recalculado depois de pronto', () => {
    const p = createEmptyProject();
    espionarPronto(false);
    const a = computeSectionCached(p, linha);
    expect(a.cut).toHaveLength(0);
    expect(sheetCacheStats.sections().size).toBe(0); // vazio pendente não entra
    espionarPronto(true);
    const b = computeSectionCached(p, linha);
    expect(b).toEqual(computeSection(p, linha));
    expect(sheetCacheStats.sections()).toMatchObject({ misses: 2, size: 1 });
  });

  it('corte já calculado é refeito quando a prontidão do kernel muda (assinatura do cache acompanha)', () => {
    const p = projeto();
    espionarPronto(false);
    computeSectionCached(p, linha);
    expect(sheetCacheStats.sections().misses).toBe(1);
    espionarPronto(true);
    computeSectionCached(p, linha);
    expect(sheetCacheStats.sections().misses).toBe(2);
    computeSectionCached(p, linha);
    expect(sheetCacheStats.sections()).toMatchObject({ hits: 1, misses: 2 });
  });

  it('desenho vazio da vista com o kernel pendente não fica em cache e é refeito quando ele fica pronto', () => {
    const p = projeto();
    let chamadas = 0;
    espionarPronto(false);
    const r1 = cachedViewportParts(p, vista, 'pt', () => {
      chamadas++;
      return chamadas === 1 ? vazio : cheio;
    });
    expect(r1.parts).toBe(vazio);
    expect(chamadas).toBe(1);
    expect(sheetCacheStats.parts().size).toBe(0); // vazio pendente não guarda
    espionarPronto(true);
    const r2 = cachedViewportParts(p, vista, 'pt', () => {
      chamadas++;
      return cheio;
    });
    expect(r2.parts).toBe(cheio);
    expect(chamadas).toBe(2);
    expect(sheetCacheStats.parts().size).toBe(1);
  });

  it('o quadro do corte refaz a lista quando a prontidão do kernel muda, sem mudar a seção', () => {    const p = projeto();
    const section = computeSection(p, linha);
    const input: SectionFrameInput = { project: p, version: 1, sectionId: 'sv', section, theme: LIGHT, dark: false, showGrid: false };
    const v = { cx: 2, cy: 1, zoom: 60, width: 300, height: 200 };
    const frame = new SectionFrame();
    espionarPronto(false);
    const a = frame.drawList(input, v, true);
    expect(frame.stats()).toMatchObject({ builds: 1, reuses: 0 });
    espionarPronto(true);
    const b = frame.drawList(input, v, true);
    expect(b).not.toBe(a);
    expect(frame.stats()).toMatchObject({ builds: 2, reuses: 0 });
  });
});
