import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component } from '@hestia/model';
import { diagnosticarRede, trechoDeTubo } from '@hestia/engine';
import { trocarDnPeloPainel } from './componentPropBitola.ts';

/*
 * Ficha hidro-conexoes (031): trocar o DN pelo painel de propriedades num tubo ligado em linha gera a peça de redução do par
 * (água fria soldável 25 → 20 e esgoto PVC 50 → 100), sem virar luva nem deixar a rede com problema.
 */

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const RED_AGUA = 'fam_pvc_soldavel_luva_reducao';
const RED_ESGOTO = 'fam_pvc_esgoto_reducao_excentrica';

function projeto(familia: string, dn: number): { store: ProjectStore; t0: Component } {
  const store = new ProjectStore(createEmptyProject('hidro-conexoes-031'));
  store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(familia)!) });
  const a = trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], { id: familia }, dn, { id: 't0', levelId: 'lv_0' })!;
  const b = trechoDeTubo([2, 0, 0.5], [4, 0, 0.5], { id: familia }, dn, { id: 't1', levelId: 'lv_0' })!;
  store.exec({ type: 'addComponent', component: a });
  store.exec({ type: 'addComponent', component: b });
  store.exec({ type: 'connectComponents', a: 't0', ligacaoA: 'b', b: 't1', ligacaoB: 'a' });
  return { store, t0: store.project.elements.t0 as Component };
}

const comps = (store: ProjectStore): Component[] => Object.values(store.project.elements).filter(isComponent);
const porFamilia = (store: ProjectStore, id: string): Component[] => comps(store).filter((c) => c.familyId === id);
const problemas = (store: ProjectStore) => diagnosticarRede(store.project).filter((d) => ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel', 'dn_incoerente'].includes(d.codigo));

describe('relatório: troca de DN pelo painel gera redução (25→20 e 50→100)', () => {
  it('água fria soldável: tubo DN 25 ligado em linha trocado para DN 20 ganha a luva de redução 25x20 (COD 450)', () => {
    const { store, t0 } = projeto(AGUA, 25);
    const r = trocarDnPeloPainel(store, [t0], 20);
    expect(r.tratado).toBe(true);
    expect(r.recusa).toBeUndefined();
    expect((store.project.elements.t0 as Component).values?.DN).toBe(20);
    const reds = porFamilia(store, RED_AGUA);
    expect(reds).toHaveLength(1);
    expect(reds[0]?.values?.COD).toBe(450);
    expect(problemas(store)).toEqual([]);
    store.undo();
    expect((store.project.elements.t0 as Component).values?.DN).toBe(25);
    expect(porFamilia(store, RED_AGUA)).toHaveLength(0);
  });

  it('esgoto PVC: tubo DN 50 ligado em linha trocado para DN 100 ganha a redução excêntrica 100x50 (COD 655)', () => {
    const { store, t0 } = projeto(ESGOTO, 50);
    const r = trocarDnPeloPainel(store, [t0], 100);
    expect(r.tratado).toBe(true);
    expect(r.recusa).toBeUndefined();
    expect((store.project.elements.t0 as Component).values?.DN).toBe(100);
    const reds = porFamilia(store, RED_ESGOTO);
    expect(reds).toHaveLength(1);
    expect(reds[0]?.values?.COD).toBe(655);
    expect(problemas(store)).toEqual([]);
    store.undo();
    expect((store.project.elements.t0 as Component).values?.DN).toBe(50);
    expect(porFamilia(store, RED_ESGOTO)).toHaveLength(0);
  });

  it('esgoto PVC: tubo DN 100 trocado para DN 50 pelo painel também ganha a redução 100x50 (COD 655)', () => {
    const { store, t0 } = projeto(ESGOTO, 100);
    const r = trocarDnPeloPainel(store, [t0], 50);
    expect(r.tratado).toBe(true);
    expect(r.recusa).toBeUndefined();
    const reds = porFamilia(store, RED_ESGOTO);
    expect(reds).toHaveLength(1);
    expect(reds[0]?.values?.COD).toBe(655);
    expect(problemas(store)).toEqual([]);
  });
});
