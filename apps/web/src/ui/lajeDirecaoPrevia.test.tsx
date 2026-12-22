import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeSlab, type ArmaduraDef, type Slab } from '@hestia/model';
import type { GeometriaPreviaArmadura } from './ArmaduraPrevia.tsx';
import { SecaoArmadura } from './SecaoArmadura.tsx';
import { geometriaPreviaDoElemento } from './SecaoArmaduraElemento.tsx';

const REGRAS: ArmaduraDef[] = [
  { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 15 },
  { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 8, espacamentoCm: 15 },
];

const html = (geometria: GeometriaPreviaArmadura): string =>
  renderToStaticMarkup(createElement(SecaoArmadura, { tipo: 'slab', regras: REGRAS, onChange: () => {}, idPrefix: 't', geometria }));

const svg = (h: string): string => /<svg[^>]*class="arm-previa-svg"[\s\S]*?<\/svg>/.exec(h)?.[0] ?? '';
const direcaoDoIndice = (s: string, i: number): string | null =>
  new RegExp(`data-indice="${i}"[\\s\\S]*?data-papel="malha"[\\s\\S]*?data-direcao="([xy])"`).exec(s)?.[1] ?? null;

describe('prévia da armadura da laje considera a direção', () => {
  it('sem direção, a regra X é a linha (x) e a Y são pontos (y)', () => {
    const s = svg(html({ thicknessM: 0.2 }));
    expect(direcaoDoIndice(s, 0)).toBe('x');
    expect(direcaoDoIndice(s, 1)).toBe('y');
    expect(s).toContain('data-direcao-laje="0"');
  });

  it('a 90° a regra X passa a ser vista fora do plano (pontos, eixo y) e a Y corre no plano (linha, eixo x)', () => {
    const s = svg(html({ thicknessM: 0.2, direcaoGraus: 90 }));
    expect(s).toContain('data-direcao-laje="90"');
    expect(direcaoDoIndice(s, 0)).toBe('y');
    expect(direcaoDoIndice(s, 1)).toBe('x');
    const bloco0 = new RegExp('data-indice="0"[\\s\\S]*?data-papel="malha"[\\s\\S]*?</g>').exec(s)?.[0] ?? '';
    expect(bloco0).toContain('<circle');
    expect(bloco0).not.toContain('<line');
  });

  it('aceita a direção do modelo (ângulo) e a geometria do elemento resolve automática pelo menor vão', () => {
    const porCampo = svg(html({ thicknessM: 0.2, direcaoArmadura: { modo: 'angulo', graus: 90 } }));
    expect(porCampo).toContain('data-direcao-laje="90"');
    expect(direcaoDoIndice(porCampo, 0)).toBe('y');

    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 3 }, { x: 0, y: 3 }], direcaoArmadura: { modo: 'automatica' } }) });
    const geom = geometriaPreviaDoElemento(s.project, s.project.elements.sl as Slab);
    expect(geom).toMatchObject({ thicknessM: 0.12, direcaoGraus: 90, direcaoArmadura: { modo: 'automatica' } });
    expect(svg(html(geom!))).toContain('data-direcao-laje="90"');
  });
});
