import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { migrateProject } from './migrate.ts';
import {
  idCatalogoNeutro,
  idPresetEscadaNeutro,
  migrarIdsCatalogo,
  perfilNormaRampaNeutro,
} from './migrarIdsCatalogo.ts';
import { DEFAULT_RAMP_TYPES, defaultRampTypeId, makeRamp } from './ramp.ts';
import { PERFIS_NORMA_PADRAO, perfisNormaPadrao } from './guardaCorpoNorma.ts';
import { tiposGuardaCorpo } from './guardaCorpo.ts';
import { NORTH_ARROW_FAMILIES_DEFAULT, SPOT_FAMILIES_DEFAULT } from './annotationFamilies.ts';

describe('ids neutros dos catálogos (sem nome de norma)', () => {
  it('mapeia os ids antigos para ids descritivos neutros e preserva os demais', () => {
    expect(idCatalogoNeutro('rmt_nbr9050')).toBe('rmt_concreto_padrao');
    expect(idCatalogoNeutro('rmt_ada')).toBe('rmt_concreto_acessivel');
    expect(idCatalogoNeutro('nbr-br')).toBe('perfil_br');
    expect(idCatalogoNeutro('ibc-us')).toBe('perfil_us');
    expect(idCatalogoNeutro('uk-k')).toBe('perfil_gb');
    expect(idCatalogoNeutro('spot_elev_nbr')).toBe('spot_elev_padrao');
    expect(idCatalogoNeutro('north_nbr')).toBe('north_minimal');
    expect(idCatalogoNeutro('nbr-minimal')).toBe('minimal');
    expect(idCatalogoNeutro('rmt_concreto_padrao')).toBe('rmt_concreto_padrao');
    expect(perfilNormaRampaNeutro('nbr9050')).toBe('padrao');
    expect(perfilNormaRampaNeutro('ada')).toBe('acessivel');
    expect(perfilNormaRampaNeutro('custom')).toBe('custom');
    expect(idPresetEscadaNeutro('nbr9050')).toBe('faixa_63_65');
    expect(idPresetEscadaNeutro('nbr9077')).toBe('faixa_63_64');
    expect(idPresetEscadaNeutro('ibc')).toBe('faixa_60_65');
  });

  it('catálogos padrão nascem com ids neutros e aceitam o id antigo como alias', () => {
    expect(DEFAULT_RAMP_TYPES.map((t) => t.id).sort()).toEqual(['rmt_concreto_acessivel', 'rmt_concreto_padrao']);
    expect(defaultRampTypeId).toBe('rmt_concreto_padrao');
    expect(DEFAULT_RAMP_TYPES.find((t) => t.id === 'rmt_nbr9050')).toBe(DEFAULT_RAMP_TYPES.find((t) => t.id === 'rmt_concreto_padrao'));
    expect(Object.keys(PERFIS_NORMA_PADRAO).sort()).toEqual(['perfil_br', 'perfil_gb', 'perfil_us']);
    expect(SPOT_FAMILIES_DEFAULT[0]!.id).toBe('spot_elev_padrao');
    expect(NORTH_ARROW_FAMILIES_DEFAULT[0]).toMatchObject({ id: 'north_minimal', style: 'minimal' });
    expect(perfisNormaPadrao('pt').perfil_br!.id).toBe('perfil_br');
    const p = createEmptyProject('pt');
    expect(p.rampTypes.rmt_concreto_padrao!.id).toBe('rmt_concreto_padrao');
    expect(p.rampTypes.rmt_nbr9050).toBe(p.rampTypes.rmt_concreto_padrao);
  });

  it('projeto salvo com ids antigos abre com ids novos, em chaves e valores, e é idempotente', () => {
    const base = createEmptyProject('pt');
    const raw = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
    raw.rampTypes = {
      rmt_nbr9050: { ...structuredClone(base.rampTypes.rmt_concreto_padrao!), id: 'rmt_nbr9050', normProfile: 'nbr9050' },
      rmt_ada: { ...structuredClone(base.rampTypes.rmt_concreto_acessivel!), id: 'rmt_ada', normProfile: 'ada' },
    };
    raw.elements = {
      r1: { ...makeRamp({ id: 'r1', typeId: 'rmt_concreto_padrao', levelId: 'lv_0' }), typeId: 'rmt_nbr9050', order: 1 },
    };
    const settings = raw.settings as Record<string, unknown>;
    settings.defaultSpotElevationFamilyId = 'spot_elev_nbr';
    settings.defaultNorthArrowFamilyId = 'north_nbr';
    settings.normaGuardaCorpoId = 'nbr-br';
    settings.spotFamilies = [{ ...structuredClone(SPOT_FAMILIES_DEFAULT[0]!), id: 'spot_elev_nbr' }];
    settings.northArrowFamilies = [{ ...structuredClone(NORTH_ARROW_FAMILIES_DEFAULT[0]!), id: 'north_nbr', style: 'nbr-minimal' }];
    const br = { ...structuredClone(perfisNormaPadrao('pt').perfil_br!), id: 'nbr-br' };
    const us = { ...structuredClone(perfisNormaPadrao('pt').perfil_us!), id: 'ibc-us' };
    const gb = { ...structuredClone(perfisNormaPadrao('pt').perfil_gb!), id: 'uk-k' };
    raw.perfisNorma = { 'nbr-br': br, 'ibc-us': us, 'uk-k': gb };
    const gc = { ...structuredClone(tiposGuardaCorpo('pt')[0]!), id: 'gct_teste', normaId: 'uk-k' };
    raw.tiposGuardaCorpo = { gct_teste: gc };

    const aberto = migrateProject(raw);
    expect(Object.keys(aberto.rampTypes).sort()).toEqual(['rmt_concreto_acessivel', 'rmt_concreto_padrao']);
    expect(aberto.rampTypes.rmt_concreto_padrao).toMatchObject({ id: 'rmt_concreto_padrao', normProfile: 'padrao' });
    expect(aberto.rampTypes.rmt_concreto_acessivel).toMatchObject({ id: 'rmt_concreto_acessivel', normProfile: 'acessivel' });
    expect((aberto.elements.r1 as { typeId: string }).typeId).toBe('rmt_concreto_padrao');
    expect(aberto.settings.defaultSpotElevationFamilyId).toBe('spot_elev_padrao');
    expect(aberto.settings.defaultNorthArrowFamilyId).toBe('north_minimal');
    expect(aberto.settings.normaGuardaCorpoId).toBe('perfil_br');
    expect(aberto.settings.spotFamilies?.[0]!.id).toBe('spot_elev_padrao');
    expect(aberto.settings.northArrowFamilies?.[0]).toMatchObject({ id: 'north_minimal', style: 'minimal' });
    expect(Object.keys(aberto.perfisNorma ?? {}).sort()).toEqual(['perfil_br', 'perfil_gb', 'perfil_us']);
    expect(aberto.perfisNorma?.perfil_br?.id).toBe('perfil_br');
    expect(aberto.perfisNorma?.perfil_us?.id).toBe('perfil_us');
    expect(aberto.perfisNorma?.perfil_gb?.id).toBe('perfil_gb');
    expect(aberto.tiposGuardaCorpo?.gct_teste?.normaId).toBe('perfil_gb');

    const salvo = JSON.parse(JSON.stringify(aberto)) as Record<string, unknown>;
    const denovo = migrarIdsCatalogo(salvo);
    expect(JSON.stringify(denovo)).toBe(JSON.stringify(salvo));
    expect(JSON.stringify(migrateProject(JSON.parse(JSON.stringify(aberto))))).toBe(JSON.stringify(salvo));
  });
});

describe('migração de arquivos antigos (sem nome de norma)', () => {
  it('fixture salvo com ids antigos de rampa abre só com ids neutros', async () => {
    const { readFileSync } = await import('node:fs');
    const cru = JSON.parse(readFileSync(new URL('../../../tests/fixtures/mep029-pesado.json', import.meta.url), 'utf8')) as Record<string, unknown>;
    expect(JSON.stringify(cru)).toMatch(/rmt_nbr9050/);
    const aberto = JSON.stringify(migrateProject(cru));
    expect(aberto).not.toMatch(/rmt_nbr9050|rmt_ada|nbr-minimal/);
    expect(aberto).toMatch(/rmt_concreto_padrao/);
  });

  it('estilo antigo da seta norte e perfil antigo de rampa são reescritos em qualquer profundidade', () => {
    const r = migrarIdsCatalogo({ a: { b: [{ style: 'nbr-minimal', typeId: 'rmt_ada' }] } });
    expect(r).toEqual({ a: { b: [{ style: 'minimal', typeId: 'rmt_concreto_acessivel' }] } });
  });
});
