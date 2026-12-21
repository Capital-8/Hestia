import { describe, expect, it, vi } from 'vitest';
import { caixaDoComponente, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeCeiling,
  makeLevel,
  matrizDoComponente,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';
import { ajustarLampadaAoSoqueteDetalhado } from './encaixeSoquete.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import { createTool } from './registry.ts';

/*
 * Ficha elet-soquete3 (0.3.1): geometria do encaixe por combinação (A60, T8, GU10, MR16, PAR30, vela E14 e dicroica nas
 * luminárias compatíveis). Para cada par, a base da lâmpada coincide com a boca do soquete (plano <= 1 mm, eixo <= 0,5 mm),
 * o eixo da lâmpada segue o eixo do soquete e a caixa envolvente da lâmpada fica dentro do corpo/bojo da luminária.
 * Também confere a fluidez em cena de 300 componentes (contagem de resoluções e teto de tempo).
 * Números literais escritos à mão; nada é calculado pelo código testado.
 */

const espiao = vi.hoisted(() => ({
  resolucoes: 0,
  novas: 0,
  resolvidos: [] as string[],
  novos: [] as string[],
  pegadas: 0,
  caixas: 0,
  caixasLocais: 0,
  corposDoNivel: 0,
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
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => {
      espiao.pegadas++;
      return m.pegadaDoComponente(...a);
    },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => {
      espiao.caixasLocais++;
      return m.caixaLocalDoComponente(...a);
    },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => {
      espiao.caixas++;
      return m.caixaDoComponente(...a);
    },
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => {
      espiao.corposDoNivel++;
      return m.corposDoNivel(...a);
    },
  };
});

type Ctx = ReturnType<typeof makeEnv>;

function carregar(ctx: Ctx, familiaId: string): void {
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  if (!ctx.store.project.componentFamilies?.[familiaId]) {
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  }
}

function escolher(ctx: Ctx, familiaId: string, tipoId: string | null = null): void {
  carregar(ctx, familiaId);
  ctx.options.componentFamilyId = familiaId;
  ctx.options.componentTypeId = tipoId;
  ctx.options.caixaNoForro = false;
}

function comForro(ctx: Ctx, altura = 2.6): void {
  ctx.store.exec({
    type: 'addCeiling',
    ceiling: makeCeiling({
      id: 'cf1', typeId: 'ct_gesso', levelId: 'lv_0', heightOffset: altura,
      boundary: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
    }),
  });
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

function inserirHostPelaFerramenta(ctx: Ctx, familiaId: string, tipoId: string | null, x: number, y: number): Component {
  escolher(ctx, familiaId, tipoId);
  const antes = new Set(Object.keys(ctx.store.project.elements));
  tool('component', ctx.env).click(P(x, y));
  const host = Object.values(ctx.store.project.elements).find((e): e is Component => isComponent(e) && !antes.has(e.id) && e.familyId === familiaId);
  if (!host) throw new Error(`host não inserido: ${familiaId}`);
  return host;
}

const caixaMundo = (p: Project, c: Component) => {
  const caixa = caixaDoComponente(p, c);
  if (!caixa) throw new Error(`sem caixa: ${c.id}`);
  return caixa;
};

const sub = (a: readonly number[], b: readonly number[]): [number, number, number] => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const escala = (a: readonly number[], k: number): [number, number, number] => [a[0]! * k, a[1]! * k, a[2]! * k];
const norma = (a: readonly number[]): number => Math.hypot(a[0]!, a[1]!, a[2]!);
const produto = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cruzado = (a: readonly number[], b: readonly number[]): [number, number, number] => [
  a[1]! * b[2]! - a[2]! * b[1]!,
  a[2]! * b[0]! - a[0]! * b[2]!,
  a[0]! * b[1]! - a[1]! * b[0]!,
];

interface Caso {
  nome: string;
  host: string;
  tipoHost: string | null;
  lampada: string;
  click: { x: number; y: number };
  /** Soquete de parede/arandela entra pela adição direta (sem forro). */
  manual?: boolean;
}

const CASOS: readonly Caso[] = [
  { nome: 'A60 no plafon antigo', host: 'fam_luz_plafon', tipoHost: null, lampada: 'a60_led', click: { x: 1.7, y: 2.2 } },
  { nome: 'A60 no plafon redondo', host: 'fam_luminaria_plafon_redondo', tipoHost: null, lampada: 'a60_led', click: { x: 2, y: 3 } },
  { nome: 'A60 no plafon quadrado', host: 'fam_luminaria_plafon_quadrado', tipoHost: null, lampada: 'a60_led', click: { x: 2, y: 3 } },
  { nome: 'A60 no pendente', host: 'fam_luminaria_pendente', tipoHost: null, lampada: 'a60_led', click: { x: 6, y: 2 } },
  { nome: 'A60 na arandela', host: 'fam_luminaria_arandela', tipoHost: null, lampada: 'a60_led', click: { x: 2, y: 3 }, manual: true },
  { nome: 'PAR30 no plafon redondo', host: 'fam_luminaria_plafon_redondo', tipoHost: null, lampada: 'par30_e27', click: { x: 2, y: 3 } },
  { nome: 'PAR30 no pendente', host: 'fam_luminaria_pendente', tipoHost: null, lampada: 'par30_e27', click: { x: 6, y: 2 } },
  { nome: 'GU10 no spot embutido', host: 'fam_luminaria_spot_embutido', tipoHost: 'dn20', lampada: 'gu10', click: { x: 3, y: 2 } },
  { nome: 'Dicroica no spot embutido', host: 'fam_luminaria_spot_embutido', tipoHost: 'dn20', lampada: 'dicroica', click: { x: 3, y: 2 } },
  { nome: 'MR16 no spot embutido', host: 'fam_luminaria_spot_embutido', tipoHost: 'dn20', lampada: 'mr16_gu53', click: { x: 3, y: 2 } },
  { nome: 'GU10 no spot de sobrepor', host: 'fam_luminaria_spot_sobrepor', tipoHost: 'dn20', lampada: 'gu10', click: { x: 3, y: 2 } },
  { nome: 'Dicroica no spot de trilho', host: 'fam_luminaria_spot_trilho', tipoHost: 'dn20', lampada: 'dicroica', click: { x: 3, y: 2 } },
  { nome: 'T8 600 na calha T8 600', host: 'fam_luminaria_calha_t8', tipoHost: 't8_1x600', lampada: 't8_600', click: { x: 4, y: 2 } },
  { nome: 'T8 600 no forro modular', host: 'fam_luminaria_forro_modular', tipoHost: 'mod600', lampada: 't8_600', click: { x: 3, y: 1.5 } },
];

function conferirEncaixe(host: Component, lampada: Component, p: Project, nome: string, comporta = true): void {
  const resHost = resolverComponente(p, host);
  const resLamp = resolverComponente(p, lampada);
  const sockets = ligacoesDoComponenteNoMundo(resHost, host).filter((l) => l.id === 'soquete' || l.sistema === 'Soquete');
  const soqueteLamp = ligacoesDoComponenteNoMundo(resLamp, lampada).find((l) => l.id === 'soquete' || l.sistema === 'Soquete');
  expect(sockets.length, `${nome}: soquete do host`).toBeGreaterThan(0);
  expect(soqueteLamp, `${nome}: soquete da lâmpada`).toBeDefined();
  // O encaixe escolhido é o soquete mais próximo da base da lâmpada (o mais próximo em planta).
  const alvo = [...sockets].sort((a, b) => norma(sub(a.posicaoMundo, soqueteLamp!.posicaoMundo)) - norma(sub(b.posicaoMundo, soqueteLamp!.posicaoMundo)))[0]!;
  const d = sub(soqueteLamp!.posicaoMundo, alvo.posicaoMundo);
  const dir = alvo.direcaoMundo;
  const aoLongo = produto(d, dir);
  const perpendicular = sub(d, escala(dir, aoLongo));
  expect(norma(perpendicular), `${nome}: mesmo eixo (<= 0,5 mm)`).toBeLessThanOrEqual(0.0005);
  expect(Math.abs(aoLongo), `${nome}: plano da boca (<= 1 mm)`).toBeLessThanOrEqual(0.001);
  const eixo = [matrizDoComponente(lampada)[8]!, matrizDoComponente(lampada)[9]!, matrizDoComponente(lampada)[10]!] as const;
  expect(norma(cruzado(eixo, dir)), `${nome}: eixo da lâmpada paralelo ao soquete`).toBeLessThan(1e-6);
  const tubular = lampada.typeId === 't8_600' || lampada.typeId === 't8_1200' || lampada.typeId === 't8_1500';
  if (!tubular) expect(produto(eixo, dir), `${nome}: sentido do eixo`).toBeGreaterThan(0.999999);
  else expect(Math.abs(produto(eixo, dir)), `${nome}: sentido do eixo T8`).toBeGreaterThan(0.999999);
  if (comporta) {
    const bl = caixaMundo(p, lampada);
    const bh = caixaMundo(p, host);
    expect(bl.min[0], `${nome}: x mínimo dentro do corpo`).toBeGreaterThanOrEqual(bh.min[0] - 1e-6);
    expect(bl.max[0], `${nome}: x máximo dentro do corpo`).toBeLessThanOrEqual(bh.max[0] + 1e-6);
    expect(bl.min[1], `${nome}: y mínimo dentro do corpo`).toBeGreaterThanOrEqual(bh.min[1] - 1e-6);
    expect(bl.max[1], `${nome}: y máximo dentro do corpo`).toBeLessThanOrEqual(bh.max[1] + 1e-6);
    expect(bl.min[2], `${nome}: z mínimo dentro do corpo`).toBeGreaterThanOrEqual(bh.min[2] - 1e-6);
    expect(bl.max[2], `${nome}: z máximo dentro do corpo`).toBeLessThanOrEqual(bh.max[2] + 1e-6);
  }
}

describe('elet-soquete3: encaixe geométrico por combinação de lâmpada e luminária', () => {
  for (const caso of CASOS) {
    it(`${caso.nome}: boca/eixo coincidem e a lâmpada fica dentro do corpo`, () => {
      const ctx = makeEnv();
      comForro(ctx);
      let host: Component;
      if (caso.manual) {
        host = adicionar(ctx, 'host', caso.host, caso.tipoHost, caso.click.x, caso.click.y, 0);
      } else {
        host = inserirHostPelaFerramenta(ctx, caso.host, caso.tipoHost, caso.click.x, caso.click.y);
      }
      carregar(ctx, 'fam_lampada');
      const socket = ligacoesDoComponenteNoMundo(resolverComponente(ctx.store.project, host), host)
        .find((l) => l.id === 'soquete' || l.sistema === 'Soquete');
      expect(socket, `${caso.nome}: soquete`).toBeDefined();
      const rascunho: Component = {
        id: 'lamp0', kind: 'component', familyId: 'fam_lampada', typeId: caso.lampada, levelId: 'lv_0', order: 999,
        x: socket!.posicaoMundo[0], y: socket!.posicaoMundo[1], z: 0, rotation: 0, mirrored: false, mark: 'lamp0',
      };
      const r = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, ctx.store.project.componentFamilies!.fam_lampada!, rascunho, { levelId: 'lv_0', ignorarCota: true });
      expect(r.situacao, `${caso.nome}: situação`).toBe('encaixada');
      conferirEncaixe(host, r.componente, ctx.store.project, caso.nome);
      // A lâmpada também não sobe acima do topo do forro quando a luminária fica abaixo dele (spot embutido entra no forro).
      const bh = caixaMundo(ctx.store.project, host);
      const bl = caixaMundo(ctx.store.project, r.componente);
      if (bh.max[2] <= 2.6 + 1e-6) expect(bl.max[2], `${caso.nome}: não atravessa o forro`).toBeLessThanOrEqual(2.6 + 1e-6);
    });
  }

  it('vela E14 encaixa num soquete de base E14 compatível (fixture genérico do mesmo tamanho de plafon)', () => {
    const ctx = makeEnv();
    comForro(ctx);
    const famE14 = structuredClone(familiaDaBiblioteca('fam_luminaria_plafon_redondo')!);
    famE14.id = 'fam_soquete_e14_teste';
    famE14.nome = 'Soquete E14 de teste';
    famE14.ligacoes = (famE14.ligacoes ?? []).map((l) => l.id === 'soquete'
      ? { ...l, posicao: ['L / 2 - 50', 'P / 2', 'hInst + A / 2'], direcao: ['-1', '0', '0'], diametro: '14', propriedades: { corpoParaDentro: '1' } }
      : l);
    ctx.store.exec({ type: 'upsertFamily', family: famE14 });
    ctx.options.componentFamilyId = famE14.id;
    ctx.options.componentTypeId = null;
    ctx.options.caixaNoForro = false;
    tool('component', ctx.env).click(P(2, 3));
    const host = Object.values(ctx.store.project.elements).find((e): e is Component => isComponent(e) && e.familyId === famE14.id)!;
    carregar(ctx, 'fam_lampada');
    const socket = ligacoesDoComponenteNoMundo(resolverComponente(ctx.store.project, host), host)
      .find((l) => l.id === 'soquete' || l.sistema === 'Soquete')!;
    const rascunho: Component = {
      id: 'lamp0', kind: 'component', familyId: 'fam_lampada', typeId: 'vela_e14', levelId: 'lv_0', order: 999,
      x: socket.posicaoMundo[0], y: socket.posicaoMundo[1], z: 0, rotation: 0, mirrored: false, mark: 'lamp0',
    };
    const r = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, ctx.store.project.componentFamilies!.fam_lampada!, rascunho, { levelId: 'lv_0', ignorarCota: true });
    expect(r.situacao).toBe('encaixada');
    conferirEncaixe(host, r.componente, ctx.store.project, 'vela E14');
  });

  it('soquete de porcelana (fixture E27 de biblioteca) recebe a A60 com base na boca e sem atravessar o forro', () => {
    const ctx = makeEnv();
    comForro(ctx);
    const famSoquete = structuredClone(familiaDaBiblioteca('fam_luz_plafon')!);
    famSoquete.id = 'fam_soquete_porcelana_teste';
    famSoquete.nome = 'Soquete de porcelana de teste';
    famSoquete.ligacoes = (famSoquete.ligacoes ?? []).map((l) => l.id === 'soquete'
      ? { ...l, posicao: ['L / 2', 'P / 2', 'A / 2'], direcao: ['1', '0', '0'], propriedades: {} }
      : l);
    ctx.store.exec({ type: 'upsertFamily', family: famSoquete });
    ctx.options.componentFamilyId = famSoquete.id;
    ctx.options.componentTypeId = null;
    ctx.options.caixaNoForro = false;
    tool('component', ctx.env).click(P(2, 3));
    const host = Object.values(ctx.store.project.elements).find((e): e is Component => isComponent(e) && e.familyId === famSoquete.id)!;
    carregar(ctx, 'fam_lampada');
    const socket = ligacoesDoComponenteNoMundo(resolverComponente(ctx.store.project, host), host)
      .find((l) => l.id === 'soquete' || l.sistema === 'Soquete')!;
    const rascunho: Component = {
      id: 'lamp0', kind: 'component', familyId: 'fam_lampada', typeId: 'a60_led', levelId: 'lv_0', order: 999,
      x: socket.posicaoMundo[0], y: socket.posicaoMundo[1], z: 0, rotation: 0, mirrored: false, mark: 'lamp0',
    };
    const r = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, ctx.store.project.componentFamilies!.fam_lampada!, rascunho, { levelId: 'lv_0', ignorarCota: true });
    expect(r.situacao).toBe('encaixada');
    conferirEncaixe(host, r.componente, ctx.store.project, 'soquete E27');
  });

  it('A60 em soquete GU10 continua incompatível (avisa GU10) e não é presa a outro soquete', () => {
    const ctx = makeEnv();
    comForro(ctx);
    const host = inserirHostPelaFerramenta(ctx, 'fam_luminaria_spot_embutido', 'dn20', 3, 2);
    carregar(ctx, 'fam_lampada');
    const socket = ligacoesDoComponenteNoMundo(resolverComponente(ctx.store.project, host), host)
      .find((l) => l.id === 'soquete' || l.sistema === 'Soquete')!;
    const rascunho: Component = {
      id: 'lamp0', kind: 'component', familyId: 'fam_lampada', typeId: 'a60_led', levelId: 'lv_0', order: 999,
      x: socket.posicaoMundo[0], y: socket.posicaoMundo[1], z: 0, rotation: 0, mirrored: false, mark: 'lamp0',
    };
    const r = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, ctx.store.project.componentFamilies!.fam_lampada!, rascunho, { levelId: 'lv_0', ignorarCota: true });
    expect(r.situacao).toBe('soquete_incompativel');
    expect(r.tipoNecessario).toBe('GU10');
    expect(r.componente.rotation).toBe(0);
  });
});

type CtxFluido = Ctx;

function comp(p: Project, id: Id): Component {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
}

function zera(): void {
  espiao.resolucoes = 0;
  espiao.novas = 0;
  espiao.resolvidos = [];
  espiao.novos = [];
  espiao.pegadas = 0;
  espiao.caixas = 0;
  espiao.caixasLocais = 0;
  espiao.corposDoNivel = 0;
}

const HOSPEDES_GRANDE: ReadonlyArray<readonly [string, string | null]> = [
  ['fam_luminaria_plafon_redondo', 'dn20'],
  ['fam_luminaria_plafon_quadrado', 'dn20'],
  ['fam_luminaria_spot_embutido', 'dn20'],
  ['fam_luminaria_spot_sobrepor', 'dn20'],
  ['fam_luminaria_spot_trilho', 'dn20'],
  ['fam_luminaria_pendente', 'dn20'],
  ['fam_luminaria_arandela', 'dn20'],
  ['fam_luminaria_calha_t8', 't8_1x600'],
  ['fam_luminaria_forro_modular', 'mod600'],
  ['fam_luz_plafon', null],
] as const;

function cenarioGrande(): CtxFluido {
  const p = createEmptyProject('soquete3-grande');
  const familias: Record<string, Familia> = {};
  familias.fam_lampada = structuredClone(familiaDaBiblioteca('fam_lampada')!);
  for (const [id] of HOSPEDES_GRANDE) familias[id] = structuredClone(familiaDaBiblioteca(id)!);
  p.componentFamilies = familias;
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  let order = 1;
  for (let i = 0; i < 300; i++) {
    const id = `c${i}`;
    const [familiaId, tipoId] = i === 0
      ? ['fam_lampada', 'a60_led'] as const
      : (() => { const [f, t] = HOSPEDES_GRANDE[(i - 1) % HOSPEDES_GRANDE.length]!; return [f, t] as const; })();
    p.elements[id] = {
      id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0',
      order: order++, x: i === 0 ? 1 : (i % 20) * 4 + 2, y: i === 0 ? 1 : Math.floor(i / 20) * 4 + 2, z: 2.5, rotation: 0, mirrored: false, mark: id,
    };
  }
  return makeEnv(new ProjectStore(p));
}

describe('elet-soquete3: fluidez em cena de 300 componentes (soquetes e lâmpadas)', () => {
  it('selecionar, ativar/desativar, mover ou inserir um não recalcula os outros; teto de tempo folgado', () => {
    const ctx = cenarioGrande();
    const ids = Object.keys(ctx.store.project.elements).filter((id) => isComponent(ctx.store.project.elements[id]));
    const select = tool('select', ctx.env);
    for (let k = 0; k < 5; k++) select.move(P(1 + k * 0.01, 1));
    select.move(P(3, 1));

    zera();
    const tSel = performance.now();
    for (let k = 0; k < 20; k++) select.move(P(1 + (k % 5) * 0.01, 1));
    const msSel = performance.now() - tSel;
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);
    expect(new Set(espiao.resolvidos)).toEqual(new Set(['c0']));
    expect(msSel).toBeLessThan(2000);

    ctx.env.setSelection(['c0']);
    zera();
    for (const id of ['move', 'copy', 'rotate', 'mirror', 'array', 'align', 'paste'] as const) {
      const t = createTool(id, ctx.env);
      t.start();
      t.cancel?.();
    }
    expect(espiao.pegadas).toBe(0);
    expect(espiao.caixas).toBe(0);
    expect(espiao.caixasLocais).toBe(0);

    ctx.env.setSelection(['c0']);
    const aquecimento = tool('move', ctx.env);
    aquecimento.move?.(P(1, 1));
    const outrosAntes = ids.filter((id) => id !== 'c0').map((id) => structuredClone(comp(ctx.store.project, id)));
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, comp(ctx.store.project, id))]));
    zera();
    const tMove = performance.now();
    const mover = tool('move', ctx.env);
    clickAt(mover, 1, 1);
    for (let k = 1; k <= 30; k++) {
      mover.move?.(P(1 + k * 0.005, 1 + k * 0.0025));
      mover.preview?.();
    }
    clickAt(mover, 1.15, 1.075);
    const msMove = performance.now() - tMove;
    expect(comp(ctx.store.project, 'c0').x).toBeCloseTo(1.15, 6);
    expect(ids.filter((id) => id !== 'c0').map((id) => structuredClone(comp(ctx.store.project, id)))).toEqual(outrosAntes);
    expect(espiao.resolvidos.every((id) => id === 'c0' || id === 'preview')).toBe(true);
    for (const id of ids) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    expect(msMove).toBeLessThan(3000);

    // Inserir uma lâmpada nova no vazio não resolve os outros 300 componentes.
    escolher(ctx, 'fam_lampada', 'a60_led');
    const tInserir = performance.now();
    zera();
    tool('component', ctx.env).click(P(90, 90));
    const msInserir = performance.now() - tInserir;
    expect(espiao.novos.filter((id) => id !== 'c0' && ids.includes(id))).toEqual([]);
    expect(msInserir).toBeLessThan(2000);
    for (const id of ids) expect(resolverComponente(ctx.store.project, comp(ctx.store.project, id))).toBe(referencias.get(id));
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] soquete3 300: seleção ${msSel.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms, inserir ${msInserir.toFixed(1)} ms, resoluções novas ${espiao.novas}`);
  }, 60_000);
});
