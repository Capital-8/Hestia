import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, type Project } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { panBy, zoomAt } from '../viewport.ts';
import { PlanScene } from './gpuPlan.ts';
import { PlanFrame, planFrameUpdateOf } from './planFrame.ts';
import type { PlanOps } from './types.ts';
import { estadoDe, type Cenario } from './cenariosZoom.ts';

/*
 * Pan e zoom estáveis: a escala em X e em Y é a mesma em todo quadro (sem achatar, nem ao redimensionar no meio do zoom),
 * pan/zoom só mexem na câmera (sem refazer geometria) e o custo por quadro numa planta grande fica pequeno.
 */

/** Projeto sintético com `n` paredes em grade (segmentos de 3 m soltos a cada 4 m × 3 m), todas no pavimento térreo. */
function projetoGrande(n: number): Project {
  const base = createEmptyProject('Grande');
  const elements = { ...base.elements };
  const colunas = Math.ceil(Math.sqrt(n * 1.5));
  for (let i = 0; i < n; i++) {
    const x = (i % colunas) * 4;
    const y = Math.floor(i / colunas) * 3;
    const w = makeWall({ id: `w${i}`, typeId: i % 2 ? 'wt_alv14' : 'wt_ext19', levelId: 'lv_0', a: { x, y }, b: { x: x + 3, y } });
    elements[w.id] = { ...w, order: i };
  }
  return { ...base, elements };
}

/**
 * Geometria sintética de `n` paredes (preenchimento e contorno cada) com rótulos: a construção real da planta é superlinear
 * e fora do caminho de pan/zoom; aqui interessa o custo do quadro com a cena grande já montada.
 */
function opsSinteticas(n: number): PlanOps {
  const colunas = Math.ceil(Math.sqrt(n * 1.5));
  const fills: PlanOps['fills'] = [];
  const strokes: PlanOps['strokes'] = [];
  const labels: PlanOps['labels'] = [];
  for (let i = 0; i < n; i++) {
    const x = (i % colunas) * 4;
    const y = Math.floor(i / colunas) * 3;
    const poly = [[{ x, y }, { x: x + 3, y }, { x: x + 3, y: y + 0.2 }, { x, y: y + 0.2 }]];
    fills.push({ polygons: [poly], color: '#888', alpha: 1 });
    strokes.push({ pts: poly[0]!, closed: true, widthPx: 1, color: '#000', alpha: 1 });
    if (i % 10 === 0) labels.push({ at: { x, y }, text: `P${i}`, tone: 'soft', fontPx: 12, papel: { fontMm: 2.5, escala: 100 } });
  }
  return { fills, strokes, labels };
}

/** As demais camadas (guarda-corpo, massa, hover e viva) ficam vazias: o foco é o quadro de pan/zoom com a geometria grande. */
const VAZIO: PlanOps = { fills: [], strokes: [], labels: [] };
function semCamadasPesadas(u: ReturnType<typeof planFrameUpdateOf>): Partial<ReturnType<typeof planFrameUpdateOf>> {
  return { guarda: () => VAZIO, massa: () => VAZIO, hover: () => VAZIO, live: () => VAZIO, overlay: () => VAZIO, guardaKey: u.guardaKey, massaKey: u.massaKey };
}

const cenarioDe = (project: Project): Cenario => ({ nome: 'grande', project, levelId: 'lv_0' });

const vista = (w: number, h: number, zoom = 60): Viewport => ({ cx: 20, cy: 15, zoom, width: w, height: h });

/** Escala em pixels por metro que a câmera ortográfica impõe a cada eixo, dado o tamanho (px) do buffer. */
function escalas(scene: PlanScene, w: number, h: number): { x: number; y: number } {
  const c = scene.camera;
  return { x: w / (c.right - c.left), y: h / (c.top - c.bottom) };
}

describe('proporção da câmera da planta', () => {
  it('escala X == escala Y == zoom em todo quadro de uma sequência de zoom, pan e redimensionamento', () => {
    const scene = new PlanScene();
    let v = vista(1000, 700);
    const tamanhos: Array<[number, number]> = [[1000, 700], [1000, 700], [1013, 700], [1013, 731], [640, 480], [1920, 1080], [1920, 1081], [333, 999]];
    let quadros = 0;
    for (let i = 0; i < 400; i++) {
      // Roda do mouse, arrasto e (de vez em quando) redimensionamento: tudo no mesmo quadro, como o ResizeObserver entrega.
      const [w, h] = tamanhos[Math.floor(i / 50)]!;
      v = { ...v, width: w, height: h };
      v = zoomAt(v, { x: (i * 37) % w, y: (i * 91) % h }, i % 3 === 0 ? 1.07 : 1 / 1.05);
      v = panBy(v, (i % 7) - 3, (i % 5) - 2);
      scene.setViewport(v);
      const e = escalas(scene, v.width, v.height);
      expect(Math.abs(e.x / e.y - 1)).toBeLessThan(1e-9);
      expect(Math.abs(e.x / v.zoom - 1)).toBeLessThan(1e-9);
      quadros++;
    }
    expect(quadros).toBe(400);
    scene.dispose();
  });

  it('redimensionar sem mexer no zoom mantém a escala e o centro; só o enquadramento cresce', () => {
    const scene = new PlanScene();
    scene.setViewport(vista(800, 600, 50));
    scene.setViewport(vista(1200, 600, 50));
    const e = escalas(scene, 1200, 600);
    expect(e.x).toBeCloseTo(50, 9);
    expect(e.y).toBeCloseTo(50, 9);
    expect(scene.camera.position.x).toBe(20);
    expect(scene.camera.position.y).toBe(15);
    scene.dispose();
  });
});

describe('pan e zoom numa planta grande', () => {
  const c = cenarioDe(projetoGrande(3000));
  const grande = opsSinteticas(3000);

  it('não refazem a geometria nem a sobreposição: só a câmera muda', () => {
    const scene = new PlanScene();
    const frame = new PlanFrame(scene);
    const cont = { g: 0, o: 0 };
    const quadro = (v: Viewport): void => {
      const u = planFrameUpdateOf(estadoDe(c, v));
      frame.update({ ...u, ...semCamadasPesadas(u), geometry: () => { cont.g++; return grande; }, overlay: () => { cont.o++; return { fills: [], strokes: [], labels: [] }; } });
      scene.setViewport(v);
    };
    let v = vista(1000, 700, 60);
    quadro(v);
    expect(cont).toEqual({ g: 1, o: 1 });
    // Zoom dentro do mesmo intervalo de detalhe (zoom 55 a 65) e pan.
    for (let i = 0; i < 40; i++) {
      v = panBy(zoomAt(v, { x: 300, y: 200 }, i % 2 ? 1.003 : 1 / 1.003), 5, -3);
      quadro(v);
    }
    expect(cont).toEqual({ g: 1, o: 1 });
    scene.dispose();
  });

  it('o custo por quadro de pan/zoom fica longe de uma reconstrução (3000 paredes sintéticas)', () => {
    const scene = new PlanScene();
    const frame = new PlanFrame(scene);
    let v = vista(1000, 700, 60);
    const quadro = (): void => {
      const u = planFrameUpdateOf(estadoDe(c, v));
      frame.update({ ...u, ...semCamadasPesadas(u), geometry: () => grande });
      scene.setViewport(v);
    };
    const t0 = performance.now();
    quadro();
    const construcao = performance.now() - t0;
    const tempos: number[] = [];
    for (let i = 0; i < 60; i++) {
      v = panBy(zoomAt(v, { x: 500, y: 350 }, i % 2 ? 1.002 : 1 / 1.002), 3, 2);
      const t = performance.now();
      quadro();
      tempos.push(performance.now() - t);
    }
    tempos.sort((a, b) => a - b);
    const mediana = tempos[Math.floor(tempos.length / 2)]!;
    const p95 = tempos[Math.floor(tempos.length * 0.95)]!;
    console.info(`[panzoom] construção ${construcao.toFixed(1)} ms; quadro de pan/zoom: mediana ${mediana.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms`);
    // Orçamento do quadro (60 fps = 16,7 ms) para a parte de CPU da planta, com folga para máquina lenta de CI.
    expect(mediana).toBeLessThan(8);
    expect(p95).toBeLessThan(16);
    expect(mediana).toBeLessThan(construcao / 4);
    scene.dispose();
  });
});
