import { describe, expect, it, vi } from 'vitest';
import { caixaDoComponente, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeCeiling,
  makeLevel,
  matrizDoComponente,
  ProjectStore,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';
import { ajustarLampadaAoSoqueteDetalhado, reencaixarLampadasPorTrocaDeTipo } from './encaixeSoquete.ts';
import { makeEnv, P, tool } from './testEnv.ts';

/*
 * Ficha elet-fix-soquete2 (0.3.1): testes de CPU e fluidez.
 * 1) lâmpada solta sem soquete fica apoiada no forro/superfície (A60 base na face, T8 deitada), nunca flutuando em 2,20 m
 *    nem atravessando o forro, com aviso de fora de soquete;
 * 2) spot embutido: soquete no topo interno do corpo (GU10 dentro do spot), A60 recusada com aviso GU10 e apoiada no forro;
 * 3) plafon redondo/quadrado e antigo: soquete horizontal dentro do bojo e A60 deitada dentro da caixa;
 * 4) calha T8: T8 encaixa deitada dentro da calha e a troca de tipo posterior reencaixa no bocal;
 * 5) forro modular fica rente ao forro (topo na face inferior), sem atravessar;
 * 6) fluidez em cena de 300 componentes: prévia/inserção/troca de tipo não recalculam os outros, com teto de tempo.
 * Medidas literais; nada é calculado pelo código testado.
 */

const espiao = vi.hoisted(() => ({
  resolucoes: 0,
  novas: 0,
  resolvidos: [] as string[],
  novos: [] as string[],
}));
const vistas = new WeakSet<object>();
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      const r = m.resolverComponente(...a);
      if (!vistas.has(r)) {
        vistas.add(r);
        espiao.novas++;
        if (typeof c?.id === 'string') espiao.novos.push(c.id);
      }
      return r;
    },
  };
});

type Ctx = ReturnType<typeof makeEnv>;

function carregar(ctx: Ctx, familiaId: string): void {
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  if (!ctx.store.project.componentFamilies?.[familiaId]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
}

function escolher(ctx: Ctx, familiaId: string, tipoId: string | null = null): void {
  carregar(ctx, familiaId);
  ctx.options.componentFamilyId = familiaId;
  ctx.options.componentTypeId = tipoId;
  ctx.options.caixaNoForro = false;
}

function todos(ctx: Ctx, familiaId: string): Component[] {
  return Object.values(ctx.store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === familiaId);
}

function adicionar(ctx: Ctx, id: Id, familiaId: string, tipoId: string | null, x: number, y: number, z: number, rotation = 0): Component {
  carregar(ctx, familiaId);
  ctx.store.exec({
    type: 'addComponent',
    component: { id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0', x, y, z, rotation, mirrored: false, mark: id },
  });
  const c = ctx.store.project.elements[id];
  if (!isComponent(c)) throw new Error(`componente não criado: ${id}`);
  return c;
}

function comForro(ctx: Ctx, altura = 2.6): Id {
  const id = 'cf_forro';
  ctx.store.exec({
    type: 'addCeiling',
    ceiling: makeCeiling({ id, typeId: 'ct_gesso', levelId: 'lv_0', heightOffset: altura, boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }] }),
  });
  return id;
}

const caixaMundo = (ctx: Ctx, c: Component) => {
  const caixa = caixaDoComponente(ctx.store.project, c);
  if (!caixa) throw new Error(`sem caixa: ${c.id}`);
  return caixa;
};

function soqueteDe(ctx: Ctx, c: Component) {
  return ligacoesDoComponenteNoMundo(resolverComponente(ctx.store.project, c), c).filter((l) => l.id === 'soquete' || l.sistema === 'Soquete');
}

function zera(): void {
  espiao.resolucoes = 0;
  espiao.novas = 0;
  espiao.resolvidos = [];
  espiao.novos = [];
}

describe('elet-fix-soquete2: lâmpada solta apoiada no forro/superfície', () => {
  it('A60 no forro fica com a base na face inferior (2,5575 m) e o bulbo para baixo, com aviso de fora de soquete', () => {
    const ctx = makeEnv();
    comForro(ctx);
    const falas: string[] = [];
    ctx.env.say = (m) => { falas.push(m); };
    escolher(ctx, 'fam_lampada', 'a60_led');
    tool('component', ctx.env).click(P(5, 3));
    const [l] = todos(ctx, 'fam_lampada');
    expect(l).toBeDefined();
    expect(l!.x).toBeCloseTo(5, 6);
    expect(l!.y).toBeCloseTo(3, 6);
    expect(l!.z).toBeCloseTo(2.5575, 6);
    expect(matrizDoComponente(l!)[10]).toBeCloseTo(-1, 6);
    const b = caixaMundo(ctx, l!);
    expect(b.min[2]).toBeCloseTo(2.4495, 6);
    expect(b.max[2]).toBeCloseTo(2.5575, 6);
    expect(b.max[2]).toBeLessThanOrEqual(2.5575 + 1e-9);
    expect(falas.some((m) => /fora de soquete/i.test(m))).toBe(true);
  });

  it('T8 no forro fica deitada, centrada no clique, entre 2,5275 e 2,5575 m, sem atravessar', () => {
    const ctx = makeEnv();
    comForro(ctx);
    const falas: string[] = [];
    ctx.env.say = (m) => { falas.push(m); };
    escolher(ctx, 'fam_lampada', 't8_600');
    tool('component', ctx.env).click(P(5, 3));
    const [l] = todos(ctx, 'fam_lampada');
    expect(l).toBeDefined();
    const m = matrizDoComponente(l!);
    expect(m[10]).toBeCloseTo(0, 6);
    expect(Math.abs(m[8]!)).toBeCloseTo(1, 6);
    const b = caixaMundo(ctx, l!);
    expect(b.min[0]).toBeCloseTo(4.7, 6);
    expect(b.max[0]).toBeCloseTo(5.3, 6);
    expect(b.min[2]).toBeCloseTo(2.5275, 6);
    expect(b.max[2]).toBeCloseTo(2.5575, 6);
    expect(b.max[2]).toBeLessThanOrEqual(2.5575 + 1e-9);
    expect(falas.some((m2) => /fora de soquete/i.test(m2))).toBe(true);
  });

  it('sem forro nem cota apontada, A60 fica apoiada no piso (0 a 0,108 m) e T8 deitada no piso (0 a 0,03 m)', () => {
    const ctx = makeEnv();
    escolher(ctx, 'fam_lampada', 'a60_led');
    tool('component', ctx.env).click(P(2, 2));
    const a60 = todos(ctx, 'fam_lampada')[0]!;
    expect(a60.z).toBe(0);
    expect(caixaMundo(ctx, a60).min[2]).toBeCloseTo(0, 6);
    expect(caixaMundo(ctx, a60).max[2]).toBeCloseTo(0.108, 6);
    escolher(ctx, 'fam_lampada', 't8_600');
    tool('component', ctx.env).click(P(4, 2));
    const t8 = todos(ctx, 'fam_lampada').find((c) => c.typeId === 't8_600')!;
    const b = caixaMundo(ctx, t8);
    expect(b.min[2]).toBeCloseTo(0, 6);
    expect(b.max[2]).toBeCloseTo(0.03, 6);
    expect(b.min[0]).toBeCloseTo(3.7, 6);
    expect(b.max[0]).toBeCloseTo(4.3, 6);
  });
});

describe('elet-fix-soquete2: soquetes dentro do bojo/calha', () => {
  it('spot embutido: soquete no topo interno (3,045; 2,045; 2,6185) e GU10 dentro do corpo do spot', () => {
    const ctx = makeEnv();
    comForro(ctx);
    const spot = adicionar(ctx, 'spot', 'fam_luminaria_spot_embutido', 'dn20', 3, 2, 0.0575);
    const [soquete] = soqueteDe(ctx, spot);
    expect(soquete).toBeDefined();
    expect(soquete!.posicaoMundo[0]).toBeCloseTo(3.045, 6);
    expect(soquete!.posicaoMundo[1]).toBeCloseTo(2.045, 6);
    // Ficha elet-soquete3: local hInst + A - 1 = 2,561 m + z do componente (0,0575 m) = 2,6185 m (1 mm abaixo do plano
    // dos pinos do sub-corpo da lâmpada, separado do ponto de força no topo).
    expect(soquete!.posicaoMundo[2]).toBeCloseTo(2.6185, 6);
    expect(soquete!.direcaoMundo).toEqual([0, 0, -1]);

    escolher(ctx, 'fam_lampada', 'a60_led');
    const falas: string[] = [];
    ctx.env.say = (m) => { falas.push(m); };
    tool('component', ctx.env).click(P(3.045, 2.045));
    const a60 = todos(ctx, 'fam_lampada')[0]!;
    expect(falas.some((m) => /GU10/.test(m))).toBe(true);
    expect(a60.z).toBeCloseTo(2.5575, 6);
    expect(caixaMundo(ctx, a60).min[2]).toBeCloseTo(2.4495, 6);

    escolher(ctx, 'fam_lampada', 'gu10');
    tool('component', ctx.env).click(P(3.045, 2.045));
    const gu10 = todos(ctx, 'fam_lampada').find((c) => c.typeId === 'gu10')!;
    expect(gu10.z).toBeCloseTo(2.6185, 6);
    expect(matrizDoComponente(gu10)[10]).toBeCloseTo(-1, 6);
    const b = caixaMundo(ctx, gu10);
    const bs = caixaMundo(ctx, spot);
    // GU10 tem 53 mm a partir da boca: 2,6185 - 0,053 = 2,5655 m, dentro do spot (mínimo 2,5575 m).
    expect(b.min[2]).toBeCloseTo(2.5655, 6);
    expect(b.max[2]).toBeCloseTo(2.6185, 6);
    expect(b.min[2]).toBeGreaterThanOrEqual(bs.min[2] - 1e-6);
    expect(b.max[2]).toBeLessThanOrEqual(bs.max[2] + 1e-6);
  });

  it('plafon redondo novo: soquete horizontal (2,096; 3,15; 2,55) e A60 deitada dentro do bojo', () => {
    const ctx = makeEnv();
    const plafon = adicionar(ctx, 'plafon', 'fam_luminaria_plafon_redondo', null, 2, 3, 0);
    const [soquete] = soqueteDe(ctx, plafon);
    expect(soquete).toBeDefined();
    expect(soquete!.posicaoMundo[0]).toBeCloseTo(2.096, 6);
    expect(soquete!.posicaoMundo[1]).toBeCloseTo(3.15, 6);
    expect(soquete!.posicaoMundo[2]).toBeCloseTo(2.55, 6);
    expect(soquete!.direcaoMundo).toEqual([1, 0, 0]);

    escolher(ctx, 'fam_lampada', 'a60_led');
    tool('component', ctx.env).click(P(2.15, 3.15));
    const l = todos(ctx, 'fam_lampada')[0]!;
    expect(l.x).toBeCloseTo(2.096, 6);
    expect(l.y).toBeCloseTo(3.15, 6);
    expect(l.z).toBeCloseTo(2.55, 6);
    expect(matrizDoComponente(l)[8]).toBeCloseTo(1, 6);
    const b = caixaMundo(ctx, l);
    expect(b.min[0]).toBeCloseTo(2.096, 6);
    expect(b.max[0]).toBeCloseTo(2.204, 6);
    expect(b.min[2]).toBeCloseTo(2.52, 6);
    expect(b.max[2]).toBeCloseTo(2.58, 6);
  });

  it('plafon antigo: A60 fica deitada dentro do bojo (x 1,646–1,754; z 2,4875–2,5475)', () => {
    const ctx = makeEnv();
    const plafon = adicionar(ctx, 'plafon', 'fam_luz_plafon', null, 1.5, 1.8, 2.4775);
    const [soquete] = soqueteDe(ctx, plafon);
    expect(soquete).toBeDefined();
    expect(soquete!.posicaoMundo[0]).toBeCloseTo(1.646, 6);
    expect(soquete!.posicaoMundo[1]).toBeCloseTo(2, 6);
    expect(soquete!.posicaoMundo[2]).toBeCloseTo(2.5175, 6);
    expect(soquete!.direcaoMundo).toEqual([1, 0, 0]);

    escolher(ctx, 'fam_lampada', 'a60_led');
    tool('component', ctx.env).click(P(1.7, 2));
    const l = todos(ctx, 'fam_lampada')[0]!;
    expect(l.x).toBeCloseTo(1.646, 6);
    expect(l.y).toBeCloseTo(2, 6);
    expect(l.z).toBeCloseTo(2.5175, 6);
    expect(matrizDoComponente(l)[8]).toBeCloseTo(1, 6);
    expect(matrizDoComponente(l)[10]).toBeCloseTo(0, 6);
    const b = caixaMundo(ctx, l);
    expect(b.min[0]).toBeCloseTo(1.646, 6);
    expect(b.max[0]).toBeCloseTo(1.754, 6);
    expect(b.min[2]).toBeCloseTo(2.4875, 6);
    expect(b.max[2]).toBeCloseTo(2.5475, 6);
  });

  it('calha T8: T8 600 deitada dentro da calha e troca de tipo posterior reencaixa no bocal', () => {
    const ctx = makeEnv();
    const calha = adicionar(ctx, 'calha', 'fam_luminaria_calha_t8', 't8_1x600', 4, 2, 2.4875);
    const sockets = soqueteDe(ctx, calha);
    expect(sockets[0]!.posicaoMundo[2]).toBeCloseTo(2.5176, 6);

    // Caminho da conferência: entra como tipo padrão A60 (incompatível), fica no forro; depois o tipo vira T8 600.
    carregar(ctx, 'fam_lampada');
    const l = adicionar(ctx, 'lamp0', 'fam_lampada', null, 4.3, 2.06, 0);
    const r = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, ctx.store.project.componentFamilies!.fam_lampada!, l, { levelId: 'lv_0' });
    expect(r.situacao).toBe('soquete_incompativel');
    expect(r.tipoNecessario).toBe('T8 (G13)');
    ctx.store.derive = (b, a, p) => reencaixarLampadasPorTrocaDeTipo(b, a, p);
    ctx.store.exec({ type: 'updateComponent', id: 'lamp0', patch: { typeId: 't8_600' } });
    const encaixada = ctx.store.project.elements.lamp0 as Component;
    expect(encaixada.x).toBeCloseTo(4, 6);
    expect(encaixada.y).toBeCloseTo(2.06, 6);
    expect(encaixada.z).toBeCloseTo(2.5176, 6);
    const m = matrizDoComponente(encaixada);
    expect(m[8]).toBeCloseTo(1, 6);
    expect(m[10]).toBeCloseTo(0, 6);
    const b = caixaMundo(ctx, encaixada);
    expect(b.min[0]).toBeGreaterThanOrEqual(4 - 1e-6);
    expect(b.max[0]).toBeLessThanOrEqual(4.6 + 1e-6);
    expect(b.min[2]).toBeGreaterThanOrEqual(2.4875 - 1e-6);
    expect(b.max[2]).toBeLessThanOrEqual(2.5575 + 1e-6);
  });

  it('forro modular fica rente ao forro: topo em 2,5575 m e base em 2,4475 m, sem atravessar os 2,60 m', () => {
    const ctx = makeEnv();
    comForro(ctx);
    escolher(ctx, 'fam_luminaria_forro_modular');
    tool('component', ctx.env).click(P(3, 4));
    const [l] = todos(ctx, 'fam_luminaria_forro_modular');
    expect(l).toBeDefined();
    const b = caixaMundo(ctx, l!);
    expect(b.min[2]).toBeCloseTo(2.4475, 6);
    expect(b.max[2]).toBeCloseTo(2.5575, 6);
    expect(b.max[2]).toBeLessThanOrEqual(2.6 + 1e-9);
  });
});

type CtxFluido = ReturnType<typeof makeEnv>;

function comp(p: Project, id: Id): Component {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
}

function cenarioGrande(): CtxFluido {
  const p = createEmptyProject('fix-soquete2-grande');
  const familias: Record<string, Familia> = {};
  for (const id of ['fam_lampada', 'fam_luminaria_spot_embutido', 'fam_luminaria_calha_t8', 'fam_luminaria_forro_modular']) {
    familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  }
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  p.elements.cf = {
    ...makeCeiling({
      id: 'cf', typeId: 'ct_gesso', levelId: 'lv_0', heightOffset: 2.6,
      boundary: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
    }),
    order: 1,
  };
  p.elements.s0 = {
    id: 's0', kind: 'component', familyId: 'fam_luminaria_spot_embutido', typeId: 'dn20', levelId: 'lv_0', order: 2,
    x: 3, y: 3, z: 0.0575, rotation: 0, mirrored: false, mark: 's0',
  };
  const FAMILIAS = ['fam_lampada', 'fam_luminaria_spot_embutido', 'fam_luminaria_calha_t8', 'fam_luminaria_forro_modular'] as const;
  let order = 3;
  for (let i = 0; i < 299; i++) {
    const familyId = FAMILIAS[i % FAMILIAS.length]!;
    const f = familias[familyId]!;
    const id = `c${i}`;
    p.elements[id] = {
      id, kind: 'component', familyId, typeId: f.tipoPadrao ?? null, levelId: 'lv_0', order: order++,
      x: 20 + (i % 20) * 3, y: 20 + Math.floor(i / 20) * 3, z: familyId === 'fam_lampada' ? 2.5 : 0.0575,
      rotation: 0, mirrored: false, mark: id,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('elet-fix-soquete2: fluidez em cena de 300 componentes', () => {
  it('prévia e inserção com forro não resolvem os outros componentes; teto de tempo folgado', () => {
    const ctx = cenarioGrande();
    const ids = Object.keys(ctx.store.project.elements).filter((id) => isComponent(ctx.store.project.elements[id]));
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    escolher(ctx, 'fam_lampada', 'a60_led');
    const t = tool('component', ctx.env);
    // Aquece o cache de forros e do spot s0.
    t.move(P(3.045, 3.045));
    zera();
    const t0 = performance.now();
    for (let k = 0; k < 20; k++) t.move(P(3.045 + (k % 5) * 0.01, 3.045));
    const msPrevia = performance.now() - t0;
    expect(espiao.novas).toBeLessThanOrEqual(3);
    expect(espiao.novos.filter((id) => id !== 'preview' && id !== 's0')).toEqual([]);
    expect(msPrevia).toBeLessThan(2000);

    // Inserção no vazio sob o forro (90; 90): A60 apoia na face inferior (2,5575 m) sem tocar os outros 299.
    const outrosAntes = ids.map((id) => structuredClone(comp(ctx.store.project, id)));
    zera();
    const tInserir = performance.now();
    t.click(P(90, 90));
    const msInserir = performance.now() - tInserir;
    const nova = todos(ctx, 'fam_lampada').find((c) => !ids.includes(c.id))!;
    expect(nova).toBeDefined();
    expect(nova.z).toBeCloseTo(2.5575, 6);
    expect(caixaMundo(ctx, nova).max[2]).toBeCloseTo(2.5575, 6);
    expect(caixaMundo(ctx, nova).min[2]).toBeCloseTo(2.4495, 6);
    expect(ids.map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual(outrosAntes);
    for (const id of ids) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(espiao.novos.filter((id) => id !== 'preview' && id !== 's0' && id !== nova.id)).toEqual([]);
    expect(espiao.novas).toBeLessThanOrEqual(4);
    expect(msInserir).toBeLessThan(2000);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] fix-soquete2: prévia A60 perto de spot em 20 movimentos ${msPrevia.toFixed(1)} ms, inserir no forro ${msInserir.toFixed(1)} ms, novas resoluções ${espiao.novas}`);
  }, 60_000);

  it('troca de tipo de uma lâmpada na calha só recalcula a própria lâmpada', () => {
    const ctx = cenarioGrande();
    const calha = adicionar(ctx, 'calha0', 'fam_luminaria_calha_t8', 't8_1x600', 95, 95, 2.4875);
    const lamp = adicionar(ctx, 'lamp0', 'fam_lampada', null, 95.3, 95.06, 2.5575);
    expect(calha.id).toBe('calha0');
    ctx.store.derive = (b, a, p) => reencaixarLampadasPorTrocaDeTipo(b, a, p);
    const ids = Object.keys(ctx.store.project.elements).filter((id) => isComponent(ctx.store.project.elements[id]));
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    zera();
    const t0 = performance.now();
    ctx.store.exec({ type: 'updateComponent', id: lamp.id, patch: { typeId: 't8_600' } });
    const ms = performance.now() - t0;
    const c = comp(ctx.store.project, lamp.id);
    expect(c.x).toBeCloseTo(95, 6);
    expect(c.y).toBeCloseTo(95.06, 6);
    expect(c.z).toBeCloseTo(2.5176, 6);
    expect(ms).toBeLessThan(2000);
    // Só a lâmpada trocada e a calha candidata podem ser resolvidas; os demais ficam idênticos.
    expect(espiao.novos.filter((id) => id !== lamp.id && id !== 'calha0')).toEqual([]);
    for (const id of ids) if (id !== lamp.id) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] fix-soquete2: troca de tipo da lâmpada na calha em ${ms.toFixed(1)} ms, resoluções novas ${espiao.novas}`);
  }, 60_000);
});
