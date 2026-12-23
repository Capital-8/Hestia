import { beforeEach, describe, expect, it } from 'vitest';
import { extremosDoTubo } from './tuboGeometria.ts';
import { diagnosticarRede } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, type Component, type Id, type SectionView } from '@hestia/model';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { LigarTool } from './ligarTool.ts';
import { FAMILIA_TUBO_BIBLIOTECA, opcoesTubo } from './tuboTool.ts';
import { ligacoesAbertas } from './tuboApoio.ts';
import { makeEnv, P, tool } from './testEnv.ts';

/*
 * MEP 0.2.9: com Tubo, Eletroduto ou Ligar ativos, o clique perto de uma porta livre começa o traçado NAQUELE ponto
 * (planta e corte), sem selecionar nem mover a peça.
 */

function setupProjeto() {
  const { store, env } = makeEnv();
  const familias = ['fam_vaso_sanitario', 'fam_eletrica_caixa_4x4', 'fam_tubo_esgoto'];
  store.transaction('setup-clique-porta', () => {
    for (const id of familias) {
      const f = familiaDaBiblioteca(id);
      if (f) store.exec({ type: 'upsertFamily', family: structuredClone(f) });
    }
    const addComp = (id: Id, familyId: string, x: number, y: number, z = 0) => {
      const fam = store.project.componentFamilies![familyId]!;
      const t0 = fam.tipos.find((t) => t.id === fam.tipoPadrao) ?? fam.tipos[0];
      const component: Component = {
        id,
        kind: 'component',
        familyId,
        typeId: t0?.id ?? null,
        levelId: env.levelId(),
        order: 0,
        x,
        y,
        z,
        rotation: 0,
        mirrored: false,
        values: { ...(t0?.valores ?? {}) },
        mark: id,
      };
      store.exec({ type: 'addComponent', component });
    };
    addComp('vaso1', 'fam_vaso_sanitario', 1.0, 2.0, 0);
    addComp('cx1', 'fam_eletrica_caixa_4x4', 3.0, 2.0, 1.2);
  });
  return { store, env };
}

const porta = (env: ReturnType<typeof makeEnv>['env'], componentId: Id, dominio: string) =>
  ligacoesAbertas(env.project()).find((l) => l.componentId === componentId && l.lig.dominio === dominio)!;

const pose = (env: ReturnType<typeof makeEnv>['env'], id: Id) => {
  const c = env.project().elements[id];
  if (!isComponent(c)) throw new Error('não é componente: ' + id);
  return { x: c.x, y: c.y, z: c.z, rotation: c.rotation };
};

function comCorte(env: ReturnType<typeof makeEnv>['env']) {
  const sec: SectionView = {
    id: 'sec_1',
    kind: 'section',
    name: 'Corte 1',
    a: { x: 0, y: 2.35 },
    b: { x: 5, y: 2.35 },
    depth: 1.5,
    annotations: { dimensions: [], texts: [], detailLines: [], detailRegions: [], tags: [] },
  };
  env.section = () => ({
    id: sec.id,
    line: sec,
    elevation: false,
    annotations: () => sec.annotations!,
    setAnnotations: () => {},
    inferContext: () => ({} as never),
    result: () => ({} as never),
    hidden: () => new Set(),
  });
}

describe('clique perto da porta livre começa o traçado nela', () => {
  beforeEach(() => {
    opcoesTubo.dn = 100;
    opcoesTubo.z = 0;
    opcoesTubo.familiaId = FAMILIA_TUBO_BIBLIOTECA;
    opcoesEletroduto.dn = 25;
    opcoesEletroduto.z = 1.2;
    opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
  });

  it('Tubo na planta: o primeiro clique perto da porta fixa a origem exata e não mexe na peça', () => {
    const { env } = setupProjeto();
    const p = porta(env, 'vaso1', 'esgoto');
    const antes = pose(env, 'vaso1');
    const t = tool('tubo', env);
    t.move(P(p.lig.posicaoMundo[0] + 0.02, p.lig.posicaoMundo[1] + 0.01));
    t.click(P(p.lig.posicaoMundo[0] + 0.02, p.lig.posicaoMundo[1] + 0.01));
    expect(t.emAndamento?.()).toBe(true);
    expect(pose(env, 'vaso1')).toEqual(antes);
    expect(env.selection()).toEqual([]);
  });

  it('depois de começar na porta, o comprimento digitado (padrão da parede) fixa o fim na direção do cursor', () => {
    const { env, store } = setupProjeto();
    const p = porta(env, 'vaso1', 'esgoto');
    const t = tool('tubo', env);
    const [x, y] = p.lig.posicaoMundo;
    t.move(P(x + 0.02, y));
    t.click(P(x + 0.02, y));
    t.move(P(x + 2, y));
    expect(t.type('1,5')).toBe(true);
    // A boca do vaso aponta para baixo: o programa desce pela boca, faz a curva e o horizontal termina nos 1,5 m digitados.
    const tubos = Object.values(store.project.elements).filter(isComponent).filter((e) => e.familyId === 'fam_tubo_esgoto').map((e) => extremosDoTubo(store.project, e)!);
    expect(tubos).toHaveLength(2);
    const descida = tubos.find((s) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) < 1e-3)!;
    expect(descida.a[0]).toBeCloseTo(x, 6);
    expect(descida.a[1]).toBeCloseTo(y, 6);
    const horizontal = tubos.find((s) => s !== descida)!;
    expect(Math.max(horizontal.a[0], horizontal.b[0])).toBeCloseTo(x + 1.5, 6);
    expect(horizontal.a[1]).toBeCloseTo(y, 6);
    expect(horizontal.b[1]).toBeCloseTo(y, 6);
    expect(horizontal.a[2]).toBeLessThan(descida.a[2] > descida.b[2] ? descida.a[2] : descida.b[2]);
    // A descida sai ligada na boca do vaso e a rede não acusa nada além das pontas abertas.
    const vaso = Object.values(store.project.elements).filter(isComponent).find((c) => !c.familyId.startsWith('fam_tubo') && Object.keys(c.ligacoes ?? {}).length > 0 && !/joelho|curva/.test(c.familyId));
    expect(vaso).toBeDefined();
    expect(diagnosticarRede(store.project).map((d) => d.codigo).filter((c) => !['ligacao_aberta', 'inclinacao_fora_limite', 'dispositivo_sem_eletroduto'].includes(c))).toEqual([]);
  });

  it('Eletroduto na planta: a caixa de passagem não se move e a origem é a porta', () => {
    const { env } = setupProjeto();
    const p = porta(env, 'cx1', 'eletroduto');
    const antes = pose(env, 'cx1');
    const e = tool('eletroduto', env);
    e.move(P(p.lig.posicaoMundo[0] + 0.02, p.lig.posicaoMundo[1] + 0.01));
    e.click(P(p.lig.posicaoMundo[0] + 0.02, p.lig.posicaoMundo[1] + 0.01));
    expect(e.emAndamento?.()).toBe(true);
    expect(pose(env, 'cx1')).toEqual(antes);
  });

  it('Ligar: o primeiro clique perto da porta escolhe a origem (halo nela), sem trocar a seleção', () => {
    const { env } = setupProjeto();
    const p = porta(env, 'vaso1', 'esgoto');
    const l = new LigarTool(env);
    l.start();
    l.move(P(p.lig.posicaoMundo[0] + 0.02, p.lig.posicaoMundo[1] + 0.01));
    l.click(P(p.lig.posicaoMundo[0] + 0.02, p.lig.posicaoMundo[1] + 0.01));
    expect(l.emAndamento()).toBe(true);
    const anel = l.preview().find((i) => i.kind === 'polygon');
    expect(anel).toBeDefined();
    if (anel?.kind === 'polygon') {
      const cx = anel.ring.reduce((s, q) => s + q.x, 0) / anel.ring.length;
      const cy = anel.ring.reduce((s, q) => s + q.y, 0) / anel.ring.length;
      expect(cx).toBeCloseTo(p.lig.posicaoMundo[0], 6);
      expect(cy).toBeCloseTo(p.lig.posicaoMundo[1], 6);
    }
    expect(env.selection()).toEqual([]);
  });

  it('No corte, Tubo e Ligar também começam na porta projetada (t, z)', () => {
    const { env } = setupProjeto();
    comCorte(env);
    const p = porta(env, 'vaso1', 'esgoto');
    const t = tool('tubo', env);
    t.move(P(p.lig.posicaoMundo[0] + 0.02, p.lig.posicaoMundo[2]));
    t.click(P(p.lig.posicaoMundo[0] + 0.02, p.lig.posicaoMundo[2]));
    expect(t.emAndamento?.()).toBe(true);

    const l = new LigarTool(env);
    l.start();
    expect(l.emAndamento()).toBe(false);
    expect(l.iniciarNaLigacao('vaso1', p.lig.id)).toBe(true);
    expect(l.emAndamento()).toBe(true);
  });
});
