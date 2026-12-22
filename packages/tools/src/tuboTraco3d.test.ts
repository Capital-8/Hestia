import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede } from '@hestia/engine';
import { isComponent, makeFloor, type Component } from '@hestia/model';
import { extremosDoTubo } from './tuboGeometria.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { opcoesTubo } from './tuboTool.ts';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo } from './types.ts';

const FAMILIA = 'fam_pvc_soldavel_tubo_corte';
const ERROS_REDE = new Set(['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida']);

const ptr = (origem: readonly [number, number, number], extra: Partial<PointerInfo> = {}): PointerInfo => ({
  raw: { x: origem[0], y: origem[1] },
  shift: false,
  ctrl: false,
  alt: false,
  ray3d: { origem, direcao: [0, 0, -1] },
  ...extra,
});

const superficie = (p: readonly [number, number, number]): PointerInfo['superficies3d'] => [{ elementId: 'superficie_teste', ponto: p, distancia: 1 }];

function ambiente() {
  const ctx = makeEnv();
  ctx.env.options().componentFamilyId = FAMILIA;
  const t = tool('tubo', ctx.env);
  return { ctx, t };
}

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const tubos = (ctx: ReturnType<typeof makeEnv>): Component[] => comps(ctx).filter((c) => c.familyId === FAMILIA);
const errosDeRede = (ctx: ReturnType<typeof makeEnv>) => diagnosticarRede(ctx.store.project).filter((d) => ERROS_REDE.has(d.codigo));
const pontas = (ctx: ReturnType<typeof makeEnv>): Array<readonly [number, number, number]> =>
  tubos(ctx).flatMap((c) => {
    const ext = extremosDoTubo(ctx.store.project, c);
    return ext ? [ext.a, ext.b] : [];
  });
const temPonta = (ctx: ReturnType<typeof makeEnv>, x: number, y: number, z: number): boolean =>
  pontas(ctx).some((p) => Math.abs(p[0] - x) < 1e-6 && Math.abs(p[1] - y) < 1e-6 && Math.abs(p[2] - z) < 1e-6);
const temOrigem = (ctx: ReturnType<typeof makeEnv>, x: number, y: number, z: number): boolean =>
  comps(ctx).some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.y - y) < 1e-6 && Math.abs(c.z - z) < 1e-6);

beforeEach(() => {
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  opcoesEletroduto.dn = 25;
  opcoesEletroduto.z = 0;
  opcoesEletroduto.declividade = 0;
});

describe('traçado 3D — eixos e comprimento ao vivo', () => {
  it('gruda no eixo X, mostra "No eixo X" com o comprimento e grava o trecho alinhado', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([0, 0, 5]));
    t.move(ptr([2, 0.06, 5]));
    const dicas = (t.preview3d?.() ?? []).map((s) => s.label).filter((s): s is string => Boolean(s));
    expect(dicas.join(' ')).toContain('No eixo X');
    expect(dicas.join(' ')).toContain('2');
    t.click(ptr([2, 0.06, 5]));

    const [c] = tubos(ctx);
    expect(c).toBeDefined();
    expect(c!.y).toBeCloseTo(0, 6);
    expect(c!.values?.L).toBeCloseTo(2000, 3);
  });

  it('Shift trava o último eixo inferido', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([0, 0, 5]));
    t.move(ptr([2, 0.05, 5]));
    t.move(ptr([2, 0.6, 5], { shift: true }));
    const dicas = (t.preview3d?.() ?? []).map((s) => s.label).filter((s): s is string => Boolean(s)).join(' ');
    expect(dicas).toContain('No eixo X');
    t.click(ptr([2, 0.6, 5], { shift: true }));
    expect(tubos(ctx)[0]!.y).toBeCloseTo(0, 6);
  });

  it('seta para cima escolhe o eixo Z', () => {
    const { ctx, t } = ambiente();
    ctx.store.exec({
      type: 'addFloor',
      floor: makeFloor({
        id: 'fl_teste',
        typeId: 'ft_ceram',
        levelId: 'lv_0',
        boundary: [{ x: -2, y: -2 }, { x: 4, y: -2 }, { x: 4, y: 4 }, { x: -2, y: 4 }],
      }),
    });
    t.click(ptr([0, 0, 5]));
    expect(t.onKey?.('ArrowUp')).toBe(true);
    const p = ptr([0.03, 0.02, 5], { superficies3d: [{ elementId: 'fl_teste', ponto: [0.03, 0.02, 2], distancia: 1 }] });
    t.move(p);
    const dicas = (t.preview3d?.() ?? []).map((s) => s.label).filter((s): s is string => Boolean(s)).join(' ');
    expect(dicas).toContain('No eixo Z');
    t.click(p);
    const ext = extremosDoTubo(ctx.store.project, tubos(ctx)[0]!);
    expect(ext!.b[2]).toBeCloseTo(2, 6);
    expect(ext!.a[0]).toBeCloseTo(0, 6);
    expect(ext!.a[1]).toBeCloseTo(0, 6);
  });
});

describe('traçado 3D — distância e coordenada digitadas', () => {
  it('aceita "1,5" e "1500 mm" como comprimento na direção do cursor', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([0, 0, 5]));
    t.move(ptr([3, 0, 5]));
    expect(t.type('1,5')).toBe(true);
    expect(tubos(ctx)[0]!.values?.L).toBeCloseTo(1500, 3);

    t.cancel();
    t.click(ptr([0, 5, 5]));
    t.move(ptr([0, 8, 5]));
    expect(t.type('1500 mm')).toBe(true);
    expect(tubos(ctx)[1]!.values?.L).toBeCloseTo(1500, 3);
  });

  it('Tab alterna comprimento, ângulo e altura', () => {
    const { ctx, t } = ambiente();
    expect(t.inputPrompt()).toBeNull();
    t.click(ptr([0, 0, 5]));
    expect(t.inputPrompt()).toBe('Comprimento');
    t.tab();
    expect(t.inputPrompt()).toBe('Ângulo (graus)');
    t.tab();
    expect(t.inputPrompt()).toBe('Altura (z)');
    t.tab();
    expect(t.inputPrompt()).toBe('Comprimento');

    // Ângulo: 90° na planta mantém a distância do cursor (√2) e muda a direção.
    t.move(ptr([1, 1, 5]));
    t.tab();
    expect(t.type('90')).toBe(true);
    const ext = extremosDoTubo(ctx.store.project, tubos(ctx)[0]!);
    expect(ext!.b[0]).toBeCloseTo(0, 6);
    expect(ext!.b[1]).toBeCloseTo(Math.SQRT2, 6);
  });

  it('altura digitada define a cota z final', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([0, 0, 5]));
    t.move(ptr([1, 2, 5]));
    t.tab();
    t.tab();
    expect(t.type('2,5')).toBe(true);
    expect(temPonta(ctx, 1, 2, 2.5)).toBe(true);
  });

  it('coordenada relativa "1,5;2;3" define o vértice a partir do ponto atual', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([0, 0, 5]));
    expect(t.type('1,5;2;3')).toBe(true);
    expect(temPonta(ctx, 1.5, 2, 3)).toBe(true);
  });

  it('coordenada relativa inválida não cria trecho', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([0, 0, 5]));
    expect(t.type('1;;3')).toBe(false);
    expect(tubos(ctx)).toHaveLength(0);
  });
});

describe('traçado 3D — polilinha contínua', () => {
  it('cada clique vira um vértice, a direção muda e as conexões entram pelo catálogo', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([0, 0, 5]));
    t.click(ptr([2, 0, 5]));
    t.click(ptr([2, 2, 5]));
    expect(tubos(ctx).length).toBeGreaterThanOrEqual(2);
    expect(errosDeRede(ctx)).toHaveLength(0);
    expect(temPonta(ctx, 2, 2, 0)).toBe(true);
    expect(temOrigem(ctx, 2, 0, 0)).toBe(true);
  });

  it('Enter encerra a polilinha e o próximo clique começa outro traçado', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([0, 0, 5]));
    t.click(ptr([2, 0, 5]));
    t.confirm();
    expect(t.inputPrompt()).toBeNull();
    t.click(ptr([0, 4, 5]));
    expect(t.inputPrompt()).toBe('Comprimento');
    expect(tubos(ctx)).toHaveLength(1);
  });

  it('duplo clique no último ponto encerra sem criar trecho novo', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([0, 0, 5]));
    t.click(ptr([2, 0, 5]));
    const antes = tubos(ctx).length;
    t.click(ptr([2, 0, 5]));
    expect(t.inputPrompt()).toBeNull();
    expect(tubos(ctx)).toHaveLength(antes);
  });

  it('clicar num ponto de ligação conecta e encerra a polilinha', () => {
    const { ctx, t } = ambiente();
    t.click(ptr([4, 0, 5]));
    t.click(ptr([6, 0, 5]));
    t.cancel();
    t.click(ptr([0, 0, 5]));
    const porta = ptr([4, 0, 5], { superficies3d: superficie([4, 0, 0]) });
    t.move(porta);
    t.click(porta);
    expect(t.inputPrompt()).toBeNull();
    expect(errosDeRede(ctx)).toHaveLength(0);
  });
});

describe('traçado 3D — Eletroduto usa o mesmo motor', () => {
  it('infere o eixo e aceita comprimento digitado no 3D', () => {
    const ctx = makeEnv();
    ctx.env.options().componentFamilyId = opcoesEletroduto.familiaId;
    const t = tool('eletroduto', ctx.env);
    t.click(ptr([0, 0, 5]));
    t.move(ptr([2, 0.05, 5]));
    const dicas = (t.preview3d?.() ?? []).map((s) => s.label).filter((s): s is string => Boolean(s)).join(' ');
    expect(dicas).toContain('No eixo X');
    expect(t.type('1,5')).toBe(true);
    const eletrodutos = comps(ctx).filter((c) => c.familyId === opcoesEletroduto.familiaId);
    expect(eletrodutos).toHaveLength(1);
    expect(eletrodutos[0]!.values?.L).toBeCloseTo(1500, 3);
    expect(eletrodutos[0]!.y).toBeCloseTo(0, 6);
  });
});

describe('cota mudada no meio do traçado 3D', () => {
  /** Raio inclinado a 45° que passa por `alvo`: em outro plano horizontal ele cai em outro lugar. */
  const obliquo = (alvo: readonly [number, number, number]): PointerInfo => ({
    ...ptr(alvo),
    ray3d: { origem: [alvo[0], alvo[1] - 3, alvo[2] + 3], direcao: [0, Math.SQRT1_2, -Math.SQRT1_2] },
  });

  for (const familia of ['fam_pvc_soldavel_tubo_corte', 'fam_pvc_esgoto_tubo_corte']) {
    it(`${familia}: o ponto fica sob o cursor no plano da cota nova`, () => {
      const { ctx, t } = ambiente();
      ctx.env.options().componentFamilyId = familia;
      if (familia.includes('esgoto')) opcoesTubo.dn = 50;
      t.click(obliquo([0, 0, 0]));
      t.click(obliquo([3, 0, 0]));
      opcoesTubo.z = 2;
      t.click(obliquo([3, 3, 2]));
      const pontos = comps(ctx)
        .filter((c) => c.familyId === familia)
        .flatMap((c) => {
          const e = extremosDoTubo(ctx.store.project, c)!;
          return [e.a, e.b];
        });
      const longe = pontos.reduce((m, p) => (p[1] > m[1] ? p : m));
      expect(longe[1]).toBeCloseTo(3, 1);
      expect(longe[2]).toBeCloseTo(2, 1);
    });
  }
});
