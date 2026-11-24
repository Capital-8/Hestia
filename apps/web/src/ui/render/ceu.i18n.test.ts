/**
 * W16c — aviso do gesto de céu nos sete idiomas. O valor (`14:30`, `12 de março`, `35`) vem de
 * `atalhosCeu.ts`; aqui conferimos a frase exata de cada idioma (valores literais da ficha).
 */

import { describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import { formatarValorCeu } from '../../render/camera/atalhosCeu.ts';

describe('aviso do gesto de céu — 7 idiomas', () => {
  it('hora 14:30 em pt, en, es, de, fr, it e pl', () => {
    expect(t('pt', 'rv_ceu_time', { valor: '14:30' })).toBe('hora 14:30');
    expect(t('en', 'rv_ceu_time', { valor: '14:30' })).toBe('time 14:30');
    expect(t('es', 'rv_ceu_time', { valor: '14:30' })).toBe('hora 14:30');
    expect(t('de', 'rv_ceu_time', { valor: '14:30' })).toBe('Uhrzeit 14:30');
    expect(t('fr', 'rv_ceu_time', { valor: '14:30' })).toBe('heure 14:30');
    expect(t('it', 'rv_ceu_time', { valor: '14:30' })).toBe('ora 14:30');
    expect(t('pl', 'rv_ceu_time', { valor: '14:30' })).toBe('godzina 14:30');
  });

  it('data por extenso com o mês no idioma ativo', () => {
    expect(formatarValorCeu('data', '2026-03-12', 'pt')).toBe('12 de março');
    expect(t('pt', 'rv_ceu_date', { valor: formatarValorCeu('data', '2026-03-12', 'pt') })).toBe('data 12 de março');
    expect(t('en', 'rv_ceu_date', { valor: formatarValorCeu('data', '2026-03-12', 'en') })).toBe('date March 12');
    expect(t('es', 'rv_ceu_date', { valor: formatarValorCeu('data', '2026-03-12', 'es') })).toBe('fecha 12 de marzo');
    expect(t('de', 'rv_ceu_date', { valor: formatarValorCeu('data', '2026-03-12', 'de') })).toBe('Datum 12. März');
    expect(t('fr', 'rv_ceu_date', { valor: formatarValorCeu('data', '2026-03-12', 'fr') })).toBe('date 12 mars');
    expect(t('it', 'rv_ceu_date', { valor: formatarValorCeu('data', '2026-03-12', 'it') })).toBe('data 12 marzo');
    expect(t('pl', 'rv_ceu_date', { valor: formatarValorCeu('data', '2026-03-12', 'pl') })).toBe('data 12 marca');
  });

  it('azimute 35° nos sete idiomas', () => {
    expect(t('pt', 'rv_ceu_north', { valor: '35' })).toBe('azimute 35°');
    expect(t('en', 'rv_ceu_north', { valor: '35' })).toBe('azimuth 35°');
    expect(t('es', 'rv_ceu_north', { valor: '35' })).toBe('azimut 35°');
    expect(t('de', 'rv_ceu_north', { valor: '35' })).toBe('Azimut 35°');
    expect(t('fr', 'rv_ceu_north', { valor: '35' })).toBe('azimut 35°');
    expect(t('it', 'rv_ceu_north', { valor: '35' })).toBe('azimut 35°');
    expect(t('pl', 'rv_ceu_north', { valor: '35' })).toBe('azymut 35°');
  });
});
