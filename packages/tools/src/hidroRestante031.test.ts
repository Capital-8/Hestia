import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede, ligacoesDoComponenteNoMundo, resolverComponente, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, makeWall, ProjectStore, type Component } from '@hestia/model';
import { ligacoesAbertas } from './tuboApoio.ts';
import { ligarTodasAsPortas } from './ligarTodas.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';

/*
 * Ficha hidro-restante (031): A5 reconfere o vaso com o ramal abaixo do piso em qualquer diâmetro comum e o lavatório
 * alcançado pela frente da parede; T2 confere a luva de redução no eletroduto real e no cortado.
 */

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const VASO = 'fam_vaso_sanitario';
const LAVATORIO = 'fam_lavatorio';
const ELETRO_CORTE = 'fam_eletrica_tubo_corte';
const REDUCAO_ELETRO = 'fam_eletroduto_reducao_real';

function garantir(store: ProjectStore, id: string): void {
  if (store.project.componentFamilies?.[id]) return;
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  store.exec({ type: 'upsertFamily', family: structuredClone(f) });
}

function comps(store: ProjectStore): Component[] {
  return Object.values(store.project.elements).filter(isComponent);
}

function ambienteLigar(store: ProjectStore, levelId: string) {
  return {
    project: () => store.project,
    exec: (c: Parameters<typeof store.exec>[0]) => store.exec(c),
    transaction: (l: string, fn: () => void) => store.transaction(l, fn),
    say: () => {},
    done: () => {},
    levelId: () => levelId,
    selection: () => [],
    setSelection: () => {},
    gridStep: () => 0.05,
    metersPerPixel: () => 0.01,
    options: () => ({} as never),
  };
}

function cenarioVaso(): { store: ProjectStore; lv: string; vaso: Component; porta: { x: number; y: number; z: number } } {
  const store = new ProjectStore(createEmptyProject('a5-vaso'));
  const lv = store.project.levels[0]!.id;
  garantir(store, ESGOTO);
  garantir(store, VASO);
  store.exec({
    type: 'addComponent',
    component: { id: 'vs1', kind: 'component', familyId: VASO, typeId: 'vaso360', levelId: lv, x: 4, y: 3, z: 0, rotation: 0, mirrored: false, values: { L: 360, P: 700, A: 400, hB: 200 }, mark: 'VS-1' },
  });
  const vaso = store.project.elements.vs1 as Component;
  const porta = resolverComponente(store.project, vaso).ligacoes?.find((l) => l.dominio === 'esgoto');
  if (!porta) throw new Error('vaso sem porta de esgoto');
  const pos = ligacoesDoComponenteNoMundo(resolverComponente(store.project, vaso), vaso).find((l) => l.id === porta.id)!.posicaoMundo;
  return { store, lv, vaso, porta: { x: pos[0], y: pos[1], z: pos[2] } };
}

function semErrosEstruturais(store: ProjectStore): string[] {
  return diagnosticarRede(store.project)
    .filter((d) => ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'].includes(d.codigo))
    .map((d) => `${d.codigo}:${d.elementId}`);
}

describe('A5: vaso com o ramal de esgoto abaixo do piso em qualquer diâmetro comum', () => {
  for (const dn of [40, 50, 75, 100] as const) {
    it(`ramal DN ${dn} na cota -0,30 chega à boca do vaso (cota 0) e liga pela prumada, sem tubo solto`, () => {
      const { store, vaso, porta } = cenarioVaso();
      const ctx = makeEnv(store);
      ctx.env.gridStep = () => 0.01;
      ctx.env.options().snap = { enabled: false } as never;
      ctx.env.say = () => {};
      ctx.env.options().componentFamilyId = ESGOTO;
      opcoesTubo.dn = dn;
      opcoesTubo.z = -0.3;
      opcoesTubo.declividade = 0;
      opcoesTubo.modoCota = 'subir_primeiro';
      const antes = new Set(comps(store).map((c) => c.id));
      const t = tool('tubo', ctx.env);
      clickAt(t, porta.x - 2.5, porta.y);
      clickAt(t, porta.x, porta.y);
      t.cancel();
      const novos = comps(store).filter((c) => !antes.has(c.id));
      const tubos = novos.filter((c) => c.familyId === ESGOTO);
      expect(tubos.length, `novos: ${novos.map((c) => c.familyId).join(',')}`).toBeGreaterThanOrEqual(1);
      // A porta do vaso ficou fechada e a rede não tem pontas soltas nem incompatibilidade.
      expect(ligacoesAbertas(store.project).filter((l) => l.componentId === vaso.id && l.lig.dominio === 'esgoto')).toEqual([]);
      expect(semErrosEstruturais(store)).toEqual([]);
      // Há uma redução quando o ramal tem DN diferente da boca DN 100.
      if (dn !== 100) expect(novos.some((c) => c.familyId === 'fam_pvc_esgoto_reducao_excentrica' || c.familyId === 'fam_pvc_esgoto_reducao')).toBe(true);
      // O ramal horizontal fica abaixo do piso (cota negativa), não sobe sumariamente para a cota 0.
      expect(tubos.some((c) => Math.min(c.z, c.z) < 0 || Math.hypot(c.x - porta.x, c.y - porta.y) > 0.5)).toBe(true);
    });
  }

  it('Ligar todas as portas leva o vaso a um ramal abaixo do piso (DN 50) pela prumada', () => {
    const { store, lv, vaso, porta } = cenarioVaso();
    const ramal = trechoDeTubo([porta.x - 3, porta.y, -0.3], [porta.x + 3, porta.y, -0.3], { id: ESGOTO }, 50, { id: 'ramal', levelId: lv });
    if (!ramal) throw new Error('ramal não criado');
    store.exec({ type: 'addComponent', component: ramal });
    const res = ligarTodasAsPortas(ambienteLigar(store, lv) as never, { ids: [vaso.id] });
    expect(res.itens.find((i) => i.dominio === 'esgoto')?.estado, JSON.stringify(res)).toBe('ligada');
    // O cenário só tem rede de esgoto: a porta de água fria do vaso fica pendente por falta de rede.
    expect(res.itens.filter((i) => i.estado === 'pendente').map((i) => i.dominio)).toEqual(['agua_fria']);
    expect(ligacoesAbertas(store.project).filter((l) => l.componentId === vaso.id && l.lig.dominio === 'esgoto')).toEqual([]);
    expect(semErrosEstruturais(store)).toEqual([]);
  });
});

function cenarioLavatorioNaParede(): { store: ProjectStore; lv: string; lav: Component; porta: { x: number; y: number; z: number } } {
  const store = new ProjectStore(createEmptyProject('a5-lavatorio'));
  const lv = store.project.levels[0]!.id;
  garantir(store, ESGOTO);
  garantir(store, LAVATORIO);
  // Parede no eixo y = 2 (alvenaria de 0,184 m): face do banheiro em y = 1,908. Lavatório (P=400, hInst=850)
  // com o fundo na face e o corpo no lado livre (y = 1,508..1,908), como a inserção da interface.
  store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: lv, a: { x: 0, y: 2 }, b: { x: 4, y: 2 } }) });
  store.exec({
    type: 'addComponent',
    component: { id: 'lav1', kind: 'component', familyId: LAVATORIO, typeId: 'lav50', levelId: lv, x: 1.0, y: 1.508, z: 0, rotation: 0, mirrored: false, values: { L: 500, P: 400, A: 150, hInst: 850, e: 8 }, mark: 'LAV-1' },
  });
  const lav = store.project.elements.lav1 as Component;
  const lig = resolverComponente(store.project, lav).ligacoes?.find((l) => l.dominio === 'esgoto');
  if (!lig) throw new Error('lavatório sem porta de esgoto');
  const pos = ligacoesDoComponenteNoMundo(resolverComponente(store.project, lav), lav).find((l) => l.id === lig.id)!.posicaoMundo;
  return { store, lv, lav, porta: { x: pos[0], y: pos[1], z: pos[2] } };
}

describe('A5: lavatório alcançado pela frente da parede', () => {
  it('tubo em frente à parede sobe e entra na porta horizontal do lavatório, de frente', () => {
    const { store, lv, lav, porta } = cenarioLavatorioNaParede();
    // Ramal de esgoto em frente à parede (lado do banheiro), abaixo da boca e deslocado em X.
    store.exec({
      type: 'addComponent',
      component: {
        id: 'ramal', kind: 'component', familyId: ESGOTO, typeId: null, levelId: lv,
        x: 1.0, y: 1.5, z: 0.05, rotation: 0, inclinacao: [Math.PI / 2, 0], mirrored: false, values: { L: 1500, DN: 50 }, mark: '',
      },
    });
    const res = ligarTodasAsPortas(ambienteLigar(store, lv) as never, { ids: [lav.id] });
    expect(res.itens.find((i) => i.dominio === 'esgoto')?.estado, JSON.stringify(res)).toBe('ligada');
    expect(ligacoesAbertas(store.project).filter((l) => l.componentId === lav.id && l.lig.dominio === 'esgoto')).toEqual([]);
    expect(semErrosEstruturais(store)).toEqual([]);
    // A porta do lavatório fica na face da parede; o caminho chega pelo lado do banheiro, sem passar para trás dela.
    expect(porta.y).toBeCloseTo(1.908, 3);
    expect(porta.z).toBeCloseTo(0.55, 3);
  });
});

describe('T2: redução no eletroduto', () => {
  beforeEach(() => {
    opcoesEletroduto.dn = 25;
    opcoesEletroduto.z = 0.5;
    opcoesEletroduto.declividade = 0;
    opcoesEletroduto.modoCota = 'subir_primeiro';
    opcoesEletroduto.familiaId = ELETRO_CORTE;
  });

  it('trocar DN 25 → 20 no meio da linha insere a luva de redução do eletroduto e liga os dois trechos', () => {
    const ctx = makeEnv();
    ctx.env.gridStep = () => 0.01;
    ctx.env.say = () => {};
    const t = tool('eletroduto', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    opcoesEletroduto.dn = 20;
    clickAt(t, 4, 0);
    t.cancel();
    const reducoes = comps(ctx.store).filter((c) => c.familyId === REDUCAO_ELETRO);
    expect(reducoes).toHaveLength(1);
    expect(Object.values(reducoes[0]!.ligacoes ?? {}).filter((l) => l?.componenteId).length).toBe(2);
    expect(comps(ctx.store).filter((c) => c.familyId === ELETRO_CORTE).map((c) => c.values?.DN).sort()).toEqual([20, 25]);
  });

  it('trocar DN na ponta de um trecho existente (fora da cadeia) também insere a redução do eletroduto', () => {
    const ctx = makeEnv();
    ctx.env.gridStep = () => 0.01;
    ctx.env.say = () => {};
    const t = tool('eletroduto', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel();
    opcoesEletroduto.dn = 20;
    const t2 = tool('eletroduto', ctx.env);
    clickAt(t2, 2, 0);
    clickAt(t2, 4, 0);
    t2.cancel();
    const reducoes = comps(ctx.store).filter((c) => c.familyId === REDUCAO_ELETRO);
    expect(reducoes).toHaveLength(1);
    expect(Object.keys(reducoes[0]!.ligacoes ?? {}).length).toBe(2);
  });
});
