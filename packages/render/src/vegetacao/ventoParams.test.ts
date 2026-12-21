import { describe, expect, it } from 'vitest';
import { createEmptyProject, type Project } from '@hestia/model';
import { paramsDeVento } from './cenaVegetacao.ts';

const projeto = (vento?: Project['vento']): Project => {
  const p = createEmptyProject('Vento');
  if (vento === undefined) delete (p as { vento?: unknown }).vento;
  else p.vento = vento;
  return p;
};

const LEGADO = { ativo: true, velocidadeKmh: 12, direcaoGraus: 20, seguirSol: false };

describe('ponte paramsDeVento (__hestia_wind.params)', () => {
  it('sem vento no projeto envia só as quatro chaves antigas, sem as chaves novas', () => {
    const params = paramsDeVento(projeto());
    expect(params).toEqual({ windEnabled: true, windSpeedKmh: 12, windDirDeg: 20, windFollowSun: false });
    for (const k of ['windGust', 'windLoopSec', 'windPreviewLive', 'windMotionBlur', 'windAnimateCapture']) {
      expect(params).not.toHaveProperty(k);
    }
  });

  it('vento legado (arquivo antigo) também não ganha chaves novas', () => {
    const params = paramsDeVento(projeto({ ...LEGADO, ativo: false, velocidadeKmh: 45, direcaoGraus: 135, seguirSol: true }));
    expect(params).toEqual({ windEnabled: false, windSpeedKmh: 45, windDirDeg: 135, windFollowSun: true });
    expect(Object.keys(params)).toHaveLength(4);
  });

  it('campos novos existentes mapeiam para windGust, windLoopSec, windPreviewLive, windMotionBlur e windAnimateCapture', () => {
    const params = paramsDeVento(
      projeto({
        ...LEGADO,
        rajadas: 0.6,
        periodoLacoSegundos: 8,
        previaAoVivo: true,
        desfoqueDeMovimento: false,
        animarNaCaptura: true,
      }),
    );
    expect(params).toEqual({
      windEnabled: true,
      windSpeedKmh: 12,
      windDirDeg: 20,
      windFollowSun: false,
      windGust: 0.6,
      windLoopSec: 8,
      windPreviewLive: true,
      windMotionBlur: false,
      windAnimateCapture: true,
    });
    expect(params).not.toHaveProperty('windTimeSec');
  });

  it('só envia a chave do campo presente (inclusive zero e false)', () => {
    const parcial = paramsDeVento(projeto({ ...LEGADO, rajadas: 0, periodoLacoSegundos: 0, animarNaCaptura: false }));
    expect(parcial).toEqual({
      windEnabled: true,
      windSpeedKmh: 12,
      windDirDeg: 20,
      windFollowSun: false,
      windGust: 0,
      windLoopSec: 0,
      windAnimateCapture: false,
    });
    expect(parcial).not.toHaveProperty('windPreviewLive');
    expect(parcial).not.toHaveProperty('windMotionBlur');
  });
});
