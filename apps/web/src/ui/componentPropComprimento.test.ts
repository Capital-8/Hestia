import { createEmptyProject, familiaDaBiblioteca, ProjectStore, type Component } from '@hestia/model';
import { trechoDeTubo } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { trocarDnPeloPainel } from './componentPropBitola.ts';
import { trocarComprimentoPeloPainel } from './componentPropComprimento.ts';

/* Comprimento digitável e troca de bitola pelo painel do trecho selecionado (ficha F6a, PARTE 2). */

const KRONA = 'fam_krona_esgoto_tubo_corte';
const ELE = 'fam_krona_eletrica_tubo_corte';
const COR = 'fam_tigre_tigreflex_amarelo';

function projeto(familia: string, dn: number): { store: ProjectStore; tubo: Component } {
  const store = new ProjectStore(createEmptyProject('t'));
  store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(familia)!) });
  store.exec({ type: 'addComponent', component: trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], { id: familia }, dn, { id: 't0', levelId: 'lv_0' })! });
  return { store, tubo: store.project.elements.t0 as Component };
}
const L = (s: ProjectStore): number => Number((s.project.elements.t0 as Component).values?.L);

describe('comprimento pelo painel', () => {
  it('estica o trecho do esgoto ao comprimento digitado, e o desfazer é um passo', () => {
    const { store, tubo } = projeto(KRONA, 100);
    const r = trocarComprimentoPeloPainel(store, [tubo], 3000);
    expect(r.tratado).toBe(true);
    expect(r.recusa).toBeUndefined();
    expect(L(store)).toBeCloseTo(3000, 0);
    store.undo();
    expect(L(store)).toBeCloseTo(2000, 0);
  });
  it('acima da barra do tipo: emenda em barras e não recusa (antes recusava por comprimento máximo)', () => {
    const { store, tubo } = projeto(KRONA, 100);
    const r = trocarComprimentoPeloPainel(store, [tubo], 9000);
    expect(r.tratado).toBe(true);
    expect(r.recusa).toBeUndefined();
    expect(Object.values(store.project.elements).filter((e) => 'familyId' in e && e.familyId === KRONA)).toHaveLength(2);
  });
  it('corrugado acima do máximo da família continua recusando com motivo e nada muda', () => {
    const { store, tubo } = projeto(COR, 20);
    const antes = JSON.stringify(store.project.elements);
    const r = trocarComprimentoPeloPainel(store, [tubo], 9000);
    expect(r.tratado).toBe(true);
    expect(r.recusa).toMatch(/comprimento máximo/);
    expect(JSON.stringify(store.project.elements)).toBe(antes);
  });
  it('eletroduto e corrugado esticam', () => {
    for (const [f, dn] of [[ELE, 20], [COR, 20]] as const) {
      const { store, tubo } = projeto(f, dn);
      expect(trocarComprimentoPeloPainel(store, [tubo], 2500).tratado).toBe(true);
      expect(L(store)).toBeCloseTo(2500, 0);
    }
  });
  it('seleção que não é um trecho único não é tratada', () => {
    const { store, tubo } = projeto(KRONA, 100);
    expect(trocarComprimentoPeloPainel(store, [tubo, tubo], 3000).tratado).toBe(false);
  });
});

describe('troca de bitola pelo painel: eletroduto e corrugado', () => {
  it('eletroduto rígido DN 20 → 25', () => {
    const { store, tubo } = projeto(ELE, 20);
    expect(trocarDnPeloPainel(store, [tubo], 25).tratado).toBe(true);
    expect((store.project.elements.t0 as Component).values?.DN).toBe(25);
  });
  it('corrugado DN 20 → 25', () => {
    const { store, tubo } = projeto(COR, 20);
    expect(trocarDnPeloPainel(store, [tubo], 25).tratado).toBe(true);
    expect((store.project.elements.t0 as Component).values?.DN).toBe(25);
  });
});
