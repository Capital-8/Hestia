import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede } from '@hestia/engine';
import {
  FAMILIA_ARMARIO,
  isComponent,
  levelElevation,
  makeLevel,
  makeSlab,
  makeWall,
  type Component,
  type Familia,
} from '@hestia/model';
import { pontoDoTresD, type Raio3D } from './planoTresD.ts';
import { makeEnv, tool } from './testEnv.ts';
import { opcoesTubo } from './tuboTool.ts';
import type { PointerInfo, ToolEnv } from './types.ts';

const FAMILIA_APARELHO: Familia = {
  ...structuredClone(FAMILIA_ARMARIO),
  id: 'fam_aparelho_m22',
  nome: 'Aparelho M22',
  categoria: 'equipamento',
  ligacoes: [],
};

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const ERROS_REDE = new Set(['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida']);
const errosDeRede = (ctx: ReturnType<typeof makeEnv>) => diagnosticarRede(ctx.store.project).filter((d) => ERROS_REDE.has(d.codigo));

const ptr3d = (
  origem: readonly [number, number, number],
  direcao: readonly [number, number, number],
  opts: Partial<PointerInfo> = {},
): PointerInfo => ({
  raw: { x: origem[0], y: origem[1] },
  shift: false,
  ctrl: false,
  alt: false,
  ray3d: { origem, direcao },
  ...opts,
});

beforeEach(() => {
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('M22 — plano de trabalho sob o cursor e traçado no 3D', () => {
  it('resolve raio sintético contra laje, parede, tubo e plano horizontal de fallback', () => {
    const ctx = makeEnv();
    const laje = makeSlab({
      id: 'sl_1',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 6 }, { x: 0, y: 6 }],
      heightOffset: 2.8,
    });
    const parede = makeWall({
      id: 'w_1',
      typeId: 'wt_alv14',
      levelId: 'lv_0',
      a: { x: 8, y: 0 },
      b: { x: 8, y: 5 },
      height: 2.8,
    });
    ctx.store.exec({ type: 'addSlab', slab: laje });
    ctx.store.exec({ type: 'addWall', wall: parede });

    // Topo da laje em z = 2.8
    const rLaje = pontoDoTresD(ctx.env, { origem: [2, 2, 6], direcao: [0, 0, -1] });
    expect(rLaje.origem).toBe('superficie');
    expect(rLaje.elementId).toBe('sl_1');
    expect(rLaje.ponto[2]).toBeCloseTo(2.8, 5);

    // Parede em x = 8, topo z = 2.8
    const rParede = pontoDoTresD(ctx.env, { origem: [8, 2.5, 6], direcao: [0, 0, -1] });
    expect(rParede.origem).toBe('superficie');
    expect(rParede.elementId).toBe('w_1');
    expect(rParede.ponto[2]).toBeCloseTo(2.8, 5);

    // Vazio -> fallback no plano horizontal do nível (0) ou da cota padrão
    const rVazio = pontoDoTresD(ctx.env, { origem: [20, 20, 5], direcao: [0, 0, -1] }, { cotaPadrao: 1.2 });
    expect(rVazio.origem).toBe('plano');
    expect(rVazio.ponto[0]).toBeCloseTo(20, 5);
    expect(rVazio.ponto[1]).toBeCloseTo(20, 5);
    expect(rVazio.ponto[2]).toBeCloseTo(1.2, 5);
  });

  it('pula superfície de disciplina bloqueada ou oculta e escolhe a mais próxima permitida', () => {
    const ctx = makeEnv(undefined, { blockedIds: ['w_arq'], hiddenIds: ['m_oculta'] });
    const raio: Raio3D = { origem: [0, 0, 10], direcao: [0, 0, -1] };
    const res = pontoDoTresD(ctx.env, raio, {
      semSnaps: true,
      candidatosSuperficie: [
        { elementId: 'w_arq', ponto: [3, 4, 2.8], distancia: 2.0 },
        { elementId: 'm_oculta', ponto: [3, 4, 1.5], distancia: 3.0 },
        { elementId: 'sl_est', ponto: [3, 4, 0.2], distancia: 4.5 },
      ],
    });
    expect(res.origem).toBe('superficie');
    expect(res.elementId).toBe('sl_est');
    expect(res.ponto).toEqual([3, 4, 0.2]);
  });

  it('Ctrl trava a cota Z do último ponto e snaps 3D priorizam porta, eixo de tubo e aparelho', () => {
    const ctx = makeEnv(undefined, { hiddenIds: ['ap_oculto'] });
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(FAMILIA_APARELHO) });
    ctx.store.exec({
      type: 'addComponent',
      component: {
        id: 'ap_vis',
        kind: 'component',
        familyId: FAMILIA_APARELHO.id,
        typeId: null,
        levelId: 'lv_0',
        x: 5,
        y: 5,
        z: 1.4,
        rotation: 0,
        mirrored: false,
        mark: '',
      },
    });
    ctx.store.exec({
      type: 'addComponent',
      component: {
        id: 'ap_oculto',
        kind: 'component',
        familyId: FAMILIA_APARELHO.id,
        typeId: null,
        levelId: 'lv_0',
        x: 5,
        y: 5,
        z: 2.5,
        rotation: 0,
        mirrored: false,
        mark: '',
      },
    });

    // Snap de aparelho ignora o oculto e captura o visível em Z = 1.4
    const rAp = pontoDoTresD(ctx.env, { origem: [5.02, 5.01, 6], direcao: [0, 0, -1] });
    expect(rAp.origem).toBe('aparelho');
    expect(rAp.elementId).toBe('ap_vis');
    expect(rAp.ponto[2]).toBeCloseTo(1.4, 5);

    // Ctrl trava no Z do último ponto (2.1) mesmo com superfície em Z = 0.3
    const rCtrl = pontoDoTresD(
      ctx.env,
      { origem: [2, 3, 6], direcao: [0, 0, -1] },
      {
        travarZ: true,
        ultimoPonto: [1, 1, 2.1],
        semSnaps: true,
        candidatosSuperficie: [{ elementId: 'sl_1', ponto: [2, 3, 0.3], distancia: 5.7 }],
      },
    );
    expect(rCtrl.origem).toBe('plano');
    expect(rCtrl.ponto[2]).toBeCloseTo(2.1, 5);
  });

  it('TuboTool em 3D: traça em superfície, trava Z com Ctrl, aceita comprimento digitado e mostra preview3d', () => {
    const ctx = makeEnv();
    ctx.env.options().componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    const tubo = tool('tubo', ctx.env);

    const p1 = ptr3d([1, 1, 6], [0, 0, -1], {
      superficies3d: [{ elementId: 'sl_1', ponto: [1, 1, 2.4], distancia: 3.6 }],
      hit3d: 'sl_1',
      hitZ: 2.4,
    });
    tubo.move(p1);
    tubo.click(p1);

    // Movimento com Ctrl trava Z em 2.4 mesmo sobre superfície em 0.5
    const p2Ctrl = ptr3d([4, 1, 6], [0, 0, -1], {
      ctrl: true,
      superficies3d: [{ elementId: 'fl_1', ponto: [4, 1, 0.5], distancia: 5.5 }],
      hit3d: 'fl_1',
      hitZ: 0.5,
    });
    tubo.move(p2Ctrl);
    expect(tubo.preview3d?.().some((s) => s.dashed && Math.abs(s.b[2] - 2.4) < 1e-4)).toBe(true);
    tubo.click(p2Ctrl);

    const criados = comps(ctx).filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte');
    expect(criados).toHaveLength(1);
    expect(criados[0]!.z).toBeCloseTo(2.4, 5);
    expect(criados[0]!.values?.L).toBeCloseTo(3000, 1);

    // Continua cadeia digitando comprimento no 3D
    const p3 = ptr3d([4, 3, 6], [0, 0, -1], { ctrl: true });
    tubo.move(p3);
    expect(tubo.type('1.5')).toBe(true);
    expect(comps(ctx).filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte')).toHaveLength(2);
    expect(errosDeRede(ctx)).toHaveLength(0);
  });

  it('LigarTool e PecaLinhaTool em 3D conectam pontas, inserem registro no tubo e passam em 0 erros de rede', () => {
    const ctx = makeEnv();
    ctx.env.options().componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    const tubo = tool('tubo', ctx.env);
    tubo.click(ptr3d([1, 2, 6], [0, 0, -1], { superficies3d: [{ elementId: 's1', ponto: [1, 2, 1.0], distancia: 5 }] }));
    tubo.click(ptr3d([3, 2, 6], [0, 0, -1], { ctrl: true }));
    tubo.cancel();

    tubo.click(ptr3d([6, 2, 6], [0, 0, -1], { superficies3d: [{ elementId: 's1', ponto: [6, 2, 1.0], distancia: 5 }] }));
    tubo.click(ptr3d([8, 2, 6], [0, 0, -1], { ctrl: true }));
    tubo.cancel();

    // LigarTool: Tab + Enter ligando (3,2,1) -> (6,2,1)
    const ligar = tool('ligar', ctx.env);
    ligar.move(ptr3d([3, 2, 5], [0, 0, -1]));
    ligar.click(ptr3d([3, 2, 5], [0, 0, -1]));
    ligar.move(ptr3d([6, 2, 5], [0, 0, -1]));
    ligar.click(ptr3d([6, 2, 5], [0, 0, -1]));
    expect(ligar.preview3d?.().some((s) => s.dashed)).toBe(true);
    ligar.tab();
    ligar.confirm();

    expect(comps(ctx).filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte').length).toBeGreaterThanOrEqual(3);

    // PecaLinhaTool: insere registro de gaveta sobre trecho 1..3 em Z=1.0
    ctx.env.options().pecaLinhaFamilyId = 'fam_agua_fria_registro_gaveta';
    const reg = tool('pecaLinha', ctx.env);
    const pReg = ptr3d([2, 2, 5], [0, 0, -1]);
    reg.move(pReg);
    expect(reg.preview3d?.().some((s) => s.point && Math.abs(s.point[2] - 1.0) < 0.05)).toBe(true);
    reg.click(pReg);

    expect(comps(ctx).some((c) => c.familyId === 'fam_agua_fria_registro_gaveta')).toBe(true);
    expect(errosDeRede(ctx)).toHaveLength(0);
  });

  it('ComponentTool em 3D insere na superfície sob o raio descontando a elevação do nível', () => {
    const ctx = makeEnv();
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(FAMILIA_APARELHO) });
    ctx.env.options().componentFamilyId = FAMILIA_APARELHO.id;
    const lv2 = makeLevel({ id: 'lv_sup', name: 'Superior', elevation: 3.0 });
    ctx.store.exec({ type: 'upsertLevel', level: lv2 });
    const envLv2: ToolEnv = { ...ctx.env, levelId: () => lv2.id };
    const comp = tool('component', envLv2);

    const ptr = ptr3d([4, 5, 8], [0, 0, -1], {
      superficies3d: [{ elementId: 'laje_sup', ponto: [4, 5, 4.1], distancia: 3.9 }],
      hit3d: 'laje_sup',
      hitZ: 4.1,
    });
    comp.move(ptr);
    const segsComp = comp.preview3d?.() ?? [];
    expect(segsComp.length).toBeGreaterThanOrEqual(1);
    expect(segsComp.some((s) => s.point && Math.abs(s.point[2] - 4.1) < 1e-6)).toBe(true);
    comp.click(ptr);

    const lista = comps(ctx);
    expect(lista).toHaveLength(1);
    expect(lista[0]!.z + levelElevation(ctx.store.project, lista[0]!.levelId)).toBeCloseTo(4.1, 5);
  });
});
