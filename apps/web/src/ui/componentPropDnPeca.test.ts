import { describe, expect, it } from 'vitest';
import { ligacaoNoMundo, posicaoDaPontaNaBolsa, posicionarConexao, resolverComponente, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component, type Id } from '@hestia/model';
import { pecaComDn, trocarDnPeloPainel, trocarTipoPeloPainel } from './componentPropBitola.ts';

/* Painel de propriedades: editar o DN de uma peça em linha passa pelo motor de rede (tubo mantém o DN e entram reduções). */

const SOL = 'fam_pvc_soldavel_tubo_corte';
const RED = 'fam_pvc_soldavel_luva_reducao';
const GAVETA = 'fam_agua_fria_registro_gaveta';

function fixture(): { store: ProjectStore; peca: Component; tuboA: Id; tuboB: Id } {
  const store = new ProjectStore(createEmptyProject('teste-painel-dn-peca'));
  const famTubo = familiaDaBiblioteca(SOL)!;
  const famPeca = familiaDaBiblioteca(GAVETA)!;
  store.exec({ type: 'upsertFamily', family: structuredClone(famTubo) });
  store.exec({ type: 'upsertFamily', family: structuredClone(famPeca) });
  const centro: [number, number, number] = [2, 1, 1];
  const dirA: [number, number, number] = [-1, 0, 0];
  const dirB: [number, number, number] = [1, 0, 0];
  const pos = posicionarConexao(famPeca, centro, { tipo: 'luva', familiaId: famPeca.id, direcoes: [dirA, dirB], diametros: [20, 20] })!;
  store.exec({
    type: 'addComponent',
    component: { id: 'pc_1', kind: 'component', familyId: famPeca.id, typeId: null, levelId: 'lv_0', x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, inclinacao: pos.inclinacao, mirrored: false, mark: 'PC-01', values: pos.values },
  });
  const peca = store.project.elements.pc_1 as Component;
  const portas = (resolverComponente(store.project, peca).ligacoes ?? []).map((l) => ligacaoNoMundo(l, peca));
  const alvo = (id: string): [number, number, number] => {
    const p = portas.find((l) => l.id === id)!;
    return p.encaixe?.tipo === 'bolsa' && p.encaixe.profundidade > 0 ? posicaoDaPontaNaBolsa(p) : p.posicaoMundo;
  };
  const tA = trechoDeTubo([0, 1, 1], alvo(pos.ligacoes[0]!), famTubo, 20, { id: 'tb_a', levelId: 'lv_0' })!;
  const tB = trechoDeTubo(alvo(pos.ligacoes[1]!), [4, 1, 1], famTubo, 20, { id: 'tb_b', levelId: 'lv_0' })!;
  store.exec({ type: 'addComponent', component: { ...tA, typeId: null } });
  store.exec({ type: 'addComponent', component: { ...tB, typeId: null } });
  store.exec({ type: 'connectComponents', a: 'pc_1', ligacaoA: pos.ligacoes[0]!, b: 'tb_a', ligacaoB: famTubo.ligacoes![1]!.id });
  store.exec({ type: 'connectComponents', a: 'pc_1', ligacaoA: pos.ligacoes[1]!, b: 'tb_b', ligacaoB: famTubo.ligacoes![0]!.id });
  return { store, peca: store.project.elements.pc_1 as Component, tuboA: 'tb_a', tuboB: 'tb_b' };
}

const len = (store: ProjectStore, id: Id): number => Number((store.project.elements[id] as Component).values?.L);
const reducoes = (store: ProjectStore): Component[] => Object.values(store.project.elements).filter(isComponent).filter((c) => c.familyId === RED);

describe('painel: DN de peça em linha', () => {
  it('registro DN 20 → DN 25: o painel trata, entram 2 reduções, os tubos encurtam e o desfazer volta tudo', () => {
    const { store, peca, tuboA, tuboB } = fixture();
    expect(pecaComDn(store.project, [peca])?.id).toBe('pc_1');
    const antes = JSON.stringify(store.project);
    const lenA = len(store, tuboA);
    const lenB = len(store, tuboB);

    const r = trocarDnPeloPainel(store, [peca], 25);
    expect(r.tratado).toBe(true);
    expect(r.recusa).toBeUndefined();
    expect(r.mensagem).toContain('DN 25');
    expect((store.project.elements.pc_1 as Component).values?.DN).toBe(25);
    expect(reducoes(store)).toHaveLength(2);
    expect(len(store, tuboA)).toBeLessThan(lenA);
    expect(len(store, tuboB)).toBeLessThan(lenB);

    store.undo();
    expect(JSON.stringify(store.project)).toBe(antes);
  });

  it('pelo seletor de tipo (dn25) a peça também passa pelo motor; DN fora da peça é recusado sem gravar', () => {
    const { store, peca } = fixture();
    const familia = store.project.componentFamilies![GAVETA]!;
    const r = trocarTipoPeloPainel(store, [peca], familia, 'dn25');
    expect(r.tratado).toBe(true);
    expect(reducoes(store)).toHaveLength(2);
    store.undo();

    const invalido = trocarDnPeloPainel(store, [store.project.elements.pc_1 as Component], 63);
    expect(invalido.tratado).toBe(true);
    expect(invalido.recusa).toContain('não possui DN 63');
    expect((store.project.elements.pc_1 as Component).values?.DN).toBe(20);
  });

  // premissa atualizada: liberado pelo dono 11/12
  it('tubo genérico sem tipo é tratado: o motor encaixa a redução na ponta ligada', () => {
    const store = new ProjectStore(createEmptyProject('t'));
    store.exec({ type: 'upsertFamily', family: familiaDaBiblioteca('fam_tubo_esgoto')! });
    const a = trechoDeTubo([0, 0, 0.5], [1, 0, 0.5], { id: 'fam_tubo_esgoto' }, 100, { id: 't0', levelId: 'lv_0' })!;
    const b = trechoDeTubo([1, 0, 0.5], [2, 0, 0.5], { id: 'fam_tubo_esgoto' }, 100, { id: 't1', levelId: 'lv_0' })!;
    store.exec({ type: 'addComponent', component: a });
    store.exec({ type: 'addComponent', component: b });
    store.exec({ type: 'connectComponents', a: 't0', ligacaoA: 'b', b: 't1', ligacaoB: 'a' });
    const t = store.project.elements.t0 as Component;
    expect(pecaComDn(store.project, [t])).toBeNull();
    expect(trocarDnPeloPainel(store, [t], 75).tratado).toBe(true);
    expect((store.project.elements.t0 as Component).values?.DN).toBe(75);
    const reducoesGenericas = Object.values(store.project.elements).filter(isComponent).filter((c) => c.familyId === 'fam_esgoto_reducao');
    expect(reducoesGenericas.length).toBeGreaterThanOrEqual(1);
  });
});
