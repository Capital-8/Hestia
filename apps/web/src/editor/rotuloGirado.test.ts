import { beforeEach, describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { ProjectStore, createEmptyProject, emptyTitleBlock, isRoom, makeRoom, makeWall, type Project, type Room, type Sheet, type SheetViewport } from '@hestia/model';
import { buildSheetDrawList, rotulosDosAmbientesNoNivel } from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { editor } from './controller.ts';
import { DEFAULT_OPTIONS, useUi } from './state.ts';
import { planDxf } from './dxfExport.ts';
import { sheetDxf } from './dxfSheet.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });

function banheiro(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('pt'));
  const corners = [P(0, 0), P(1.2, 0), P(1.2, 4), P(0, 4)];
  corners.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: corners[(i + 1) % 4]!, locationLine: 'finishInterior' }) }));
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Banheiro Suíte', number: '101', point: P(0.6, 2), labelFields: ['name', 'area'] }) });
  return s;
}

function comPrancha(p: Project): Project {
  const vp: SheetViewport = { id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 50 };
  const sheet: Sheet = {
    id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
    titleBlock: { ...emptyTitleBlock(), project: 'Casa', client: '', author: '', date: '2026-12-23', revision: 'R0' }, viewports: [vp],
  };
  return { ...p, sheets: [sheet] };
}

interface TextoDxf { layer: string; text: string; rotation: number; x: number; y: number }

function textosDoDxf(dxf: string): TextoDxf[] {
  const lines = dxf.split('\r\n');
  const out: TextoDxf[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== 'TEXT' || lines[i - 1] !== '0') continue;
    let layer = '';
    let text = '';
    let rotation = 0;
    let x = 0;
    let y = 0;
    for (let j = i + 1; j + 1 < lines.length && lines[j] !== '0'; j += 2) {
      const code = lines[j];
      const val = lines[j + 1]!;
      if (code === '8') layer = val;
      else if (code === '1') text = val;
      else if (code === '50') rotation = Number(val);
      else if (code === '10') x = Number(val);
      else if (code === '20') y = Number(val);
    }
    out.push({ layer, text, rotation, x, y });
  }
  return out;
}

describe('rótulo girado na exportação (DXF da planta, prancha e PDF)', () => {
  it('DXF da planta: o rótulo do banheiro estreito sai no mesmo ponto e girado 90°, com o texto completo', () => {
    const p = banheiro().project;
    const colocacao = rotulosDosAmbientesNoNivel(p, 'lv_0', 50, 'pt').get('r1')!;
    expect(colocacao.rotation).toBe(90);
    expect(colocacao.at.x).toBeCloseTo(0.6, 9);
    expect(colocacao.at.y).toBeCloseTo(2, 9);
    const texts = textosDoDxf(planDxf(p, 'lv_0', true, undefined, 'pt')).filter((t) => t.layer === 'AMBIENTES_TEXTO');
    expect(texts).toHaveLength(1);
    expect(texts[0]!.text).toContain('Banheiro Su');
    expect(texts[0]!.rotation).toBeCloseTo(90, 9);
    expect(texts[0]!.x).toBeCloseTo(0.6, 9);
    expect(texts[0]!.y).toBeCloseTo(2, 9);
  });

  it('prancha em DXF e PDF: as duas linhas saem giradas 90° no mesmo sentido da tela', () => {
    const p = comPrancha(banheiro().project);
    const list = buildSheetDrawList(p, 'sh1', 'pt')!;
    const g = list.groups[0]!;
    const nome = g.texts.find((t) => t.text === 'Banheiro Suíte')!;
    const area = g.texts.find((t) => /m²/.test(t.text))!;
    expect(nome.rotation).toBe(90);
    expect(area.rotation).toBe(90);
    expect(nome.at.y).toBeCloseTo(area.at.y, 9);
    expect(nome.at.x).toBeLessThan(area.at.x);
    // DXF da prancha: os dois TEXT do ambiente saem com rotação 90 (anti-horário, como no papel).
    const dxf = sheetDxf(p, 'sh1', { units: 'm', lang: 'pt' });
    const rot90 = textosDoDxf(dxf).filter((t) => (t.text.startsWith('Banheiro') || t.text.includes('m\\U+00B2')) && Math.abs(t.rotation - 90) < 1e-6);
    expect(rot90).toHaveLength(2);
    // PDF: rotação +90° (anti-horário no papel, y para cima) na matriz do texto: cos 0, sen 1 → [0 1 -1 0].
    const bytes = exportSheetsPdf([list], p.name, 'pt');
    let pdf = '';
    for (const b of bytes) pdf += String.fromCharCode(b);
    expect(pdf.match(/0\.000 1\.000 -1\.000 0\.000 [0-9.]+ [0-9.]+ Tm/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});

const info = (x: number, y: number) => ({ raw: P(x, y), shift: false, ctrl: false, alt: false });
const sala = (): Room => {
  const r = editor.project.elements.r1;
  if (!isRoom(r)) throw new Error('ambiente r1 ausente');
  return r;
};

describe('seleção e arraste do rótulo girado', () => {
  beforeEach(() => { useUi.setState({ options: DEFAULT_OPTIONS }); });
  it('clicar dentro da caixa girada (fora da caixa sem giro) pega o rótulo e arrasta mantendo o giro', () => {
    const s = banheiro();
    editor.load(s.project, 'rotulo-girado.hestia.json');
    useUi.setState({ view: 'plan', levelId: 'lv_0', planKind: 'floor', areaPlanId: null, selection: [], hover: null, options: DEFAULT_OPTIONS });
    editor.setTool('select');
    // Caixa girada do nome: y de 2,0 a ~3,1; a caixa sem giro ficaria em torno de y=2,0 ± 0,2.
    const p0 = info(0.6, 2.8);
    editor.pointer('down', p0);
    editor.pointer('drag', info(0.7, 2.9));
    expect(useUi.getState().tagDrag).not.toBeNull();
    editor.pointer('up', info(0.7, 2.9));
    expect(sala().labelPosition!.x).toBeCloseTo(0.7, 9);
    expect(sala().labelPosition!.y).toBeCloseTo(2.1, 9);
    expect(sala().labelRotation).toBe(90);
  });
});
