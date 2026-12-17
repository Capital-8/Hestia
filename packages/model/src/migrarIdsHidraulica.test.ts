import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { migrateProject } from './migrate.ts';
import { idHidraulicaGenerico, migrarIdsHidraulica } from './migrarIdsHidraulica.ts';

describe('migração dos ids da linha hidráulica (água fria e esgoto)', () => {
  it('troca os ids legados de famílias, tipos de tubulação e catálogos por genéricos', () => {
    expect(idHidraulicaGenerico('fam_krona_esgoto_tubo_corte')).toBe('fam_pvc_esgoto_tubo_corte');
    expect(idHidraulicaGenerico('fam_krona_esgoto_joelho90')).toBe('fam_pvc_esgoto_joelho90');
    expect(idHidraulicaGenerico('fam_krona_esgoto_reforcado_te')).toBe('fam_pvc_esgoto_reforcado_te');
    expect(idHidraulicaGenerico('fam_krona_soldavel_tubo_corte')).toBe('fam_pvc_soldavel_tubo_corte');
    expect(idHidraulicaGenerico('fam_krona_soldavel_luva_reducao')).toBe('fam_pvc_soldavel_luva_reducao');
    expect(idHidraulicaGenerico('krona_esgoto')).toBe('pvc_esgoto');
    expect(idHidraulicaGenerico('krona_soldavel')).toBe('pvc_soldavel');
    expect(idHidraulicaGenerico('catalogo_krona_esgoto')).toBe('catalogo_pvc_esgoto');
    expect(idHidraulicaGenerico('catalogo_krona_soldavel')).toBe('catalogo_pvc_soldavel');
    expect(idHidraulicaGenerico('catalogo_tigre_esgoto_normal')).toBe('catalogo_esgoto_serie_normal');
    expect(idHidraulicaGenerico('catalogo_tigre_esgoto_reforcada')).toBe('catalogo_esgoto_serie_reforcada');
    expect(idHidraulicaGenerico('catalogo_tigre_soldavel')).toBe('catalogo_agua_fria_soldavel');
    expect(idHidraulicaGenerico('catalogo_tigre_roscavel')).toBe('catalogo_agua_fria_roscavel');
    expect(idHidraulicaGenerico('fam_tubo_esgoto')).toBe('fam_tubo_esgoto');
  });

  it('projeto salvo com ids antigos abre com os ids genéricos e a migração é idempotente', () => {
    const p = JSON.parse(JSON.stringify(createEmptyProject('hidro'))) as Record<string, unknown>;
    p.componentFamilies = {
      fam_krona_esgoto_tubo_corte: { id: 'fam_krona_esgoto_tubo_corte', nome: 'Tubo' },
      fam_krona_soldavel_joelho90: { id: 'fam_krona_soldavel_joelho90', nome: 'Joelho' },
    };
    (p.elements as Record<string, unknown>).c1 = { id: 'c1', kind: 'component', familyId: 'fam_krona_esgoto_tubo_corte', typeId: 'dn100' };
    (p.elements as Record<string, unknown>).c2 = { id: 'c2', kind: 'component', familyId: 'fam_krona_soldavel_joelho90', typeId: 'dn25' };
    p.tiposTubulacaoEdicoes = {
      krona_esgoto: { declividadePadrao: -2 },
      krona_soldavel: { trechoMinimoEntreConexoes: 25 },
    };

    const aberto = migrateProject(p);
    expect(Object.keys(aberto.componentFamilies ?? {}).sort()).toEqual(['fam_pvc_esgoto_tubo_corte', 'fam_pvc_soldavel_joelho90']);
    expect((aberto.componentFamilies as Record<string, { id: string }>).fam_pvc_esgoto_tubo_corte!.id).toBe('fam_pvc_esgoto_tubo_corte');
    expect((aberto.componentFamilies as Record<string, { id: string }>).fam_pvc_soldavel_joelho90!.id).toBe('fam_pvc_soldavel_joelho90');
    expect((aberto.elements.c1 as unknown as { familyId: string }).familyId).toBe('fam_pvc_esgoto_tubo_corte');
    expect((aberto.elements.c2 as unknown as { familyId: string }).familyId).toBe('fam_pvc_soldavel_joelho90');
    expect(Object.keys(aberto.tiposTubulacaoEdicoes ?? {}).sort()).toEqual(['pvc_esgoto', 'pvc_soldavel']);

    const deNovo = migrarIdsHidraulica(aberto as unknown as Record<string, unknown>);
    expect(JSON.stringify(deNovo)).toBe(JSON.stringify(aberto));
  });
});
