import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { ProjectStore, createEmptyProject, emptyTitleBlock, makeRoom, makeWall, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import { createCapturePort, type CaptureCanvas } from './capture.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });

function banheiro(): Project {
  const s = new ProjectStore(createEmptyProject('pt'));
  const corners = [P(0, 0), P(1.2, 0), P(1.2, 4), P(0, 4)];
  corners.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: corners[(i + 1) % 4]!, locationLine: 'finishInterior' }) }));
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Banheiro Suíte', number: '101', point: P(0.6, 2), labelFields: ['name', 'area'] }) });
  return s.project;
}


function comPrancha(p: Project): Project {
  const vp: SheetViewport = { id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 50 };
  const sheet: Sheet = {
    id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
    titleBlock: { ...emptyTitleBlock(), project: 'Casa', client: '', author: '', date: '2026-12-23', revision: 'R0' }, viewports: [vp],
  };
  return { ...p, sheets: [sheet] };
}

interface Op { nome: string; args: unknown[] }

function canvasDeTeste(): { canvas: CaptureCanvas; ops: Op[] } {
  const ops: Op[] = [];
  const registrar = (nome: string) => (...args: unknown[]): void => { ops.push({ nome, args }); };
  const ctx: Record<string, unknown> = {
    fillStyle: '', strokeStyle: '', lineWidth: 0, lineJoin: '', lineCap: '', globalAlpha: 1,
    font: '', textAlign: '', textBaseline: '',
  };
  for (const nome of [
    'save', 'restore', 'beginPath', 'closePath', 'rect', 'clip', 'moveTo', 'lineTo',
    'fill', 'stroke', 'setLineDash', 'setTransform', 'translate', 'rotate', 'fillRect', 'fillText',
  ]) ctx[nome] = registrar(nome);
  const canvas: CaptureCanvas = {
    width: 0, height: 0,
    getContext: () => ctx as unknown as CanvasRenderingContext2D,
    toDataURL: () => 'data:image/png;base64,ZmFrZQ==',
  };
  return { canvas, ops };
}

/** Ações desde o último `save` até o `fillText` dado: posição (`translate`), giro (`rotate`) e texto. */
function desenhoDoTexto(ops: readonly Op[], contem: string): { tx: number; ty: number; giro: number } {
  const i = ops.findIndex((o) => o.nome === 'fillText' && String(o.args[0]).includes(contem));
  expect(i).toBeGreaterThanOrEqual(0);
  let tx = 0;
  let ty = 0;
  let giro = 0;
  for (let j = i - 1; j >= 0 && ops[j]!.nome !== 'save'; j--) {
    const o = ops[j]!;
    if (o.nome === 'translate') { tx = Number(o.args[0]); ty = Number(o.args[1]); }
    else if (o.nome === 'rotate') giro = Number(o.args[0]);
  }
  return { tx, ty, giro };
}

describe('captura PNG: rótulo de ambiente girado no mesmo sentido da tela', () => {
  it('as duas linhas giram no mesmo sentido anti-horário da tela e ficam lado a lado no cômodo estreito', async () => {
    const { canvas, ops } = canvasDeTeste();
    const port = createCapturePort({ read: banheiro, version: () => 1, createCanvas: () => canvas });
    const r = await port.capture({ kind: 'plan', levelId: 'lv_0', width: 800, height: 600 });
    expect(r.kind).toBe('plan');
    const nome = desenhoDoTexto(ops, 'Banheiro Suíte');
    const area = desenhoDoTexto(ops, 'm²');
    // Canvas gira positivo no sentido horário (y para baixo): anti-horário do modelo é -π/2.
    expect(nome.giro).toBeCloseTo(-Math.PI / 2, 9);
    expect(area.giro).toBeCloseTo(-Math.PI / 2, 9);
    expect(nome.ty).toBeCloseTo(area.ty, 6);
    expect(nome.tx).toBeLessThan(area.tx);
  });

  it('a captura da prancha (PNG) já usa o mesmo sinal e o mesmo apoio da tela', async () => {
    const { canvas, ops } = canvasDeTeste();
    const port = createCapturePort({ read: () => comPrancha(banheiro()), version: () => 1, createCanvas: () => canvas });
    const r = await port.capture({ kind: 'sheet', sheetId: 'sh1', width: 900, height: 600 });
    expect(r.kind).toBe('sheet');
    const nome = desenhoDoTexto(ops, 'Banheiro Suíte');
    const area = desenhoDoTexto(ops, 'm²');
    expect(nome.giro).toBeCloseTo(-Math.PI / 2, 9);
    expect(area.giro).toBeCloseTo(-Math.PI / 2, 9);
    expect(nome.ty).toBeCloseTo(area.ty, 6);
    expect(nome.tx).toBeLessThan(area.tx);
  });
});
