import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component, type Id } from '@hestia/model';
import { comandosDoPlano, comandosDoQuadro, diagnosticarRede, planejarPontoNaParede, planejarQuadroNaParede } from '@hestia/engine';
import { planejarLigacao, type AlternativaLigacao } from './ligarRota.ts';
import { ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { gravarLigacoes } from './ligarQuadro.ts';
import { makeEnv } from './testEnv.ts';

/*
 * (Cópia dos auxiliares do teste de rotas por tipo.) A rota é do TIPO DO TUBO (rígido × flexível): a mesma regra vale para luminária→caixa, caixa→quadro, tomada→caixa e qualquer outro
 * par. O flexível procura por dentro de paredes e lajes e, sem elemento para embutir, margeia as faces; o rígido segue as faces e
 * eixos das paredes. Parede de alvenaria de 0,184 m (meia espessura 0,092 m, literal do tipo `wt_alv14`).
 */

const FLEX = 'fam_eletroduto_corrugado_amarelo';
const ERROS = new Set(['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida', 'curvatura_fechada']);

let contador = 0;
const ids = (prefixo: string): string => `${prefixo}_${++contador}`;

type Paredes = Array<[number, number, number, number]>;

function cena(tubo: string, paredes: Paredes): ProjectStore {
  const store = new ProjectStore(createEmptyProject('t'));
  paredes.forEach(([ax, ay, bx, by], i) => store.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by }, height: 2.8 }) }));
  store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(tubo)!) });
  return store;
}

function ponto(store: ProjectStore, familiaId: string, parede: string, aoLongo: number): Component {
  const plano = planejarPontoNaParede(store.project, { familiaId, paredeId: parede, nivelId: 'lv_0', posicaoAoLongo: aoLongo, agrupar: false, separado: true, novoId: ids });
  expect(plano.ok).toBe(true);
  store.transaction('Ponto elétrico', () => comandosDoPlano(plano).forEach((c) => store.exec(c)));
  return store.project.elements[plano.dispositivoId!] as Component;
}

function quadro(store: ProjectStore, parede: string, aoLongo: number): Id {
  const plano = planejarQuadroNaParede(store.project, { paredeId: parede, nivelId: 'lv_0', posicaoAoLongo: aoLongo, novoId: ids });
  expect(plano.ok).toBe(true);
  store.transaction('Quadro', () => comandosDoQuadro(plano).forEach((c) => store.exec(c)));
  return plano.quadroId!;
}

const portasDe = (store: ProjectStore, comp: Id): LigacaoAberta[] => ligacoesAbertas(store.project).filter((l) => l.componentId === comp && l.lig.dominio === 'eletroduto');

/**
 * Entre as portas livres dos dois elementos, a melhor combinação (menor comprimento) que o planejador por tipo de tubo resolve e
 * que passa no `filtro`.
 */
function ligarQualquerPorta(
  store: ProjectStore,
  a: Id,
  b: Id,
  filtro: (alt: AlternativaLigacao) => boolean = () => true,
): { alt: AlternativaLigacao; de: LigacaoAberta; para: LigacaoAberta } | null {
  let melhor: { alt: AlternativaLigacao; de: LigacaoAberta; para: LigacaoAberta } | null = null;
  for (const de of portasDe(store, a)) {
    for (const para of portasDe(store, b)) {
      for (const alt of planejarLigacao(store.project, de, { tipo: 'porta', alvo: para })) {
        if (alt.bloqueado !== undefined || alt.doTubo !== true || !filtro(alt)) continue;
        if (!melhor || alt.comprimento < melhor.alt.comprimento - 1e-9) melhor = { alt, de, para };
      }
    }
  }
  return melhor;
}


const RIGIDO = FAMILIA_ELETRODUTO;
const errosDeRede = (store: ProjectStore) => diagnosticarRede(store.project).filter((d) => ERROS.has(d.codigo));
const c30 = Math.cos(Math.PI / 6);
const s30 = Math.sin(Math.PI / 6);
const ANGULO30: Paredes = [[0, 0, 4, 0], [4, 0, 4 + 3 * c30, 3 * s30]];

const comCaixa = (store: ProjectStore): Component[] => Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === 'fam_caixa_passagem_angulo');

function ligar30(familia: string): { store: ProjectStore; alt: AlternativaLigacao } | null {
  const store = cena(familia, ANGULO30);
  const a = ponto(store, 'fam_caixa_4x4', 'w0', 2.5);
  const b = ponto(store, 'fam_caixa_4x4', 'w1', 1.5);
  const r = ligarQualquerPorta(store, a.id, b.id);
  return r ? { store, alt: r.alt } : null;
}

beforeEach(() => {
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
});

describe('Ligar: eletroduto rígido com caixa de passagem de ângulo e tipo único', { timeout: 120000 }, () => {
  it('parede a 30°: a alternativa grava caixa de passagem de ângulo no vértice, ligada aos dois tubos, num desfazer só', () => {
    const r = ligar30(RIGIDO);
    expect(r).not.toBeNull();
    const { store, alt } = r!;
    const antes = Object.keys(store.project.elements).length;
    const ok = aplicarPlanoTrecho(makeEnv(store).env, alt, 'Ligar teste');
    expect(ok.ok).toBe(true);
    const caixas = comCaixa(store);
    expect(caixas).toHaveLength(1);
    expect(caixas[0]!.values!.ang).toBeCloseTo(30, 3);
    // Dois tubos ou mais ligados às duas bocas da caixa.
    const ligadas = Object.values(store.project.elements).filter((e) => e.id !== caixas[0]!.id && isComponent(e) && JSON.stringify(e).includes(caixas[0]!.id));
    expect(ligadas.length).toBeGreaterThanOrEqual(2);
    expect(errosDeRede(store)).toEqual([]);
    // Desfazer único: volta ao estado de antes da ligação.
    store.undo();
    expect(Object.keys(store.project.elements).length).toBe(antes);
    expect(comCaixa(store)).toHaveLength(0);
  });

  it('a caixa inserida é um componente comum: editável (ângulo) e removível', () => {
    const { store, alt } = ligar30(RIGIDO)!;
    expect(aplicarPlanoTrecho(makeEnv(store).env, alt, 'Ligar teste').ok).toBe(true);
    const cx = comCaixa(store)[0]!;
    store.exec({ type: 'updateComponent', id: cx.id, patch: { values: { ...(cx.values ?? {}), ang: 25 } } } as never);
    expect((store.project.elements[cx.id] as Component).values!.ang).toBe(25);
    store.exec({ type: 'deleteElements', ids: [cx.id] } as never);
    expect(store.project.elements[cx.id]).toBeUndefined();
  });

  it('trocar rígido por flexível recalcula: o flexível não usa caixa', () => {
    const rig = ligar30(RIGIDO)!;
    expect(rig.alt.doTubo).toBe(true);
    const flex = ligar30(FLEX)!;
    expect(aplicarPlanoTrecho(makeEnv(flex.store).env, flex.alt, 'Ligar teste').ok).toBe(true);
    expect(comCaixa(flex.store)).toHaveLength(0);
  });

  it('LigarTool: trocar o tipo nas propriedades no meio do traçado recalcula a prévia na hora', () => {
    const store = cena(RIGIDO, ANGULO30);
    store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(FLEX)!) });
    const a = ponto(store, 'fam_caixa_4x4', 'w0', 2.5);
    const b = ponto(store, 'fam_caixa_4x4', 'w1', 1.5);
    const pa = portasDe(store, a.id);
    const pb = portasDe(store, b.id);
    let rigido: AlternativaLigacao[] = [];
    let flexivel: AlternativaLigacao[] = [];
    for (const de of pa) for (const para of pb) {
      opcoesEletroduto.familiaId = RIGIDO;
      const r1 = planejarLigacao(store.project, de, { tipo: 'porta', alvo: para }, { familiaId: opcoesEletroduto.familiaId });
      opcoesEletroduto.familiaId = FLEX;
      const r2 = planejarLigacao(store.project, de, { tipo: 'porta', alvo: para }, { familiaId: opcoesEletroduto.familiaId });
      if (r1.some((x) => x.bloqueado === undefined) && r2.some((x) => x.bloqueado === undefined)) { rigido = r1; flexivel = r2; }
    }
    expect(rigido.length).toBeGreaterThan(0);
    expect(flexivel.length).toBeGreaterThan(0);
    const fam = (alt: AlternativaLigacao): string => {
      const env = makeEnv(store);
      aplicarPlanoTrecho(env.env, alt, 'x');
      const tubo = Object.values(store.project.elements).filter(isComponent).filter((c) => c.familyId === RIGIDO || c.familyId === FLEX).pop()!;
      const id = tubo.familyId;
      store.undo();
      return id;
    };
    expect(fam(rigido.find((x) => x.bloqueado === undefined)!)).toBe(RIGIDO);
    expect(fam(flexivel.find((x) => x.bloqueado === undefined)!)).toBe(FLEX);
  });

  it('ligar circuito ao quadro usa o tipo ativo da ferramenta: flexível ligado, o tubo gravado é flexível', () => {
    const quina: Paredes = [[0, 0, 4, 0], [4, 0, 4, 4]];
    const store = cena(RIGIDO, quina);
    store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(FLEX)!) });
    const caixa = ponto(store, 'fam_caixa_4x4', 'w0', 3);
    const q = quadro(store, 'w1', 2);
    const de = portasDe(store, caixa.id)[0]!;
    const para = portasDe(store, q)[0]!;
    const doTipo = (familia: string): string[] => {
      opcoesEletroduto.familiaId = familia;
      const antes = new Set(Object.keys(store.project.elements));
      const r = gravarLigacoes(store, 'lv_0', [{
        circuitoId: 'C1', jaLigados: [], semLigacao: [], dn: 20, cotaM: 2.5,
        rotas: [{ circuitoId: 'C1', distanciaM: 3, de: { componentId: de.componentId, ligacaoId: de.lig.id, xyz: de.lig.posicaoMundo, direcao: de.lig.direcaoMundo }, para: { componentId: para.componentId, ligacaoId: para.lig.id, xyz: para.lig.posicaoMundo, direcao: para.lig.direcaoMundo } }],
      }]);
      expect(r.gravados).toBeGreaterThan(0);
      const novos = Object.values(store.project.elements).filter((e) => !antes.has(e.id) && isComponent(e)).map((e) => (e as Component).familyId);
      store.undo();
      return novos;
    };
    expect(doTipo(FLEX)).toContain(FLEX);
    expect(doTipo(FLEX)).not.toContain(RIGIDO);
    expect(doTipo(RIGIDO)).not.toContain(FLEX);
  });
});
