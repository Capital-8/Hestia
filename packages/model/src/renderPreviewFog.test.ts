import { describe, expect, it } from 'vitest';
import { renderSettingsOf } from './renderSettings.ts';

const projeto = { render: undefined, localizacao: undefined } as unknown as Parameters<typeof renderSettingsOf>[0];

describe('névoa na prévia (sessão)', () => {
  it('ligada ou ausente fica fora do fio', () => {
    expect(renderSettingsOf(projeto).quality).not.toHaveProperty('previewFog');
    expect(renderSettingsOf(projeto, { quality: { previewFog: true } })).toEqual(renderSettingsOf(projeto));
  });

  it('desligada vai no fio sem tocar na névoa da cena', () => {
    const ligada = renderSettingsOf(projeto);
    const desligada = renderSettingsOf(projeto, { quality: { previewFog: false } });
    expect(desligada.quality.previewFog).toBe(false);
    expect(desligada.atmosphere).toEqual(ligada.atmosphere);
  });

  it('recusa valor que não é booleano', () => {
    expect(() => renderSettingsOf(projeto, { quality: { previewFog: 'não' as unknown as boolean } })).toThrow(/previewFog/);
  });
});
