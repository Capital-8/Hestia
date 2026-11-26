/**
 * Ponte projeto → contrato de cena/settings da sessão (F1.13): o snapshot usa a projeção existente
 * (`sceneSync`/`sceneExport`), o settings é o canônico do fio e o rascunho espelha `output`.
 */

import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, renderOf } from '@hestia/model';
import { cameraInicial } from '../camera/orbit.ts';
import {
  formatosDaCaptura,
  montarCenaDoProjeto,
  montarSettingsComPatch,
  montarSettingsDoProjeto,
  rascunhoDeCaptura,
} from './cenaHost.ts';

const CAMERA = cameraInicial(null);

function projeto() {
  const p = createEmptyProject();
  p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
  return p;
}

describe('cena/settings do projeto para a sessão de render', () => {
  it('monta o snapshot com projectId/revisão/câmera e as entidades do projeto', () => {
    const cena = montarCenaDoProjeto(projeto(), { camera: CAMERA, revision: 7, projectId: 'prj-1' });
    expect(cena.projectId).toBe('prj-1');
    expect(cena.revision).toBe(7);
    expect(cena.camera).toEqual(CAMERA);
    expect(cena.entities.map((e) => e.id)).toEqual(['w1']);
    expect(cena.units).toEqual({ length: 'm', angle: 'rad' });
    expect(cena.axes.up).toBe('z');
  });

  it('projeta settings estritos com a qualidade de sessão do painel', () => {
    const settings = montarSettingsDoProjeto(projeto(), { preview: 'draft', previewScale: 100, temporalAA: false, maxFps: 30 });
    expect(settings.version).toBe(1);
    expect(settings.quality.preview).toBe('draft');
    expect(settings.quality.temporalAA).toBe(false);
    expect(settings.quality.maxFps).toBe(30);
    expect(settings.quality.denoise).toBe(false);
  });

  it('W34: prévia projeta o patch sem gravar no projeto (mesmo valor do commit, sem undo)', () => {
    const p = projeto();
    const antes = JSON.stringify(p);
    const settings = montarSettingsComPatch(
      p,
      { preview: 'balanced', previewScale: 100, temporalAA: true, maxFps: 60 },
      { atmosphere: { clouds: { density: 0.85 } } },
    );
    expect(settings.atmosphere.clouds.density).toBe(0.85);
    expect(JSON.stringify(p)).toBe(antes);
    expect(renderOf(p).atmosphere.clouds.density).toBe(0.4);
  });

  it('rascunho de captura espelha o output do projeto (sem clamp)', () => {
    const p = projeto();
    const esperado = renderOf(p).output;
    const rascunho = rascunhoDeCaptura(p);
    expect(rascunho.width).toBe(esperado.width);
    expect(rascunho.height).toBe(esperado.height);
    expect(rascunho.samples).toBe(esperado.samples);
    expect(rascunho.formats).toEqual(esperado.formats);
  });
});

describe('formatosDaCaptura (F1.20/D5)', () => {
  it('descarta o EXR do default do schema quando o host só produz PNG', () => {
    expect(formatosDaCaptura(['png', 'exr'], ['png'])).toEqual(['png']);
    expect(formatosDaCaptura(['exr'], ['png'])).toEqual(['png']);
  });

  it('mantém o que o host produz e preserva a ordem do projeto', () => {
    expect(formatosDaCaptura(['exr', 'png'], ['png', 'exr'])).toEqual(['exr', 'png']);
  });

  it('sem nenhum formato do projeto anunciado usa o conjunto anunciado', () => {
    expect(formatosDaCaptura([], ['png'])).toEqual(['png']);
    expect(formatosDaCaptura(['png'], [])).toEqual([]);
  });
});

