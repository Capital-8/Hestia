import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import { montarSettingsDoProjeto } from '../render/integracao/cenaHost.ts';
import { t, type Lang } from './i18n.ts';

const sessao = { preview: 'balanced', temporalAA: true, maxFps: 60 } as const;

describe('opção "Névoa na prévia"', () => {
  it('é preferência de sessão: vai ao fio sem mudar o projeto', () => {
    const p = createEmptyProject('teste');
    const antes = JSON.stringify(p);
    expect(montarSettingsDoProjeto(p, sessao).quality).not.toHaveProperty('previewFog');
    expect(montarSettingsDoProjeto(p, { ...sessao, previewFog: false }).quality.previewFog).toBe(false);
    expect(JSON.stringify(p)).toBe(antes);
  });

  it('tem rótulo e dica nos 7 idiomas', () => {
    const langs: Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];
    for (const chave of ['render.quality.previewFog.label', 'render.quality.previewFog.hint'] as const) {
      expect(new Set(langs.map((l) => t(l, chave))).size).toBe(7);
    }
  });
});
