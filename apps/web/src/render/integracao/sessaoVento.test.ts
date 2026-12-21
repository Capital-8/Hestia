import { describe, expect, it } from 'vitest';
import { projectRenderMessage, type SceneSnapshot } from '@hestia/plugin-api';
import { CanalCena } from '../session/canalCena.ts';
import { assinarProjetoDoRender, soMudouVento } from './sessaoViewTipos.ts';

const LEGADO = { ativo: true, velocidadeKmh: 12, direcaoGraus: 20, seguirSol: false };

const cenaBase = (): SceneSnapshot =>
  ({
    contract: 'render-scene/1.3',
    projectId: 'p',
    projectName: 'P',
    revision: 3,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', right: 'x', forward: 'y' },
    sceneHash: { algo: 'sha256', value: '0'.repeat(64) },
    entities: [],
    materials: [],
    textures: [],
    camera: { projection: 'perspective', position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, fovY: 1, orthoHeight: 1, near: 0.1, far: 100 },
    terrain: { planeFallback: { color: '#9d9c96', roughness: 0.95 } },
    overrides: { __hestia_wind: { params: { windEnabled: true, windSpeedKmh: 12 } } },
  }) as unknown as SceneSnapshot;

describe('vento da vegetação na ponte da sessão de render', () => {
  it('só vento mudou: manda os parâmetros ao motor, sem remontar a cena', () => {
    const elements = [{ id: 'e1' }];
    const base = { elements, render: { a: 1 }, vento: { ...LEGADO } };
    const depois = { ...base, vento: { ...LEGADO, rajadas: 0.6, animarNaCaptura: true } };
    expect(soMudouVento(base, depois)).toBe(true);
    expect(soMudouVento(base, { ...base, elements: [...elements, { id: 'e2' }] })).toBe(false);
    expect(soMudouVento(base, { ...base, vento: { ...LEGADO } })).toBe(false);

    let ouvinte = (): void => undefined;
    let projeto: object = base;
    const chamadas: string[] = [];
    const ventos: Record<string, unknown>[] = [];
    assinarProjetoDoRender(
      { subscribe: (l) => ((ouvinte = l), () => undefined) },
      () => projeto,
      () => chamadas.push('cena'),
      () => chamadas.push('settings'),
      undefined,
      (params) => {
        chamadas.push('vento');
        ventos.push(params);
      },
    );
    projeto = depois;
    ouvinte();
    expect(chamadas).toEqual(['vento']);
    expect(ventos[0]).toMatchObject({
      windEnabled: true,
      windSpeedKmh: 12,
      windDirDeg: 20,
      windFollowSun: false,
      windGust: 0.6,
      windAnimateCapture: true,
    });
    expect(ventos[0]).not.toHaveProperty('windLoopSec');
  });

  it('parâmetros iguais não geram outro overrides.set; mudar manda só o windGust novo, sem revisão de cena', () => {
    const enviados: Record<string, unknown>[] = [];
    const canal = new CanalCena({
      estado: () => 'preview',
      enviar: (mensagem) => {
        enviados.push(mensagem);
        return 1;
      },
      notificar: () => undefined,
    });
    canal.substituir(cenaBase());
    const params = { windEnabled: true, windSpeedKmh: 12, windDirDeg: 20, windFollowSun: false, windGust: 0.5 };
    canal.definirParametrosVento(params);
    canal.definirParametrosVento({ ...params });
    expect(enviados.filter((m) => m.t === 'overrides.set')).toHaveLength(1);
    expect(enviados[0]).toMatchObject({ t: 'overrides.set', materialId: '__hestia_wind', override: { params } });
    canal.definirParametrosVento({ ...params, windGust: 0.8 });
    const overrides = enviados.filter((m) => m.t === 'overrides.set');
    expect(overrides).toHaveLength(2);
    expect(overrides[1]).toMatchObject({ override: { params: { windGust: 0.8 } } });
    expect(canal.cenaAtual()?.revision).toBe(3);
    expect((canal.cenaAtual()?.overrides.__hestia_wind?.params as Record<string, unknown>).windGust).toBe(0.8);
  });

  it('a projeção do fio preserva materialId e params escalares do overrides.set', () => {
    const fio = projectRenderMessage({
      t: 'overrides.set',
      materialId: '__hestia_wind',
      override: { params: { windEnabled: true, windGust: 0.5, windAnimateCapture: false } },
    });
    expect(fio).toMatchObject({
      t: 'overrides.set',
      materialId: '__hestia_wind',
      override: { params: { windEnabled: true, windGust: 0.5, windAnimateCapture: false } },
    });
  });
});
