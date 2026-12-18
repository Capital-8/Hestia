import { describe, expect, it } from 'vitest';
import {
  FAMILIA_ARMARIO,
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type Familia,
} from '@hestia/model';
import { aplicarTextoPlacaTodasIguais, aplicarTamanhoPlaca, completarConteudosDaPlaca, ehFamiliaPlaca, placasIguais, tamanhoPresetDe } from './placaPropriedades.ts';

const familiaPlaca = (id = 'fam_inc_placa_saida'): Familia => structuredClone(familiaDaBiblioteca(id) as Familia);

const componente = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', ...extra,
});

function loja(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('pt'));
  s.exec({ type: 'upsertFamily', family: familiaPlaca('fam_inc_placa_saida') });
  s.exec({ type: 'upsertFamily', family: familiaPlaca('fam_inc_placa_extintor') });
  s.exec({ type: 'upsertFamily', family: structuredClone(FAMILIA_ARMARIO) });
  s.exec({ type: 'addComponent', component: componente('p1', 'fam_inc_placa_saida', { order: 1, values: { texto: 'SAIDA', texto2: 'EXIT' } }) });
  s.exec({ type: 'addComponent', component: componente('p2', 'fam_inc_placa_saida', { order: 2 }) });
  s.exec({ type: 'addComponent', component: componente('p3', 'fam_inc_placa_saida', { order: 3, values: { conteudo: 'extintor', texto: 'EXTINTOR' } }) });
  s.exec({ type: 'addComponent', component: componente('p4', 'fam_inc_placa_extintor', { order: 4 }) });
  return s;
}

describe('painel da placa: ações puras', () => {
  it('família salva sem um conteúdo mais novo ganha a opção antes de gravar, sem mexer nas placas existentes', () => {
    const store = loja();
    const antiga = familiaPlaca();
    antiga.parametros = antiga.parametros.map((p) => (p.id === 'conteudo' ? { ...p, padrao: 'saida_direita', opcoes: p.opcoes!.filter((o) => o.valor !== 'hidrante' && o.valor !== 'saida_sem_seta') } : p));
    store.exec({ type: 'upsertFamily', family: antiga });
    const alvo = Object.values(store.project.elements).find((e) => e.kind === 'component' && e.familyId === antiga.id)!;
    completarConteudosDaPlaca(store, [alvo.id], 'hidrante');
    const conteudo = store.project.componentFamilies![antiga.id]!.parametros.find((p) => p.id === 'conteudo')!;
    expect(conteudo.opcoes!.map((o) => o.valor)).toEqual(expect.arrayContaining(['hidrante', 'saida_sem_seta']));
    expect(conteudo.padrao).toBe('saida_direita');
    expect(store.project.elements[alvo.id]).toBe(alvo);
  });

  it('reconhece só as famílias de placa e escolhe o tamanho padrão ou livre', () => {
    expect(ehFamiliaPlaca(familiaPlaca())).toBe(true);
    expect(ehFamiliaPlaca(structuredClone(FAMILIA_ARMARIO))).toBe(false);
    expect(tamanhoPresetDe(250, 160)).toBe('250x160');
    expect(tamanhoPresetDe(1000, 500)).toBe('1000x500');
    expect(tamanhoPresetDe(333, 111)).toBe('livre');
  });

  it('"placas iguais" são as da mesma família e do mesmo conteúdo, sem a própria placa', () => {
    const s = loja();
    const fonte = s.project.elements['p1'] as Component;
    expect(placasIguais(s.project, fonte).map((c) => c.id)).toEqual(['p2']);
  });

  it('aplica texto principal e segunda linha às placas iguais numa transação e não toca nas de outro conteúdo/família', () => {
    const s = loja();
    expect(aplicarTextoPlacaTodasIguais(s, ['p1'])).toBe(1);
    const p2 = s.project.elements['p2'] as Component;
    expect(p2.values?.texto).toBe('SAIDA');
    expect(p2.values?.texto2).toBe('EXIT');
    expect((s.project.elements['p3'] as Component).values).toMatchObject({ texto: 'EXTINTOR', conteudo: 'extintor' });
    expect((s.project.elements['p4'] as Component).values).toBeUndefined();
    expect(aplicarTextoPlacaTodasIguais(s, ['p1'])).toBe(0);
    s.undo();
    expect((s.project.elements['p2'] as Component).values).toBeUndefined();
  });

  it('aplica L e A (mm) às placas selecionadas com uma transação de desfazer', () => {
    const s = loja();
    expect(aplicarTamanhoPlaca(s, ['p1', 'p2'], 250.4, 160.6)).toBe(true);
    expect((s.project.elements['p1'] as Component).values).toMatchObject({ L: 250.4, A: 160.6 });
    expect((s.project.elements['p2'] as Component).values).toMatchObject({ L: 250.4, A: 160.6 });
    expect((s.project.elements['p3'] as Component).values).toEqual({ conteudo: 'extintor', texto: 'EXTINTOR' });
    s.undo();
    expect((s.project.elements['p1'] as Component).values).toMatchObject({ texto: 'SAIDA', texto2: 'EXIT' });
  });
});
