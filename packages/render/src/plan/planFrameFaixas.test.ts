/** Geometria da planta guardada por faixa de zoom: menos remontagens e exatamente o mesmo desenho. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveLevel } from '@hestia/engine';
import { migrateProject, type Project } from '@hestia/model';
import { larguraEmPx } from './espessura.ts';
import { PlanFrame, planFrameUpdateOf, type PlanFrameUpdate } from './planFrame.ts';
import { LIGHT, type PlanOps } from './types.ts';
import type { Viewport } from '../viewport.ts';

const V: Viewport = { cx: 0, cy: 0, zoom: 50, width: 800, height: 600 };
const CENA = { setSlot: (): void => {}, setBackground: (): void => {} };
const VAZIO = (): PlanOps => ({ fills: [], strokes: [], labels: [] });

describe('faixas de zoom da planta', () => {
  function quadro() {
    const frame = new PlanFrame(CENA as never);
    const feitas: number[] = [];
    const ir = (zoom: number, geometryKey = 'g1'): number => {
      const u: PlanFrameUpdate = {
        v: { ...V, zoom }, theme: LIGHT, gpu: true, showGrid: false, geometryKey, overlayKey: 'o', overlay: VAZIO,
        geometry: () => {
          feitas.push(zoom);
          return { ...VAZIO(), strokes: [{ pts: [{ x: 0, y: 0 }, { x: zoom < 40 ? 1 : zoom < 100 ? 2 : 3, y: 0 }], closed: false, widthPx: 1, color: '#000', alpha: 1 }], limiares: [40, 100] };
        },
      };
      frame.update(u);
      return frame.drawList(LIGHT).strokes[0]!.pts[1]!.x;
    };
    return { frame, feitas, ir };
  }

  it('voltar a uma faixa já montada usa a geometria dela, sem refazer', () => {
    const { feitas, ir } = quadro();
    expect([30, 50, 120, 60, 20, 100, 39.9, 40].map((z) => ir(z))).toEqual([1, 2, 3, 2, 1, 3, 1, 2]);
    expect(feitas).toEqual([30, 50, 120]);
  });

  it('chave nova ou `reset` descartam as faixas guardadas', () => {
    const { frame, feitas, ir } = quadro();
    ir(30); ir(50); ir(50, 'g2'); ir(30, 'g2');
    expect(feitas).toEqual([30, 50, 50, 30]);
    frame.reset();
    ir(50, 'g2');
    expect(feitas).toHaveLength(5);
  });

  it('casa de exemplo: indo e voltando no zoom, a lista é idêntica à montada do zero em cada zoom', () => {
    const p = migrateProject(JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine.hestia.json', import.meta.url), 'utf8'))) as Project;
    const nivel = resolveLevel(p, 'lv_0', new Map());
    const atualizacao = (zoom: number): PlanFrameUpdate => planFrameUpdateOf({
      project: p, version: 1, levelId: 'lv_0', v: { ...V, cx: 15, cy: 10, zoom }, theme: LIGHT, dark: false, gpu: true, showGrid: false, showUnderlay: false,
      showRoofProjection: true, thinLines: false, selection: [], hover: null, preview: [], inference: null, resolve: () => nivel,
    });
    // `widthPx` é a largura no zoom da montagem; quem desenha usa `larguraEmPx`, que com `papel` parte do zoom corrente.
    const desenhado = (f: PlanFrame, zoom: number): string => {
      const l = f.drawList(LIGHT);
      return JSON.stringify({ ...l, strokes: l.strokes.map((t) => ({ ...t, widthPx: larguraEmPx(t, zoom) })) });
    };
    const quente = new PlanFrame(CENA as never);
    const ida = [12, 18, 27, 40, 60, 90, 135, 200];
    for (const z of [...ida, ...ida.slice().reverse(), 33, 75]) {
      quente.update(atualizacao(z));
      const frio = new PlanFrame(CENA as never);
      frio.update(atualizacao(z));
      expect(desenhado(quente, z) === desenhado(frio, z), `zoom ${z}`).toBe(true);
    }
  }, 120_000);
});
