import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  type Component,
  type Familia,
  type Id,
  type Ligacao,
} from '@hestia/model';
import { diagnosticarRede } from './diagnosticoRede.ts';
import { resolverComponente } from './instancia.ts';
import { ligacaoNoMundo, type LigacaoNoMundo } from './ligacoesEncaixe.ts';
import { trechoDeTubo } from './orientarSegmento.ts';
import { planejarEncaixeDoTuboNaPorta, planejarTrocaDeDnDaPeca, planejarTrocaDeDnDaPorta } from './trocaDnPeca.ts';

/*
 * Encaixe automático de bitola em QUALQUER porta de ligação (conector): o tubo mantém o DN, a porta mantém (ou muda) o DN dela e entram
 * reduções/ampliações junto da porta. Os valores esperados são literais (DN do catálogo e número de peças), nunca calculados pelo motor.
 */

const TUBO_ESGOTO = 'fam_tubo_esgoto';
const RED_ESGOTO = 'fam_esgoto_reducao';
const TUBO_SOLDAVEL = 'fam_pvc_soldavel_tubo_corte';
const RED_SOLDAVEL = 'fam_pvc_soldavel_luva_reducao';
const FAM_APARELHO = 'fam_teste_entrada_1_2';
const RED_APARELHO = 'fam_teste_red_20_15';

function garantir(store: ProjectStore, id: Id): Familia {
  const fam = store.project.componentFamilies?.[id] ?? familiaDaBiblioteca(id);
  if (!fam) throw new Error(`Família ausente na biblioteca: ${id}`);
  if (!store.project.componentFamilies?.[id]) store.exec({ type: 'upsertFamily', family: structuredClone(fam) });
  return store.project.componentFamilies?.[id] ?? fam;
}

/** Família de aparelho de teste: uma entrada de água cujo diâmetro é o `DN` da instância (1/2" = DN 15 e DN 20/25). */
function familiaAparelho(): Familia {
  const base = familiaDaBiblioteca('fam_ralo')!;
  const ligacao: Ligacao = {
    id: 'agua',
    nome: 'Entrada de água',
    dominio: 'agua_fria',
    secao: 'redonda',
    posicao: ['0', '0', '0'],
    direcao: ['0', '0', '1'],
    diametro: 'DN',
    fluxo: 'entrada',
  };
  return {
    ...structuredClone(base),
    id: FAM_APARELHO,
    nome: 'Aparelho com entrada de água (teste)',
    categoria: 'loucas',
    ligacoes: [ligacao],
    parametros: [
      ...base.parametros,
      { id: 'DN', nome: 'Diâmetro nominal', tipo: 'enum', escopo: 'tipo', padrao: 20, grupo: 'Bitola', opcoes: [{ valor: 15, rotulo: 'DN 15' }, { valor: 20, rotulo: 'DN 20' }, { valor: 25, rotulo: 'DN 25' }] },
    ],
    tipos: [
      { id: 'entrada15', nome: 'Entrada 1/2" (DN 15)', valores: { DN: 15, L: 100, P: 100, A: 20 } },
      { id: 'entrada20', nome: 'Entrada DN 20', valores: { DN: 20, L: 100, P: 100, A: 20 } },
      { id: 'entrada25', nome: 'Entrada DN 25', valores: { DN: 25, L: 100, P: 100, A: 20 } },
    ],
    tipoPadrao: 'entrada20',
  };
}

/** Redução de teste 20 × 15 (o catálogo real não tem o par 1/2"–3/4"): duas bocas lisas, diâmetros DN/DN2. */
function familiaReducao20x15(): Familia {
  const base = familiaDaBiblioteca(RED_SOLDAVEL)!;
  return {
    ...structuredClone(base),
    id: RED_APARELHO,
    nome: 'Redução 20 x 15 (teste)',
    descricao: 'Peça de teste; valores típicos de mercado (conferir).',
    parametros: [
      { id: 'DN', nome: 'Diâmetro nominal maior', tipo: 'enum', escopo: 'tipo', padrao: 20, grupo: 'Bitola', opcoes: [{ valor: 20, rotulo: 'DN 20' }] },
      { id: 'DN2', nome: 'Diâmetro nominal menor', tipo: 'enum', escopo: 'tipo', padrao: 15, grupo: 'Bitola', opcoes: [{ valor: 15, rotulo: 'DN 15' }] },
      { id: 'L', nome: 'Comprimento', tipo: 'comprimento', escopo: 'instancia', padrao: 20, grupo: 'Dimensões' },
      { id: 'A', nome: 'Altura', tipo: 'comprimento', escopo: 'instancia', padrao: 20, grupo: 'Dimensões' },
      { id: 'P', nome: 'Profundidade', tipo: 'comprimento', escopo: 'instancia', padrao: 20, grupo: 'Dimensões' },
    ],
    tipos: [{ id: 'r20_15', nome: 'Redução 20 x 15', valores: { DN: 20, DN2: 15, L: 20, A: 20, P: 20 } }],
    tipoPadrao: 'r20_15',
    pecas: [],
    ferragens: [],
    corpos: [],
    conectores: [],
    planos: [],
    escolhas: [],
    ligacoes: [
      { id: 'a', nome: 'Bolsa maior', dominio: 'agua_fria', secao: 'redonda', posicao: ['0', '0', '0'], direcao: ['0', '0', '-1'], diametro: 'DN', fluxo: 'ambos' },
      { id: 'b', nome: 'Bolsa menor', dominio: 'agua_fria', secao: 'redonda', posicao: ['0', '0', '20'], direcao: ['0', '0', '1'], diametro: 'DN2', fluxo: 'ambos' },
    ],
  };
}

function addComponente(store: ProjectStore, id: Id, famId: Id, values: Record<string, number>, x: number, y: number, z: number, typeId: string | null = null): Component {
  store.exec({
    type: 'addComponent',
    component: { id, kind: 'component', familyId: famId, typeId, levelId: 'lv_0', x, y, z, rotation: 0, inclinacao: [0, 0], mirrored: false, mark: '', values },
  });
  return store.project.elements[id] as Component;
}

function portaDo(store: ProjectStore, componenteId: Id, ligacaoId: string): LigacaoNoMundo {
  const comp = store.project.elements[componenteId] as Component;
  const porta = (resolverComponente(store.project, comp).ligacoes ?? []).map((l) => ligacaoNoMundo(l, comp)).find((l) => l.id === ligacaoId);
  if (!porta) throw new Error(`Porta ${ligacaoId} ausente no componente ${componenteId}`);
  return porta;
}

/** Cria um tubo reto que termina na porta (a ponta no mundo coincide com a boca) e devolve o id do conector dessa ponta. */
function criarTuboAtePorta(store: ProjectStore, id: Id, famTuboId: Id, dn: number, porta: LigacaoNoMundo): { tuboId: Id; ligacaoTubo: string } {
  const fam = garantir(store, famTuboId);
  const d = porta.direcaoMundo;
  const longe: [number, number, number] = [porta.posicaoMundo[0] + d[0] * 2, porta.posicaoMundo[1] + d[1] * 2, porta.posicaoMundo[2] + d[2] * 2];
  const tubo = trechoDeTubo(longe, porta.posicaoMundo, fam, dn, { id, levelId: 'lv_0' });
  if (!tubo) throw new Error('Falha ao criar o tubo do fixture');
  store.exec({ type: 'addComponent', component: tubo });
  const t = resolverComponente(store.project, tubo).ligacoes ?? [];
  const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
  const noMundo = t.map((l) => ligacaoNoMundo(l, tubo));
  const maisPerto = [...noMundo].sort((a, b) => dist(a.posicaoMundo, porta.posicaoMundo) - dist(b.posicaoMundo, porta.posicaoMundo))[0]!;
  return { tuboId: id, ligacaoTubo: maisPerto.id };
}

const componentes = (store: ProjectStore): Component[] => Object.values(store.project.elements).filter(isComponent);
const pecasDe = (store: ProjectStore, famId: Id): Component[] => componentes(store).filter((c) => c.familyId === famId);
const comprimento = (store: ProjectStore, id: Id): number => Number((store.project.elements[id] as Component).values?.L);
const estruturais = (store: ProjectStore): string[] =>
  diagnosticarRede(store.project)
    .filter((d) => d.codigo === 'conexao_afastada' || d.codigo === 'incompativel' || d.codigo === 'conexoes_coladas' || d.codigo === 'conexao_invalida')
    .map((d) => `${d.codigo}:${d.elementId}`);

describe('encaixe automático de DN em qualquer porta de ligação', () => {
  it('tubo DN 40 ligado ao ralo com saída DN 50: entra uma ampliação 40 → 50 na porta e o tubo mantém o DN', () => {
    const store = new ProjectStore(createEmptyProject('teste-encaixe-ralo'));
    garantir(store, TUBO_ESGOTO);
    garantir(store, 'fam_ralo');
    const ralo = addComponente(store, 'ralo_1', 'fam_ralo', { L: 100, P: 100, A: 20 }, 2, 2, 0, 'ralo100');
    const porta = portaDo(store, ralo.id, 'esgoto');
    const { tuboId, ligacaoTubo } = criarTuboAtePorta(store, 'tb_ralo', TUBO_ESGOTO, 40, porta);
    const antes = comprimento(store, tuboId);

    const plano = planejarEncaixeDoTuboNaPorta(store.project, { componenteId: ralo.id, ligacaoId: 'esgoto' }, tuboId, ligacaoTubo);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(1);
    store.transaction('Encaixar tubo no ralo', () => {
      for (const c of plano.comandos) store.exec(c);
    });

    const reds = pecasDe(store, RED_ESGOTO);
    expect(reds).toHaveLength(1);
    expect(reds[0]!.values).toMatchObject({ DN: 50, DN2: 40 });
    expect((store.project.elements[ralo.id] as Component).ligacoes?.esgoto?.componenteId).toBe(reds[0]!.id);
    expect((store.project.elements[tuboId] as Component).ligacoes?.[ligacaoTubo]?.componenteId).toBe(reds[0]!.id);
    expect((store.project.elements[tuboId] as Component).values?.DN).toBe(40);
    expect(comprimento(store, tuboId)).toBeLessThan(antes);
    expect(estruturais(store)).toEqual([]);
  });

  it('tubo DN 20 ligado a aparelho com entrada 1/2" (DN 15): entra a redução 20 → 15 e o tubo mantém o DN', () => {
    const store = new ProjectStore(createEmptyProject('teste-encaixe-aparelho'));
    garantir(store, TUBO_SOLDAVEL);
    store.exec({ type: 'upsertFamily', family: structuredClone(familiaAparelho()) });
    store.exec({ type: 'upsertFamily', family: familiaReducao20x15() });
    store.exec({ type: 'setTipoTubulacaoEdicao', tipoId: 'pvc_soldavel', edicao: { regras: { reducao: RED_APARELHO } } });
    const aparelho = addComponente(store, 'ap_1', FAM_APARELHO, { DN: 15, L: 100, P: 100, A: 20 }, 1, 1, 0.2, 'entrada15');
    const porta = portaDo(store, aparelho.id, 'agua');
    const { tuboId, ligacaoTubo } = criarTuboAtePorta(store, 'tb_ap', TUBO_SOLDAVEL, 20, porta);

    const plano = planejarEncaixeDoTuboNaPorta(store.project, { componenteId: aparelho.id, ligacaoId: 'agua' }, tuboId, ligacaoTubo);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(1);
    store.transaction('Encaixar tubo no aparelho', () => {
      for (const c of plano.comandos) store.exec(c);
    });

    const reds = pecasDe(store, RED_APARELHO);
    expect(reds).toHaveLength(1);
    expect(reds[0]!.values).toMatchObject({ DN: 20, DN2: 15 });
    expect((store.project.elements[aparelho.id] as Component).ligacoes?.agua?.componenteId).toBe(reds[0]!.id);
    expect((store.project.elements[tuboId] as Component).values?.DN).toBe(20);
    expect(estruturais(store)).toEqual([]);
  });

  it('trocar o DN da entrada de um aparelho com tubo ligado insere as reduções e mantém o DN do tubo', () => {
    const store = new ProjectStore(createEmptyProject('teste-dn-aparelho'));
    garantir(store, TUBO_SOLDAVEL);
    garantir(store, RED_SOLDAVEL);
    store.exec({ type: 'upsertFamily', family: structuredClone(familiaAparelho()) });
    const aparelho = addComponente(store, 'ap_2', FAM_APARELHO, { DN: 20, L: 100, P: 100, A: 20 }, 1, 1, 0.2, 'entrada20');
    const porta = portaDo(store, aparelho.id, 'agua');
    const { tuboId, ligacaoTubo } = criarTuboAtePorta(store, 'tb_ap2', TUBO_SOLDAVEL, 20, porta);
    const tuboComp = store.project.elements[tuboId] as Component;
    store.exec({ type: 'connectComponents', a: aparelho.id, ligacaoA: 'agua', b: tuboId, ligacaoB: ligacaoTubo });
    expect((store.project.elements[tuboId] as Component).ligacoes?.[ligacaoTubo]?.componenteId).toBe(aparelho.id);

    const plano = planejarTrocaDeDnDaPeca(store.project, aparelho.id, 25);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(1);
    store.transaction('Trocar DN da entrada', () => {
      for (const c of plano.comandos) store.exec(c);
    });

    const atual = store.project.elements[aparelho.id] as Component;
    expect(atual.values?.DN).toBe(25);
    const reds = pecasDe(store, RED_SOLDAVEL);
    expect(reds).toHaveLength(1);
    // A luva de redução soldável do catálogo é de bitola composta: o par 25 x 20 é o código 450.
    expect(reds[0]!.values).toMatchObject({ COD: 450 });
    expect((store.project.elements[tuboId] as Component).values?.DN).toBe(20);
    expect(comprimento(store, tuboId)).toBeLessThan(Number(tuboComp.values?.L));
    expect(estruturais(store)).toEqual([]);
  });

  it('a mesma troca pela porta (componente + conector) devolve o mesmo plano', () => {
    const store = new ProjectStore(createEmptyProject('teste-dn-porta'));
    garantir(store, TUBO_SOLDAVEL);
    garantir(store, RED_SOLDAVEL);
    store.exec({ type: 'upsertFamily', family: structuredClone(familiaAparelho()) });
    const aparelho = addComponente(store, 'ap_3', FAM_APARELHO, { DN: 20, L: 100, P: 100, A: 20 }, 1, 1, 0.2, 'entrada20');
    const porta = portaDo(store, aparelho.id, 'agua');
    const { tuboId, ligacaoTubo } = criarTuboAtePorta(store, 'tb_ap3', TUBO_SOLDAVEL, 20, porta);
    store.exec({ type: 'connectComponents', a: aparelho.id, ligacaoA: 'agua', b: tuboId, ligacaoB: ligacaoTubo });

    const plano = planejarTrocaDeDnDaPorta(store.project, aparelho.id, 'agua', 25);
    expect(plano.ok, plano.motivo).toBe(true);
    expect(plano.reducoes).toBe(1);
    store.transaction('Trocar DN pela porta', () => {
      for (const c of plano.comandos) store.exec(c);
    });
    expect(pecasDe(store, RED_SOLDAVEL)).toHaveLength(1);
    expect((store.project.elements[aparelho.id] as Component).values?.DN).toBe(25);
    expect((store.project.elements[tuboId] as Component).values?.DN).toBe(20);
    expect(estruturais(store)).toEqual([]);
  });

  it('tubo com o mesmo DN da porta não gera peça nenhuma', () => {
    const store = new ProjectStore(createEmptyProject('teste-encaixe-mesmo-dn'));
    garantir(store, TUBO_ESGOTO);
    garantir(store, 'fam_ralo');
    const ralo = addComponente(store, 'ralo_2', 'fam_ralo', { L: 100, P: 100, A: 20 }, 2, 2, 0, 'ralo100');
    const porta = portaDo(store, ralo.id, 'esgoto');
    const { tuboId, ligacaoTubo } = criarTuboAtePorta(store, 'tb_ralo2', TUBO_ESGOTO, 50, porta);

    const plano = planejarEncaixeDoTuboNaPorta(store.project, { componenteId: ralo.id, ligacaoId: 'esgoto' }, tuboId, ligacaoTubo);
    expect(plano.ok).toBe(true);
    expect(plano.reducoes).toBe(0);
    expect(plano.comandos).toEqual([]);
  });
});
