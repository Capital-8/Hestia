import { describe, expect, it } from 'vitest';
import { diagnosticarRede } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, ProjectStore, type Project } from '@hestia/model';
import { ligarTodasAsPortas } from './ligarTodas.ts';
import { ligacoesAbertas } from './tuboApoio.ts';

/* "Ligar todas as portas" leva as torneiras, os misturadores e a ducha higiênica às prumadas próximas de água fria e quente. */

function ambiente(store: ProjectStore, levelId: string) {
  return {
    project: () => store.project,
    exec: (c: Parameters<typeof store.exec>[0]) => store.exec(c),
    transaction: (l: string, fn: () => void) => store.transaction(l, fn),
    say: () => {}, done: () => {}, levelId: () => levelId, selection: () => [], setSelection: () => {},
    gridStep: () => 0.1, metersPerPixel: () => 0.01, options: () => ({} as never),
  };
}

const erros = (p: Project): string[] =>
  diagnosticarRede(p).filter((d) => ['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida'].includes(d.codigo)).map((d) => `${d.codigo}:${d.motivo ?? ''}`);

const CASOS: ReadonlyArray<readonly [string, string, number]> = [
  ['fam_torneira_lavatorio', 'baixa', 1],
  ['fam_torneira_parede', 'lavatorio', 1],
  ['fam_misturador_lavatorio', 'mono_baixo', 2],
  ['fam_misturador_lavatorio', 'tres_furos', 2],
  ['fam_misturador_parede', 'volantes', 2],
  ['fam_ducha_higienica', 'fria', 1],
  ['fam_ducha_higienica', 'misturador', 2],
];

describe('Ligar todas as portas: metais de banheiro avulsos', () => {
  it.each(CASOS)('%s (%s) liga %i ponto(s) sem pendência', (id, tipo, n) => {
    const lv = 'lv_0';
    const f = familiaDaBiblioteca(id)!;
    const store = new ProjectStore(createEmptyProject('metais'));
    for (const x of [f, familiaDaBiblioteca('fam_prumada_af')!, familiaDaBiblioteca('fam_prumada_aq')!]) store.exec({ type: 'upsertFamily', family: structuredClone(x) });
    store.exec({ type: 'addComponent', component: { id: 'm1', kind: 'component', familyId: id, typeId: tipo, levelId: lv, x: 2, y: 1, z: 0, rotation: 0, mirrored: false, mark: 'M1' } });
    const prumada = (familyId: string, dn: number, x: number, y: number): void => {
      store.exec({ type: 'addComponent', component: { id: `pr_${familyId}`, kind: 'component', familyId, typeId: `dn${dn}`, levelId: lv, x, y, z: 0, rotation: 0, mirrored: false, values: { DN: dn, L: dn, P: dn, A: 1000 }, mark: '' } });
    };
    prumada('fam_prumada_af', 25, 2.6, 1.6);
    prumada('fam_prumada_aq', 22, 1.6, 1.8);
    const res = ligarTodasAsPortas(ambiente(store, lv) as never, { ids: ['m1'] });
    expect(res, JSON.stringify(res)).toMatchObject({ ligadas: n, pendentes: 0 });
    expect(ligacoesAbertas(store.project).filter((l) => l.componentId === 'm1')).toEqual([]);
    expect(erros(store.project)).toEqual([]);
  });
});
