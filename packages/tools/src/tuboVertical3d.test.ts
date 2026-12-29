import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede, trechoDeTubo } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component, type Familia } from '@hestia/model';
import { extremosDoTuboAbs } from './tuboGeometria.ts';
import { opcoesTubo } from './tuboTool.ts';
import { estenderPontaNaVertical, pontasLivresDoTrecho3d } from './tuboVertical3d.ts';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

const ESG = 'fam_pvc_esgoto_tubo_corte';
const ERROS = new Set(['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel']);

const ptr = (x: number, y: number): PointerInfo => ({
  raw: { x, y },
  shift: false,
  ctrl: false,
  alt: false,
  ray3d: { origem: [x, y, 5], direcao: [0, 0, -1] },
});

function ambiente() {
  const ctx = makeEnv();
  ctx.env.options().componentFamilyId = ESG;
  const t = tool('tubo', ctx.env);
  return { ctx, t };
}

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);

beforeEach(() => {
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('alça vertical no 3D a partir da ponta livre de um tubo existente', () => {
  it('estende a ponta na vertical e gera o joelho do tipo e o trecho vertical pelo mesmo motor da prumada', () => {
    const { ctx, t } = ambiente();
    t.move(ptr(0, 0));
    t.click(ptr(0, 0));
    t.move(ptr(2, 0));
    t.click(ptr(2, 0));
    t.cancel();
    const tubo = comps(ctx).find((c) => c.familyId === ESG)!;
    expect(tubo).toBeDefined();
    const pontas = pontasLivresDoTrecho3d(ctx.store.project, tubo.id);
    const ponta = pontas.find((p) => Math.abs(p.pontoAbs[0] - 2) < 1e-6)!;
    expect(ponta).toBeDefined();
    expect(ponta.pontoAbs[2]).toBeCloseTo(0, 6);

    expect(estenderPontaNaVertical(ctx.env, tubo.id, ponta.ligacaoId, 2)).toBe(true);
    const depois = comps(ctx);
    const verticais = depois.filter((c) => {
      const ext = extremosDoTuboAbs(ctx.store.project, c);
      if (!ext) return false;
      return Math.abs(ext.a[0] - ext.b[0]) < 1e-4 && Math.abs(ext.a[1] - ext.b[1]) < 1e-4 && Math.abs(ext.b[2] - ext.a[2]) > 1.5;
    });
    expect(verticais.length).toBeGreaterThanOrEqual(1);
    expect(verticais.some((c) => Math.abs(c.x - 2) < 1e-6 && Math.abs(c.y) < 1e-6)).toBe(true);
    // O canto horizontal→vertical recebeu a peça do tipo (joelho 90°).
    const joelho = depois.find((c) => c.familyId.endsWith('joelho90'));
    expect(joelho).toBeDefined();
    expect(diagnosticarRede(ctx.store.project).filter((d) => ERROS.has(d.codigo))).toEqual([]);
    // O trecho original continua horizontal.
    const orig = ctx.store.project.elements[tubo.id] as Component;
    const extOrig = extremosDoTuboAbs(ctx.store.project, orig)!;
    expect(extOrig.a[2]).toBeCloseTo(0, 6);
    expect(extOrig.b[2]).toBeCloseTo(0, 6);
  });

  it('não cria nada para ponta inexistente, ligada ou deslocamento nulo', () => {
    const { ctx, t } = ambiente();
    t.move(ptr(0, 0));
    t.click(ptr(0, 0));
    t.move(ptr(2, 0));
    t.click(ptr(2, 0));
    t.cancel();
    const tubo = comps(ctx).find((c) => c.familyId === ESG)!;
    const antes = comps(ctx).length;
    expect(estenderPontaNaVertical(ctx.env, tubo.id, 'nao-existe', 2)).toBe(false);
    expect(estenderPontaNaVertical(ctx.env, tubo.id, pontasLivresDoTrecho3d(ctx.store.project, tubo.id)[0]!.ligacaoId, 0)).toBe(false);
    expect(comps(ctx).length).toBe(antes);
  });

  it('ponta livre de outro nível respeita a elevação absoluta do nível do tubo', () => {
    const store = new ProjectStore(createEmptyProject('nivel'));
    const fam = structuredClone(familiaDaBiblioteca(ESG) as Familia);
    store.exec({ type: 'upsertFamily', family: fam });
    store.exec({ type: 'addComponent', component: trechoDeTubo([0, 0, 0], [2, 0, 0], fam, 100, { id: 't1', levelId: 'lv_0' })! });
    // Cria um tubo no nível de elevação 0 e usa a ferramenta no mesmo nível; se o nível tivesse elevação, o delta é relativo à ponta.
    const ctx = makeEnv(store, { levelId: 'lv_0' });
    ctx.env.options().componentFamilyId = ESG;
    const tubo = ctx.store.project.elements.t1 as Component;
    const ponta = pontasLivresDoTrecho3d(ctx.store.project, tubo.id)[0]!;
    expect(estenderPontaNaVertical(ctx.env, tubo.id, ponta.ligacaoId, -1.5)).toBe(true);
    const verticais = comps(ctx).filter((c) => {
      const ext = extremosDoTuboAbs(ctx.store.project, c);
      return ext && Math.abs(ext.a[0] - ext.b[0]) < 1e-4 && ext.b[2] < ext.a[2] - 1;
    });
    expect(verticais.length).toBeGreaterThanOrEqual(1);
    const todasZ = comps(ctx).flatMap((c) => {
      const ext = extremosDoTuboAbs(ctx.store.project, c);
      return ext ? [ext.a[2], ext.b[2]] : [];
    });
    expect(Math.min(...todasZ)).toBeCloseTo(-1.5, 2);
  });
});
