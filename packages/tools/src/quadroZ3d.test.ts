import { beforeEach, describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  isComponent,
  levelElevation,
  makeLevel,
  ProjectStore,
  type Component,
  type Project,
} from '@hestia/model';
import { ligacoesAbertas } from './tuboApoio.ts';
import { extremosDoTubo, extremosDoTuboAbs } from './tuboGeometria.ts';
import { marcadoresPortas3d, pontoDoTresD } from './planoTresD.ts';
import { paraAbsoluto, paraRelativo, posicaoAbsolutaDaLigacao, zAbsoluto, zRelativo } from './quadroZ.ts';
import { makeEnv, tool } from './testEnv.ts';
import { opcoesTubo } from './tuboTool.ts';
import type { PointerInfo, ToolEnv } from './types.ts';

/*
 * Onda 0 (0.2.9): um só referencial de Z no traçado 3D. Cálculo, snap e prévia em z ABSOLUTO; o z relativo ao nível só na gravação.
 * Os pavimentos de teste: lv_1 = 3,0 m e lv_2 = 5,8 m (a casa de alto padrão do mapa).
 */

const TUBO = 'fam_pvc_soldavel_tubo_corte';
const NIVEIS = [
  { id: 'lv_1', elevation: 3.0 },
  { id: 'lv_2', elevation: 5.8 },
] as const;

function ambiente(levelId: string) {
  const store = new ProjectStore(createEmptyProject());
  for (const n of NIVEIS) store.exec({ type: 'upsertLevel', level: makeLevel({ id: n.id, name: n.id, elevation: n.elevation }) });
  const ctx = makeEnv(store, { levelId });
  ctx.env.options().componentFamilyId = TUBO;
  return ctx;
}

const ptr3d = (origem: readonly [number, number, number], direcao: readonly [number, number, number], opts: Partial<PointerInfo> = {}): PointerInfo => ({
  raw: { x: origem[0], y: origem[1] },
  shift: false,
  ctrl: false,
  alt: false,
  ray3d: { origem, direcao },
  ...opts,
});
const baixo = [0, 0, -1] as const;
const comps = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);
const tubos = (p: Project, fam = TUBO): Component[] => comps(p).filter((c) => c.familyId === fam);
const abs = (p: Project, c: Component, z = c.z): number => z + levelElevation(p, c.levelId);
const zMaxDosSegs = (segs: ReadonlyArray<{ a: readonly number[]; b: readonly number[]; fina?: boolean }> | undefined): number[] => (segs ?? []).filter((s) => !s.fina).flatMap((s) => [s.a[2]!, s.b[2]!]);

beforeEach(() => {
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('quadroZ: conversões centralizadas', () => {
  it('relativo <-> absoluto são inversas e coincidem no térreo', () => {
    const ctx = ambiente('lv_1');
    const p = ctx.store.project;
    expect(zAbsoluto(p, 'lv_1', 0.5)).toBeCloseTo(3.5, 9);
    expect(zRelativo(p, 'lv_2', 6.1)).toBeCloseTo(0.3, 9);
    expect(paraRelativo(p, 'lv_2', paraAbsoluto(p, 'lv_2', [1, 2, 0.7]))).toEqual([1, 2, expect.closeTo(0.7, 9)]);
    expect(zAbsoluto(p, 'lv_0', 1.25)).toBe(1.25);
  });
});

describe.each([
  ['pavimento 2', 'lv_1', 3.0],
  ['pavimento 3', 'lv_2', 5.8],
])('Tubo no 3D em %s: o gravado é o mostrado na prévia', (_nome, nivel, elev) => {
  it('clique sobre a laje (z absoluto da superfície): prévia, gravado e z absoluto coincidem', () => {
    const ctx = ambiente(nivel);
    const t = tool('tubo', ctx.env);
    const p1 = ptr3d([1, 1, elev + 4], baixo, { superficies3d: [{ elementId: 'sl_x', ponto: [1, 1, elev], distancia: 4 }] });
    t.move(p1);
    t.click(p1);
    const p2 = ptr3d([4, 1, elev + 4], baixo, { ctrl: true });
    t.move(p2);
    const previa = zMaxDosSegs(t.preview3d?.());
    // Prévia em z absoluto: nenhum ponto da prévia (linha, ponto do cursor) fora da laje.
    expect(previa.length).toBeGreaterThan(0);
    for (const z of previa) expect(z).toBeCloseTo(elev, 5);
    t.click(p2);
    const [c] = tubos(ctx.store.project);
    expect(c).toBeDefined();
    expect(c!.levelId).toBe(nivel);
    expect(c!.z).toBeCloseTo(0, 5); // relativo ao nível (antes: = elev, 3 m acima da prévia)
    expect(abs(ctx.store.project, c!)).toBeCloseTo(elev, 5);
    const ext = extremosDoTuboAbs(ctx.store.project, c!)!;
    expect(ext.a[2]).toBeCloseTo(elev, 5);
    expect(ext.b[2]).toBeCloseTo(elev, 5);
  });

  it('sem superfície: cota da ferramenta (relativa ao nível) aparece na prévia como absoluta', () => {
    const ctx = ambiente(nivel);
    opcoesTubo.z = 0.4;
    const t = tool('tubo', ctx.env);
    const pa = ptr3d([1, 5, elev + 6], baixo);
    t.move(pa);
    expect(zMaxDosSegs(t.preview3d?.()).every((z) => Math.abs(z - (elev + 0.4)) < 1e-5)).toBe(true);
    t.click(pa);
    const pb = ptr3d([3, 5, elev + 6], baixo, { ctrl: true });
    t.move(pb);
    t.click(pb);
    const [c] = tubos(ctx.store.project);
    expect(c!.z).toBeCloseTo(0.4, 5);
    expect(abs(ctx.store.project, c!)).toBeCloseTo(elev + 0.4, 5);
  });

  it('Eletroduto: mesma regra (z relativo gravado = absoluto da prévia menos o nível)', () => {
    const ctx = ambiente(nivel);
    ctx.env.options().componentFamilyId = 'fam_eletrica_eletroduto';
    const t = tool('eletroduto', ctx.env);
    const pa = ptr3d([1, 2, elev + 5], baixo, { superficies3d: [{ elementId: 'sl_x', ponto: [1, 2, elev + 0.1], distancia: 5 }] });
    t.move(pa);
    t.click(pa);
    const pb = ptr3d([3, 2, elev + 5], baixo, { ctrl: true });
    t.move(pb);
    const previa = zMaxDosSegs(t.preview3d?.());
    t.click(pb);
    const el = comps(ctx.store.project).filter((c) => extremosDoTubo(ctx.store.project, c));
    expect(el.length).toBeGreaterThan(0);
    for (const c of el) {
      const ext = extremosDoTuboAbs(ctx.store.project, c)!;
      expect(ext.a[2]).toBeCloseTo(elev + 0.1, 4);
      expect(previa.some((z) => Math.abs(z - ext.a[2]) < 1e-4)).toBe(true);
    }
  });

  it('snap em porta de peça do pavimento: pontoDoTresD acha a porta pela posição ABSOLUTA e Tubo liga nela', () => {
    const ctx = ambiente(nivel);
    const t = tool('tubo', ctx.env);
    // Um tubo a 0,5 m do piso do pavimento; sua ponta B é uma porta livre.
    const a = ptr3d([1, 1, elev + 4], baixo);
    opcoesTubo.z = 0.5;
    t.move(a);
    t.click(a);
    const b = ptr3d([3, 1, elev + 4], baixo, { ctrl: true });
    t.move(b);
    t.click(b);
    t.cancel();
    const p = ctx.store.project;
    const portas = ligacoesAbertas(p);
    expect(portas.length).toBeGreaterThanOrEqual(2);
    const alvo = portas.find((q) => Math.abs(q.lig.posicaoMundo[0] - 3) < 1e-6)!;
    const alvoAbs = posicaoAbsolutaDaLigacao(p, alvo);
    expect(alvo.lig.posicaoMundo[2]).toBeCloseTo(0.5, 5); // relativo
    expect(alvoAbs[2]).toBeCloseTo(elev + 0.5, 5); // absoluto
    // Raio que passa exatamente pela porta (em z absoluto) acha a porta; antes (z relativo) errava por `elev`.
    const r = pontoDoTresD(ctx.env, { origem: [alvoAbs[0] + 2, alvoAbs[1], alvoAbs[2] + 2], direcao: [-1, 0, -1] }, { toleranciaSnapM: 0.1 });
    expect(r.origem).toBe('porta');
    expect(r.ponto[2]).toBeCloseTo(elev + 0.5, 5);
    // Os marcadores de porta (prévia) saem em z absoluto.
    const marc = marcadoresPortas3d(ctx.env, alvoAbs, null, null, true, {});
    expect(marc.some((m) => m.portKind === 'livre' && Math.abs(m.a[2] - (elev + 0.5)) < 1e-5)).toBe(true);
    // Segundo traçado: o primeiro clique na porta (raio sobre a porta) fica na cota relativa 0.5 do mesmo nível.
    const t2 = tool('tubo', ctx.env);
    const sobre = ptr3d([alvoAbs[0] + 2, alvoAbs[1], alvoAbs[2] + 2], [-1, 0, -1]);
    t2.move(sobre);
    t2.click(sobre);
    const fim = ptr3d([5, 1, elev + 4], baixo, { ctrl: true });
    t2.move(fim);
    t2.click(fim);
    const todos = tubos(ctx.store.project);
    expect(todos).toHaveLength(2);
    for (const c of todos) expect(c.z).toBeCloseTo(0.5, 5);
  });
});

describe('Ligar e Peça em linha no pavimento 2', () => {
  it('Peça em linha: prévia no eixo do tubo (z absoluto) e peça gravada no nível do tubo com z relativo', () => {
    const ctx = ambiente('lv_1');
    const t = tool('tubo', ctx.env);
    opcoesTubo.z = 0.6;
    const a = ptr3d([1, 2, 8], baixo);
    t.move(a);
    t.click(a);
    const b = ptr3d([5, 2, 8], baixo, { ctrl: true });
    t.move(b);
    t.click(b);
    t.cancel();
    ctx.env.options().pecaLinhaFamilyId = 'fam_agua_fria_registro_gaveta';
    const reg = tool('pecaLinha', ctx.env);
    // Raio que passa pelo eixo do tubo, em z absoluto 3,6.
    const pr = ptr3d([3, 2, 8], [0, 0, -1]);
    reg.move(pr);
    const previa = reg.preview3d?.() ?? [];
    expect(previa.some((s) => s.point && Math.abs(s.point[2] - 3.6) < 0.05)).toBe(true);
    reg.click(pr);
    const reg1 = comps(ctx.store.project).find((c) => c.familyId === 'fam_agua_fria_registro_gaveta');
    expect(reg1).toBeDefined();
    expect(reg1!.levelId).toBe('lv_1');
    expect(abs(ctx.store.project, reg1!)).toBeGreaterThan(3.4);
    expect(abs(ctx.store.project, reg1!)).toBeLessThan(3.9);
  });

  it('Ligar: marcadores e rota da prévia em z absoluto', () => {
    const ctx = ambiente('lv_1');
    opcoesTubo.z = 0.5;
    const t = tool('tubo', ctx.env);
    for (const [x0, x1] of [[1, 3], [6, 8]] as const) {
      const a = ptr3d([x0, 2, 9], baixo);
      t.move(a);
      t.click(a);
      const b = ptr3d([x1, 2, 9], baixo, { ctrl: true });
      t.move(b);
      t.click(b);
      t.cancel();
    }
    const ligar = tool('ligar', ctx.env);
    const sobre = (x: number) => ptr3d([x + 1, 2, 4.5], [-1, 0, -1]); // atravessa (x, 2, 3,5)
    ligar.move(sobre(3));
    ligar.click(sobre(3));
    ligar.move(sobre(6));
    const segs = ligar.preview3d?.() ?? [];
    expect(segs.length).toBeGreaterThan(0);
    for (const s of segs) {
      expect(s.a[2]).toBeGreaterThan(3.0);
      expect(s.a[2]).toBeLessThan(4.5);
    }
    expect(segs.some((s) => s.point && Math.abs(s.point[2] - 3.5) < 1e-4)).toBe(true);
  });
});

describe('projetos antigos abrem iguais (térreo, elevação 0)', () => {
  it('no térreo z absoluto = z relativo: tudo igual ao comportamento anterior', () => {
    const ctx = ambiente('lv_0');
    const env: ToolEnv = ctx.env;
    const t = tool('tubo', env);
    const p1 = ptr3d([1, 1, 6], baixo, { superficies3d: [{ elementId: 's1', ponto: [1, 1, 2.4], distancia: 3.6 }] });
    t.move(p1);
    t.click(p1);
    const p2 = ptr3d([4, 1, 6], baixo, { ctrl: true });
    t.move(p2);
    t.click(p2);
    const [c] = tubos(ctx.store.project);
    expect(c!.levelId).toBe('lv_0');
    expect(c!.z).toBeCloseTo(2.4, 5);
    const ext = extremosDoTubo(ctx.store.project, c!)!;
    expect(extremosDoTuboAbs(ctx.store.project, c!)!.a).toEqual(ext.a);
  });
});
