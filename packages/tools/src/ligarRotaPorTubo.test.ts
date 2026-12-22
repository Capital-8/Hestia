import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component, type Id } from '@hestia/model';
import { comandosDoPlano, comandosDoQuadro, cotaHorizontal, diagnosticarRede, planejarPontoNaParede, planejarQuadroNaParede } from '@hestia/engine';
import { planejarLigacao, type AlternativaLigacao } from './ligarRota.ts';
import { ligacoesAbertas, type LigacaoAberta } from './tuboApoio.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import { aplicarPlanoTrecho } from './tuboPegadoresPlano.ts';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { makeEnv } from './testEnv.ts';

/*
 * A rota é do TIPO DO TUBO (rígido × flexível): a mesma regra vale para luminária→caixa, caixa→quadro, tomada→caixa e qualquer outro
 * par. O flexível procura por dentro de paredes e lajes e, sem elemento para embutir, margeia as faces; o rígido segue as faces e
 * eixos das paredes. Parede de alvenaria de 0,184 m (meia espessura 0,092 m, literal do tipo `wt_alv14`).
 */

const FLEX = 'fam_eletroduto_corrugado_amarelo';
const MEIA = 0.092;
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

function livre(store: ProjectStore, familiaId: string, x: number, y: number, z: number): Id {
  if (!store.project.componentFamilies?.[familiaId]) store.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(familiaId)!) });
  const fam = familiaDaBiblioteca(familiaId)!;
  const id = ids('livre');
  store.exec({
    type: 'addComponent',
    component: { id, kind: 'component', familyId: familiaId, typeId: fam.tipoPadrao ?? fam.tipos[0]?.id ?? null, levelId: 'lv_0', x, y, z, rotation: 0, mirrored: false, values: { hInst: 0 }, mark: id } as unknown as Component,
  });
  return id;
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

const vertices = (alt: AlternativaLigacao): Array<readonly [number, number, number]> => [alt.fantasmas[0]!.a, ...alt.fantasmas.map((f) => f.b)];

/** O ponto está dentro do corpo de alguma das paredes retas do projeto (espessura inteira)? */
function dentroDeParede(store: ProjectStore, q: readonly number[]): boolean {
  return Object.values(store.project.elements).some((e) => {
    if (e.kind !== 'wall') return false;
    const dx = e.b.x - e.a.x;
    const dy = e.b.y - e.a.y;
    const l = Math.hypot(dx, dy);
    const t = ((q[0]! - e.a.x) * dx + (q[1]! - e.a.y) * dy) / l;
    const s = (-(q[0]! - e.a.x) * dy + (q[1]! - e.a.y) * dx) / l;
    return t >= -1e-6 && t <= l + 1e-6 && Math.abs(s) <= MEIA + 1e-6;
  });
}

const errosDeRede = (store: ProjectStore) => diagnosticarRede(store.project).filter((d) => ERROS.has(d.codigo));

beforeEach(() => {
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
});

describe('Ligar: flexível por dentro de paredes e lajes, para qualquer par de pontas', () => {
  const QUINA: Paredes = [[0, 0, 4, 0], [4, 0, 4, 4]];

  it('tomada → caixa em outra parede (quina): flexível embutido, todos os vértices dentro das paredes e rede limpa', () => {
    const store = cena(FLEX, QUINA);
    const tomada = ponto(store, 'fam_tomada_2p_t', 'w0', 3);
    const caixa = ponto(store, 'fam_caixa_4x4', 'w1', 2);
    const r = ligarQualquerPorta(store, tomada.id, caixa.id, (alt) => vertices(alt).every((q) => dentroDeParede(store, q)));
    expect(r).not.toBeNull();
    expect(r!.alt.rotuloPeca).toBeTruthy();
    const gravado = aplicarPlanoTrecho(makeEnv(store).env, r!.alt, 'Ligar teste');
    expect(gravado.ok).toBe(true);
    expect(errosDeRede(store)).toEqual([]);
  });

  it('caixa → quadro: flexível embutido nas paredes, com a mesma regra do par tomada → caixa', () => {
    const store = cena(FLEX, QUINA);
    const caixa = ponto(store, 'fam_caixa_4x4', 'w0', 3);
    const q = quadro(store, 'w1', 2);
    // Todo vértice horizontal fica dentro de uma parede (o tubo corre embutido), do arranque da caixa à entrada do quadro.
    const r = ligarQualquerPorta(store, caixa.id, q, (alt) => vertices(alt).every((v) => dentroDeParede(store, v)));
    expect(r).not.toBeNull();
    expect(r!.alt.doTubo).toBe(true);
    expect(aplicarPlanoTrecho(makeEnv(store).env, r!.alt, 'Ligar teste').ok).toBe(true);
    expect(errosDeRede(store)).toEqual([]);
  });

  it('luminária de teto → caixa: sem parede perto da luminária, o flexível vai por dentro da laje (cota do forro) e desce até a caixa', () => {
    const store = cena(FLEX, QUINA);
    const caixa = ponto(store, 'fam_caixa_4x4', 'w1', 2);
    const lum = livre(store, 'fam_luminaria_plafon_redondo', 1.5, 2, 2.5);
    const r = ligarQualquerPorta(store, lum, caixa.id);
    expect(r).not.toBeNull();
    const laje = cotaHorizontal(store.project, 'lv_0');
    expect(Math.max(...vertices(r!.alt).map((v) => v[2]))).toBeCloseTo(laje, 6);
    expect(aplicarPlanoTrecho(makeEnv(store).env, r!.alt, 'Ligar teste').ok).toBe(true);
    expect(errosDeRede(store)).toEqual([]);
  });

  it('o resultado não depende do tipo do elemento: tomada e interruptor na mesma posição geram a mesma rota até a mesma caixa', () => {
    const rota = (familiaDoDispositivo: string): string => {
      const store = cena(FLEX, QUINA);
      const d = ponto(store, familiaDoDispositivo, 'w0', 3);
      // Mesma pose da porta (cota inclusive): só o tipo do elemento muda.
      const z0 = portasDe(store, d.id).find((l) => l.lig.id === 'eletroduto_esq')!.lig.posicaoMundo[2];
      store.exec({ type: 'updateComponent', id: d.id, patch: { z: d.z + (0.9 - z0) } });
      const caixa = ponto(store, 'fam_caixa_4x4', 'w1', 2);
      const de = portasDe(store, d.id).find((l) => l.lig.id === 'eletroduto_esq');
      const para = portasDe(store, caixa.id)[0];
      expect(de && para).toBeTruthy();
      // A rota preferida (a primeira) para cada porta da caixa.
      const todas = portasDe(store, caixa.id).map((pt) => planejarLigacao(store.project, de!, { tipo: 'porta', alvo: pt })[0]!);
      return JSON.stringify(todas.map((a) => [a.bloqueado ?? null, a.fantasmas.map((f) => [f.a, f.b].map((q) => q.map((v) => Math.round(v * 1000) / 1000)))]));
    };
    expect(rota('fam_interruptor_simples')).toBe(rota('fam_tomada_2p_t'));
  });

  it('a prévia é o que grava: os trechos gravados são exatamente os fantasmas, e um desfazer remove tudo', () => {
    const store = cena(FLEX, QUINA);
    const tomada = ponto(store, 'fam_tomada_2p_t', 'w0', 3);
    const caixa = ponto(store, 'fam_caixa_4x4', 'w1', 2);
    const r = ligarQualquerPorta(store, tomada.id, caixa.id)!;
    const antes = Object.values(store.project.elements).filter(isComponent).length;
    const env = makeEnv(store).env;
    expect(aplicarPlanoTrecho(env, r.alt, 'Ligar teste').ok).toBe(true);
    const tubos = Object.values(store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === FLEX);
    const gravados = tubos.map((c) => extremosDoTubo(store.project, c)!).map((e) => [e.a, e.b].map((q) => q.map((v) => Math.round(v * 100) / 100)));
    const previstos = r.alt.fantasmas.map((f) => [f.a, f.b].map((q) => q.map((v) => Math.round(v * 100) / 100)));
    const chave = (s: number[][][]): string[] => s.map((par) => JSON.stringify([...par].sort((u, v) => u[0]! - v[0]! || u[1]! - v[1]! || u[2]! - v[2]!))).sort();
    expect(chave(gravados)).toEqual(chave(previstos));
    store.undo();
    expect(Object.values(store.project.elements).filter(isComponent)).toHaveLength(antes);
  });
});

describe('Ligar: rígido segue as paredes não ortogonais', () => {
  it('numa parede a 30° o rígido embutido corre paralelo à parede, de uma tomada à outra', () => {
    const c = Math.cos(Math.PI / 6);
    const s = Math.sin(Math.PI / 6);
    const store = cena(FAMILIA_ELETRODUTO, [[0, 0, 5 * c, 5 * s]]);
    const a = ponto(store, 'fam_tomada_2p_t', 'w0', 1.5);
    const b = ponto(store, 'fam_tomada_2p_t', 'w0', 3.5);
    // A melhor ligação embutida (menor comprimento) entre as portas das duas tomadas.
    let alt: AlternativaLigacao | undefined;
    for (const de of portasDe(store, a.id)) {
      for (const para of portasDe(store, b.id)) {
        for (const cand of planejarLigacao(store.project, de, { tipo: 'porta', alvo: para })) {
          if (cand.bloqueado !== undefined || !vertices(cand).every((q) => dentroDeParede(store, q))) continue;
          if (!alt || cand.comprimento < alt.comprimento) alt = cand;
        }
      }
    }
    expect(alt).toBeDefined();
    for (const f of alt!.fantasmas) {
      if (Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]) < 0.05) continue;
      expect(Math.atan2(f.b[1] - f.a[1], f.b[0] - f.a[0])).toBeCloseTo(Math.PI / 6, 6);
    }
  });

  it('rígido entre duas paredes de ângulos quaisquer (30° e 120°) vai por dentro delas com joelho de 90°, sem atravessar o ambiente', () => {
    const c30 = Math.cos(Math.PI / 6);
    const s30 = Math.sin(Math.PI / 6);
    const bx = 4 * c30;
    const by = 4 * s30;
    const cx = bx + 3 * Math.cos((2 * Math.PI) / 3);
    const cy = by + 3 * Math.sin((2 * Math.PI) / 3);
    const store = cena(FAMILIA_ELETRODUTO, [[0, 0, bx, by], [bx, by, cx, cy]]);
    const a = ponto(store, 'fam_tomada_2p_t', 'w0', 2);
    const b = ponto(store, 'fam_tomada_2p_t', 'w1', 1.5);
    const r = ligarQualquerPorta(store, a.id, b.id, (alt) => vertices(alt).every((q) => dentroDeParede(store, q)));
    expect(r).not.toBeNull();
    expect(aplicarPlanoTrecho(makeEnv(store).env, r!.alt, 'Ligar teste').ok).toBe(true);
    expect(errosDeRede(store)).toEqual([]);
  });
});
