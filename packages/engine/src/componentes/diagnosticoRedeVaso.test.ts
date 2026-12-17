import { createEmptyProject, familiaDaBiblioteca, ProjectStore, type Component, type Familia, type Id } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { diagnosticarRede } from './diagnosticoRede.ts';
import { resolverComponente } from './instancia.ts';
import { ligacaoNoMundo } from './ligacoesEncaixe.ts';
import { trechoDeTubo } from './orientarSegmento.ts';
import { planejarEncaixeDoTuboNaPorta } from './trocaDnPeca.ts';

/*
 * Tubo da família tipada (do catálogo) numa porta de aparelho: a conexão é pelo DN NOMINAL, não pelo diâmetro externo. O tubo
 * DN 100 da Krona tem 101,6 mm de diâmetro externo e a porta de esgoto do vaso declara DN 100; os dois são compatíveis.
 * DN diferente (75 contra 100) continua incompatível até entrar a redução, que é o encaixe automático da porta.
 */

const KRONA = 'fam_pvc_esgoto_tubo_corte';
const VASO = 'fam_vaso_sanitario';

function garantir(store: ProjectStore, id: Id): Familia {
  const fam = store.project.componentFamilies?.[id] ?? familiaDaBiblioteca(id);
  if (!fam) throw new Error(`Família ausente na biblioteca: ${id}`);
  if (!store.project.componentFamilies?.[id]) store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  return store.project.componentFamilies?.[id] ?? fam;
}

/** Vaso padrão com um tubo Krona de `dn` terminando na porta de esgoto, já conectado. */
function projetoComTuboNaPortaDoVaso(dn: number): { store: ProjectStore; vasoId: Id; portaId: string; tuboId: Id; ligacaoTubo: string } {
  const store = new ProjectStore(createEmptyProject(`krona-vaso-${dn}`));
  garantir(store, KRONA);
  garantir(store, VASO);
  store.exec({
    type: 'addComponent',
    component: {
      id: 'vaso_1',
      kind: 'component',
      familyId: VASO,
      typeId: 'vaso360',
      levelId: 'lv_0',
      x: 0,
      y: 0,
      z: 0.6,
      rotation: 0,
      mirrored: false,
      values: { L: 360, P: 700, A: 400, hB: 200 },
      mark: 'VS-1',
    },
  });
  const vaso = store.project.elements.vaso_1 as Component;
  const porta = resolverComponente(store.project, vaso).ligacoes?.find((l) => l.dominio === 'esgoto');
  if (!porta) throw new Error('vaso sem porta de esgoto');
  const portaMundo = ligacaoNoMundo(porta, vaso);
  const [x, y, z] = portaMundo.posicaoMundo;
  const tubo = trechoDeTubo([x, y, z - 2], [x, y, z], { id: KRONA }, dn, { id: 't0', levelId: 'lv_0' });
  if (!tubo) throw new Error('falha ao criar o tubo');
  store.exec({ type: 'addComponent', component: tubo });
  const compTubo = store.project.elements.t0 as Component;
  const ponta = (resolverComponente(store.project, compTubo).ligacoes ?? [])
    .map((l) => ligacaoNoMundo(l, compTubo))
    .sort((a, b) => b.posicaoMundo[2] - a.posicaoMundo[2])[0];
  if (!ponta) throw new Error('tubo sem ponta');
  store.exec({ type: 'connectComponents', a: 't0', ligacaoA: ponta.id, b: 'vaso_1', ligacaoB: porta.id });
  return { store, vasoId: vaso.id, portaId: porta.id, tuboId: 't0', ligacaoTubo: ponta.id };
}

const estruturais = (store: ProjectStore): string[] =>
  diagnosticarRede(store.project)
    .filter((d) => d.codigo === 'incompativel' || d.codigo === 'conexao_afastada' || d.codigo === 'conexoes_coladas' || d.codigo === 'conexao_invalida' || d.codigo === 'dn_incoerente')
    .map((d) => `${d.codigo}:${d.elementId}`);

describe('do catálogo na porta do vaso: compatibilidade pelo DN nominal', () => {
  it('DN 100 com porta DN 100: compatível, sem redução', () => {
    const { store, vasoId, portaId, tuboId, ligacaoTubo } = projetoComTuboNaPortaDoVaso(100);
    expect(estruturais(store)).toEqual([]);

    const plano = planejarEncaixeDoTuboNaPorta(store.project, { componenteId: vasoId, ligacaoId: portaId }, tuboId, ligacaoTubo);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(0);
    expect(plano.comandos).toEqual([]);
  });

  it('DN 75 com porta DN 100: entra uma redução na porta e a rede fica coerente', () => {
    const { store, vasoId, portaId, tuboId, ligacaoTubo } = projetoComTuboNaPortaDoVaso(75);
    expect(estruturais(store)).toContain('incompativel:t0');

    const plano = planejarEncaixeDoTuboNaPorta(store.project, { componenteId: vasoId, ligacaoId: portaId }, tuboId, ligacaoTubo);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(1);
    store.transaction('Encaixar tubo do catálogo no vaso', () => {
      for (const c of plano.comandos) store.exec(c);
    });

    const reducoes = Object.values(store.project.elements).filter((e) => e.kind === 'component' && e.familyId === 'fam_pvc_esgoto_reducao_excentrica');
    expect(reducoes).toHaveLength(1);
    expect((store.project.elements[tuboId] as Component).values?.DN).toBe(75);
    expect(estruturais(store)).toEqual([]);
  });
});
