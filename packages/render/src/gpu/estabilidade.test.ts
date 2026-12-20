import { describe, expect, it } from 'vitest';
import { t, type Lang } from '../i18n.ts';
import { RECUO_GPU_BASE_MS, RECUO_GPU_MAX_MS, recuoGpuMs } from './backend.ts';

describe('recuo de recuperação da GPU', () => {
  it('cresce em dobro e para no teto de 4 s (valores literais)', () => {
    expect(RECUO_GPU_BASE_MS).toBe(250);
    expect(RECUO_GPU_MAX_MS).toBe(4_000);
    expect(recuoGpuMs(1)).toBe(250);
    expect(recuoGpuMs(2)).toBe(500);
    expect(recuoGpuMs(3)).toBe(1_000);
    expect(recuoGpuMs(4)).toBe(2_000);
    expect(recuoGpuMs(5)).toBe(4_000);
    expect(recuoGpuMs(9)).toBe(4_000);
    expect(recuoGpuMs(0)).toBe(250);
    expect(recuoGpuMs(Number.NaN)).toBe(250);
    expect(recuoGpuMs(1e9)).toBe(4_000);
  });

  it('status de recuperação tem texto próprio nos sete idiomas', () => {
    const idiomas: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];
    for (const lang of idiomas) {
      const texto = t(lang, 'rn_gpu_restarted', { reason: 'motivo', note: t(lang, 'rn_gpu_recreating_webgpu', { n: 1 }) });
      expect(texto).toContain('motivo');
      expect(texto.length).toBeGreaterThan(10);
    }
    expect(t('pt', 'rn_gpu_switch_webgl2')).toContain('WebGL2');
    expect(t('en', 'rn_gpu_switch_cpu')).toContain('CPU');
  });
});
