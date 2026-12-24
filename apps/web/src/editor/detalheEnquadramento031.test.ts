import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { isSlab, migrateProject, type Project } from '@hestia/model';
import { detalharLaje } from '@hestia/render';
import { editor } from './controller.ts';
import { caixaDeFocoDoDesenho, layoutDetalheEmPapel } from './detalheLayout.ts';
import { useI18n } from './i18n.ts';
import { DetalheView } from '../ui/detalhe/DetalheView.tsx';
import { fitCamera, zoomToBox } from '../ui/sheet/sheetCamera.ts';

const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto) as Project;
const marca = (e: unknown): string => String((e as { marca?: string; mark?: string }).marca ?? (e as { mark?: string }).mark ?? '');
const lj1 = Object.values(vitrine.elements).filter(isSlab).find((s) => marca(s) === 'LJ1')!;

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  editor.load(vitrine, 'vitrine-enquadramento031.hestia.json');
});

describe('detalhe 031: clicar em cada item da lista enquadra aquele desenho legível', () => {
  it('cada desenho da LJ1 tem caixa de foco centrada nele e mais ampliada que a folha inteira', () => {
    const detalhe = detalharLaje(vitrine, lj1.id, { lang: 'pt', perfil: 'cor' });
    const layout = layoutDetalheEmPapel(detalhe);
    const view = { w: 1200, h: 800 };
    const folhaInteira = fitCamera({ w: layout.widthMm, h: layout.heightMm }, view);
    expect(layout.desenhos.length).toBeGreaterThan(4);
    for (const d of layout.desenhos) {
      const box = caixaDeFocoDoDesenho(d);
      expect(box).toEqual({ x: d.x - 3, y: d.y - 3, w: d.w + 6, h: d.h + 6 });
      const cam = zoomToBox(box, view);
      expect(cam.cx, d.id).toBeCloseTo(d.x + d.w / 2, 6);
      expect(cam.cy, d.id).toBeCloseTo(d.y + d.h / 2, 6);
      expect(cam.zoom, d.id).toBeGreaterThan(folhaInteira.zoom);
    }
    const corteA = layout.desenhos.find((d) => d.id === 'corte-A')!;
    expect(corteA.titulo).toContain('LJ1 CORTE A');
    expect(caixaDeFocoDoDesenho(corteA).x).toBe(corteA.x - 3);
  });

  it('a lista lateral sai na aba com um botão por desenho (inclusive LJ1 CORTE A)', () => {
    const html = renderToStaticMarkup(createElement(DetalheView, { elementId: lj1.id }));
    expect(html).toContain('detalhe-partes');
    expect(html).toContain('data-desenho="corte-A"');
    expect(html).toContain('LJ1 CORTE A');
  });
});
