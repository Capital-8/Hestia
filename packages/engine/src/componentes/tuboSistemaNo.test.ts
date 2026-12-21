import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, validateProject, type Component } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { avaliarDerivacao, avaliarEncontro, posicionarConexao, type ConexaoEncontro, type TrechoEncontro } from './conexoesAutomaticas.ts';
import { nosSemPeca } from './conexoesDoCatalogo.ts';
import { diagnosticarRede } from './diagnosticoRede.ts';
import { planejarMovimentoLigado } from './movimentoLigado.ts';
import { trechoDeTubo, type PontoSegmento } from './orientarSegmento.ts';
import { resolverNo } from './resolvedorNo.ts';
import { TIPOS_TUBULACAO } from './tiposTubulacao.ts';
import { planejarTrocaDeBitola } from './trocaBitola.ts';

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const AGUA_LEGADO = 'fam_tubo_agua_fria';
const ESGOTO_LEGADO = 'fam_tubo_esgoto';
const REDUCAO_AGUA = 'fam_pvc_soldavel_luva_reducao';

type V3 = [number, number, number];

function novaFamilias(...ids: string[]): ProjectStore {
  const store = new ProjectStore(createEmptyProject('tubo-sistema'));
  for (const id of ids) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  }
  return store;
}

function poeTubo(store: ProjectStore, id: string, familaId: string, dn: number, a: V3, b: V3): Component {
  const c = trechoDeTubo(a as PontoSegmento, b as PontoSegmento, { id: familaId }, dn, { id, levelId: 'lv_0' });
  if (!c) throw new Error('trecho nulo');
  store.exec({ type: 'addComponent', component: c });
  return store.project.elements[id] as Component;
}

/** Projeto legado com um nó misto gravado à mão (água fria ligada direto a esgoto, sem passar pelos comandos de conexão). */
function projetoLegadoMisto(): { store: ProjectStore; agua: Component; esgoto: Component } {
  const store = novaFamilias(AGUA_LEGADO, ESGOTO_LEGADO);
  const agua = poeTubo(store, 'agua', AGUA_LEGADO, 50, [0, 0, 0.5], [1, 0, 0.5]);
  const esgoto = poeTubo(store, 'esgoto', ESGOTO_LEGADO, 50, [1, 0, 0.5], [2, 0, 0.5]);
  const elements = { ...store.project.elements };
  const aguaMisto: Component = { ...agua, ligacoes: { b: { componenteId: 'esgoto', ligacaoId: 'a' } } };
  const esgotoMisto: Component = { ...esgoto, ligacoes: { a: { componenteId: 'agua', ligacaoId: 'b' } } };
  elements.agua = aguaMisto;
  elements.esgoto = esgotoMisto;
  return { store: new ProjectStore({ ...store.project, elements }), agua: aguaMisto, esgoto: esgotoMisto };
}

describe('resolvedor de nó: sistemas diferentes nunca formam nó', () => {
  it('encontro e derivação de água fria com esgoto devolvem sem_solucao sistemas_diferentes, mesmo com pontas coincidentes', () => {
    const tipo = TIPOS_TUBULACAO.find((t) => t.id === 'pvc_soldavel')!;
    const s = resolverNo({
      tipo,
      no: {
        tipo: 'encontro',
        trechos: [
          { direcao: [1, 0, 0], dn: 25, dominio: 'agua_fria' },
          { direcao: [-1, 0, 0], dn: 25, dominio: 'esgoto' },
        ],
      },
    });
    expect(s).toMatchObject({ status: 'sem_solucao', codigo: 'sistemas_diferentes' });
    const d = resolverNo({
      tipo,
      no: {
        tipo: 'derivacao',
        principal: { rumoA: [1, 0, 0], rumoB: [-1, 0, 0], dn: 25, dominio: 'agua_fria' },
        ramal: { direcao: [0, 1, 0], dn: 25, dominio: 'esgoto' },
      },
    });
    expect(d).toMatchObject({ status: 'sem_solucao', codigo: 'sistemas_diferentes' });
  });

  it('avaliarEncontro e avaliarDerivacao não geram peça entre sistemas diferentes, mas continuam gerando no mesmo sistema', () => {
    const regrasAgua = TIPOS_TUBULACAO.find((t) => t.id === 'pvc_soldavel')!.regras;
    const a: TrechoEncontro = { a: [0, 0, 0.5], b: [1, 0, 0.5], dn: 25, dominio: 'agua_fria' };
    const b: TrechoEncontro = { a: [1, 0, 0.5], b: [2, 0, 0.5], dn: 25, dominio: 'esgoto' };
    expect(avaliarEncontro(a, 'b', b, 'a', regrasAgua).conexao).toBeNull();
    expect(avaliarEncontro(a, 'b', b, 'a', regrasAgua).codigo).toBe('sistemas_diferentes');
    const agua2: TrechoEncontro = { a: [1, 0, 0.5], b: [2, 0, 0.5], dn: 25, dominio: 'agua_fria' };
    expect(avaliarEncontro(a, 'b', agua2, 'a', regrasAgua).conexao?.tipo).toBe('luva');
    expect(avaliarDerivacao(agua2, [1.5, 0, 0.5], { a: [1.5, 0, 0.5], b: [1.5, 1, 0.5], dn: 25, dominio: 'esgoto' }, 'a', regrasAgua).conexao).toBeNull();
    expect(avaliarDerivacao(agua2, [1.5, 0, 0.5], { a: [1.5, 0, 0.5], b: [1.5, 1, 0.5], dn: 25, dominio: 'agua_fria' }, 'a', regrasAgua).conexao?.tipo).toBe('te');
  });

  it('bitolas diferentes do mesmo sistema continuam gerando a redução', () => {
    const regras = TIPOS_TUBULACAO.find((t) => t.id === 'pvc_soldavel')!.regras;
    const a: TrechoEncontro = { a: [0, 0, 0.5], b: [1, 0, 0.5], dn: 32, dominio: 'agua_fria' };
    const b: TrechoEncontro = { a: [1, 0, 0.5], b: [2, 0, 0.5], dn: 25, dominio: 'agua_fria' };
    expect(avaliarEncontro(a, 'b', b, 'a', regras).conexao).toMatchObject({ tipo: 'reducao', familiaId: REDUCAO_AGUA });
  });

  it('connectComponents recusa unir tubos de água fria e esgoto mesmo sem sistema criado', () => {
    const store = novaFamilias(AGUA, ESGOTO);
    const agua = poeTubo(store, 'agua', AGUA, 25, [0, 0, 0.5], [1, 0, 0.5]);
    const esgoto = poeTubo(store, 'esgoto', ESGOTO, 100, [1, 0, 0.5], [2, 0, 0.5]);
    expect(() => store.exec({ type: 'connectComponents', a: agua.id, ligacaoA: 'b', b: esgoto.id, ligacaoB: 'a' })).toThrow(/domínios diferentes/);
    expect((store.project.elements.agua as Component).ligacoes).toBeUndefined();
    expect((store.project.elements.esgoto as Component).ligacoes).toBeUndefined();
  });

  it('encontros de catálogo não pareiam pontas abertas de sistemas diferentes', () => {
    const store = novaFamilias(AGUA, ESGOTO);
    poeTubo(store, 'agua', AGUA, 25, [0, 0, 0.5], [1, 0, 0.5]);
    poeTubo(store, 'esgoto', ESGOTO, 100, [1, 0, 0.5], [2, 0, 0.5]);
    expect(nosSemPeca(store.project)).toEqual([]);
  });
});

describe('projeto legado com nó misto: abre sem quebrar e não gera nova junção', () => {
  it('não lança em validateProject nem em diagnosticarRede, e o nó misto continua apontado como incompatível', () => {
    const { store } = projetoLegadoMisto();
    expect(() => validateProject(store.project)).not.toThrow();
    expect(validateProject(store.project)).toEqual([]);
    const diag = diagnosticarRede(store.project);
    expect(diag.some((d) => d.codigo === 'incompativel' && d.motivo === 'domínios incompatíveis')).toBe(true);
    expect(store.project.elements.agua && isComponent(store.project.elements.agua) && store.project.elements.agua.ligacoes?.b?.componenteId).toBe('esgoto');
  });

  it('mover um trecho do nó misto desfaz a ligação mista e não a recria', () => {
    const { store } = projetoLegadoMisto();
    const plano = planejarMovimentoLigado(store.project, ['agua'], [0, 0.1, 0]);
    expect(plano.bloqueado).toBeUndefined();
    expect(plano.desfeitas.some((d) => (d.elementId === 'agua' && d.ligacaoId === 'b') || (d.elementId === 'esgoto' && d.ligacaoId === 'a'))).toBe(true);
    const prox = new ProjectStore(store.project);
    for (const c of plano.comandos) prox.exec(c);
    const agua = prox.project.elements.agua as Component;
    const esgoto = prox.project.elements.esgoto as Component;
    expect(agua.ligacoes?.b?.componenteId).not.toBe('esgoto');
    expect(esgoto.ligacoes?.a?.componenteId).not.toBe('agua');
  });

  it('trocar a bitola de um trecho do nó misto remove a ligação mista com alerta', () => {
    const { store } = projetoLegadoMisto();
    const plano = planejarTrocaDeBitola(store.project, 'agua', 25);
    expect(plano.ok).toBe(true);
    expect(plano.conexoesRemovidas.some((r) => r.elementId === 'agua' && r.ligacaoId === 'b')).toBe(true);
    expect(plano.alertas.some((a) => a.codigo === 'conexao_removida')).toBe(true);
    const prox = new ProjectStore(store.project);
    for (const c of plano.comandos) prox.exec(c);
    const agua = prox.project.elements.agua as Component;
    const esgoto = prox.project.elements.esgoto as Component;
    expect(agua.ligacoes?.b).toBeUndefined();
    expect(esgoto.ligacoes?.a).toBeUndefined();
  });

  it('aplicar um nó novo entre dois trechos do mesmo sistema continua usando peça da família', () => {
    const store = novaFamilias(AGUA, REDUCAO_AGUA);
    poeTubo(store, 'agua1', AGUA, 32, [0, 0, 0.5], [1, 0, 0.5]);
    poeTubo(store, 'agua2', AGUA, 25, [1, 0, 0.5], [2, 0, 0.5]);
    const regras = TIPOS_TUBULACAO.find((t) => t.id === 'pvc_soldavel')!.regras;
    const r = avaliarEncontro({ a: [0, 0, 0.5], b: [1, 0, 0.5], dn: 32, dominio: 'agua_fria' }, 'b', { a: [1, 0, 0.5], b: [2, 0, 0.5], dn: 25, dominio: 'agua_fria' }, 'a', regras);
    expect(r.conexao?.tipo).toBe('reducao');
    const fam = store.project.componentFamilies?.[REDUCAO_AGUA];
    expect(fam).toBeDefined();
    const conexao: ConexaoEncontro = r.conexao!;
    expect(posicionarConexao(fam!, [1, 0, 0.5], conexao)).not.toBeNull();
  });
});
