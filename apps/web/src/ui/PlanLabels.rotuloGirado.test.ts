import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { ProjectStore, createEmptyProject, makeRoom, makeWall } from '@hestia/model';
import { LIGHT, defaultPaint, resolverRotulos, roomOps } from '@hestia/render';
import { classeDaAncoraDoRotulo, transformDoRotulo } from './PlanLabels.tsx';

const P = (x: number, y: number): Vec2 => ({ x, y });
const ESCALA = 50;

function banheiro(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('pt'));
  const corners = [P(0, 0), P(1.2, 0), P(1.2, 4), P(0, 4)];
  corners.forEach((a, i) => s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: corners[(i + 1) % 4]!, locationLine: 'finishInterior' }) }));
  s.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Banheiro Suíte', number: '101', point: P(0.6, 2), labelFields: ['name', 'area'] }) });
  return s;
}

describe('tela: rótulo de ambiente girado', () => {
  it('as duas linhas do banheiro estreito giram -90° na tela com a âncora à esquerda e lado a lado', () => {
    const p = banheiro().project;
    const labels = resolverRotulos(roomOps(p, 'lv_0', LIGHT, false, 'fine', ESCALA, undefined, defaultPaint('room', ESCALA)).labels, 100);
    expect(labels).toHaveLength(2);
    for (const l of labels) {
      expect(l.rotation).toBe(90);
      expect(classeDaAncoraDoRotulo(l)).toBe('rotulo-ancora-esquerda');
      const t = transformDoRotulo(l, 300 + (l.dx ?? 0), 200 + (l.dy ?? 0));
      expect(t).toContain('translate(0, -50%) rotate(-90deg)');
    }
    // Desvios resolvidos: nome à esquerda (dx < 0) e área à direita (dx > 0), no mesmo y.
    expect(labels[0]!.dx!).toBeLessThan(0);
    expect(labels[1]!.dx!).toBeGreaterThan(0);
    expect(labels[0]!.dy ?? 0).toBe(0);
    expect(labels[1]!.dy ?? 0).toBe(0);
  });

  it('rotação escolhida pelo usuário (labelRotation) aparece girada na tela, sem mudar a posição manual', () => {
    const s = banheiro();
    s.exec({ type: 'setRoomLabel', id: 'r1', position: P(0.6, 2.4), rotation: 30 });
    const labels = resolverRotulos(roomOps(s.project, 'lv_0', LIGHT, false, 'fine', ESCALA, undefined, defaultPaint('room', ESCALA)).labels, 100);
    for (const l of labels) {
      expect(l.at).toEqual({ x: 0.6, y: 2.4 });
      expect(l.rotation).toBe(30);
      expect(transformDoRotulo(l, 10, 20)).toContain('rotate(-30deg)');
    }
  });

  it('cotas centradas, etiquetas à direita e rótulos sem rotação mantêm o transform de antes', () => {
    const cota = { at: P(0, 0), text: '4,00 m', fontPx: 11, center: true, rotation: 30 };
    expect(transformDoRotulo(cota, 12.345, 67.89)).toBe('translate3d(12.345px, 67.89px, 0) translate(-50%, -50%) rotate(-30deg)');
    const direita = { at: P(0, 0), text: 'Sala', fontPx: 9, align: 'right' as const };
    expect(transformDoRotulo(direita, 1, 2)).toBe('translate3d(1px, 2px, 0) translate(-100%, -50%)');
    expect(classeDaAncoraDoRotulo(direita)).toBe('rotulo-ancora-direita');
    const semGiro = { at: P(0, 0), text: 'Sala', fontPx: 9 };
    expect(transformDoRotulo(semGiro, 1, 2)).toBe('translate3d(1px, 2px, 0) translate(0, -50%)');
  });
});
