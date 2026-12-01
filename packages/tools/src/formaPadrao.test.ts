import { describe, expect, it } from 'vitest';
import { DEFAULT_RAMP_OPTIONS, DEFAULT_STAIR_RUN_OPTIONS, RAMP_SHAPES, STAIR_RUN_SHAPES } from './index.ts';
import { t } from './i18n.ts';

describe('forma padrão da escada e da rampa: livre', () => {
  it('a escada começa na forma livre (traçado livre), não na reta', () => {
    expect(DEFAULT_STAIR_RUN_OPTIONS.shape).toBe('free');
  });

  it('a rampa começa na forma livre, mantendo inclinação → comprimento', () => {
    expect(DEFAULT_RAMP_OPTIONS.shape).toBe('free');
    expect(DEFAULT_RAMP_OPTIONS.mode).toBe('slope');
  });

  it('a barra oferece a livre primeiro nas duas ferramentas', () => {
    expect(RAMP_SHAPES[0]).toBe('free');
    expect(STAIR_RUN_SHAPES).toContain('free');
  });

  it('a dica da livre diz para trocar a forma na barra acima (pt, en e es)', () => {
    expect(t('pt', 'tl_hint_stair_free')).toContain('clique para traçar o percurso livre; troque a forma na barra acima');
    expect(t('en', 'tl_hint_stair_free')).toContain('change the shape in the bar above');
    expect(t('es', 'tl_hint_stair_free')).toContain('cambie la forma en la barra de arriba');
  });

  it('os rótulos de parede cortina estão escritos por extenso (pt e en)', () => {
    expect(t('pt', 'tl_tool_curtain_door')).toBe('Porta na parede cortina');
    expect(t('pt', 'tl_tool_curtain_window')).toBe('Janela na parede cortina');
    expect(t('en', 'tl_tool_curtain_door')).toBe('Door on curtain wall');
  });

  it('a mensagem de parede comum existe nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      expect(t(lang, 'tl_msg_curtain_normal_wall').length).toBeGreaterThan(10);
    }
    expect(t('pt', 'tl_msg_curtain_normal_wall')).toBe('Parede comum: usada a ferramenta Porta/Janela normal');
  });
});
