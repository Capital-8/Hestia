import { beforeEach, describe, expect, it } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  ProjectStore,
  type Component,
  type Familia,
} from '@hestia/model';
import { extremosDoTuboAbs } from './tuboGeometria.ts';
import { COMPRIMENTO_MINIMO_GUIA_PX, guiasSegmentos3d } from './tuboEixo3dGuias.ts';
import { opcoesTubo } from './tuboTool.ts';
import { resolverDigitacao3d } from './tuboTraco3dDigitacao.ts';
import { estatisticasCacheTraco3d, zerarEstatisticasCacheTraco3d } from './traco3d.ts';
import { makeEnv, tool } from './testEnv.ts';
import type { Lang } from './i18n.ts';
import type { PointerInfo, Tela3DInfo } from './types.ts';

const FAMILIA = 'fam_pvc_soldavel_tubo_corte';

const ptr3d = (origem: readonly [number, number, number], direcao: readonly [number, number, number], extra: Partial<PointerInfo> = {}): PointerInfo => ({
  raw: { x: origem[0], y: origem[1] },
  shift: false,
  ctrl: false,
  alt: false,
  ray3d: { origem, direcao },
  ...extra,
});

const tela3d = (mpp: number, cursorPx: readonly [number, number]): Tela3DInfo => ({
  cursorPx,
  metrosPorPixel: () => mpp,
  projetar: (p) => [100 + p[0] / mpp, 300 - p[2] / mpp],
});

function ambiente(lang?: Lang) {
  const store = new ProjectStore(createEmptyProject('tubo-z-tab'));
  const ctx = makeEnv(store);
  ctx.env.options().componentFamilyId = FAMILIA;
  if (lang) ctx.env.lang = () => lang;
  const falas: string[] = [];
  ctx.env.say = (m: string) => { falas.push(m); };
  const t = tool('tubo', ctx.env);
  return { ctx, t, falas };
}

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const tubos = (ctx: ReturnType<typeof makeEnv>): Component[] => comps(ctx).filter((c) => c.familyId === FAMILIA);

describe('Tubo no 3D — eixo Z travado pela seta e campo altura', () => {
  beforeEach(() => {
    opcoesTubo.dn = 25;
    opcoesTubo.z = 1.2;
    opcoesTubo.declividade = 0;
    opcoesTubo.modoCota = 'subir_primeiro';
  });

  it('seta ↑ + Tab + 2.5 + Enter grava tubo vertical de 2500 mm com ângulo horizontal nulo e início preservado', () => {
    const { ctx, t, falas } = ambiente();
    t.click(ptr3d([0, 0, 5], [0, 0, -1]));
    expect(t.onKey?.('ArrowUp')).toBe(true);
    t.tab();
    expect(t.inputPrompt()).toBe('Altura (z)');
    expect(falas.at(-1)).toBe('Altura do tubo (m)');
    expect(t.type('2.5')).toBe(true);
    const [c] = tubos(ctx);
    expect(c).toBeDefined();
    expect(c!.values?.L).toBeCloseTo(2500, 3);
    expect(c!.rotation).toBeCloseTo(0, 9);
    const ext = extremosDoTuboAbs(ctx.store.project, c!)!;
    expect(ext.a[0]).toBeCloseTo(0, 6);
    expect(ext.a[1]).toBeCloseTo(0, 6);
    expect(ext.a[2]).toBeCloseTo(1.2, 6);
    expect(ext.b[0]).toBeCloseTo(0, 6);
    expect(ext.b[1]).toBeCloseTo(0, 6);
    expect(ext.b[2]).toBeCloseTo(3.7, 6);
  });

  it('seta ↓ + Tab + 2.5 + Enter grava o tubo estritamente vertical para baixo', () => {
    const { ctx, t } = ambiente();
    t.click(ptr3d([0, 0, 5], [0, 0, -1]));
    expect(t.onKey?.('ArrowDown')).toBe(true);
    t.tab();
    expect(t.inputPrompt()).toBe('Altura (z)');
    expect(t.type('2.5')).toBe(true);
    const [c] = tubos(ctx);
    expect(c).toBeDefined();
    expect(c!.values?.L).toBeCloseTo(2500, 3);
    expect(c!.rotation).toBeCloseTo(0, 9);
    const ext = extremosDoTuboAbs(ctx.store.project, c!)!;
    expect(ext.a[0]).toBeCloseTo(0, 6);
    expect(ext.a[1]).toBeCloseTo(0, 6);
    expect(ext.a[2]).toBeCloseTo(1.2, 6);
    expect(ext.b[0]).toBeCloseTo(0, 6);
    expect(ext.b[1]).toBeCloseTo(0, 6);
    expect(ext.b[2]).toBeCloseTo(-1.3, 6);
  });

  it('sem seta o fluxo normal de comprimento, ângulo e altura não muda', () => {
    const { ctx, t } = ambiente();
    t.click(ptr3d([0, 0, 5], [0, 0, -1]));
    expect(t.inputPrompt()).toBe('Comprimento');
    t.tab();
    expect(t.inputPrompt()).toBe('Ângulo (graus)');
    t.tab();
    expect(t.inputPrompt()).toBe('Altura (z)');
    t.tab();
    expect(t.inputPrompt()).toBe('Comprimento');
    t.move(ptr3d([1, 1, 5], [0, 0, -1]));
    t.tab();
    expect(t.type('90')).toBe(true);
    const ext = extremosDoTuboAbs(ctx.store.project, tubos(ctx)[0]!)!;
    expect(ext.b[0]).toBeCloseTo(0, 6);
    expect(ext.b[1]).toBeCloseTo(Math.SQRT2, 6);
  });

  it('com Z travado, o campo de ângulo não inclina o trecho', () => {
    const projeto = new ProjectStore(createEmptyProject('angulo-z')).project;
    const env = { project: () => projeto, say: () => {} };
    const r = resolverDigitacao3d(env, {
      text: '90',
      campo: 'angulo',
      inicio: [0, 0, 0],
      ref: { x: 1, y: 1 },
      cursor3d: [1, 1, 0],
      quadro: null,
      declividade: 0,
      cotaLivre: 0,
      lang: 'pt',
      travadoZ: 1,
    });
    expect(r && 'erro' in r).toBe(true);
  });

  it('a barra de dicas mostra o campo ativo nos sete idiomas', () => {
    const textos: Array<[Lang, string]> = [
      ['pt', 'Altura do tubo (m)'],
      ['en', 'Pipe height (m)'],
      ['es', 'Altura del tubo (m)'],
      ['de', 'Rohrhöhe (m)'],
      ['fr', 'Hauteur du tuyau (m)'],
      ['it', 'Altezza del tubo (m)'],
      ['pl', 'Wysokość rury (m)'],
    ];
    for (const [lang, esperado] of textos) {
      const { t, falas } = ambiente(lang);
      t.click(ptr3d([0, 0, 5], [0, 0, -1]));
      t.onKey?.('ArrowUp');
      t.tab();
      expect(falas.at(-1), lang).toBe(esperado);
    }
  });
});

describe('guias de eixo 3D — comprimento mínimo em pixels sem custo por quadro', () => {
  it('a projeção mínima em pixels cresce com o afastamento e vale para X, Y e Z', () => {
    const mpp = 2;
    const segs = guiasSegmentos3d([1, 2, 3], 'pt', { metrosPorPixel: mpp });
    for (const s of segs) {
      const px = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]) / mpp;
      expect(px).toBeGreaterThanOrEqual(COMPRIMENTO_MINIMO_GUIA_PX - 1e-6);
    }
    expect(COMPRIMENTO_MINIMO_GUIA_PX).toBe(140);
  });

  it('a prévia reusa as mesmas guias entre movimentos na mesma escala', () => {
    const { ctx } = ambiente();
    ctx.env.options().componentFamilyId = FAMILIA;
    const t = tool('tubo', ctx.env);
    t.click(ptr3d([0, 0, 5], [0, 0, -1]));
    t.onKey?.('ArrowUp');
    const tela = tela3d(2, [100, 250]);
    t.move(ptr3d([1, 0, 5], [0, 0, -1], { tela3d: tela }));
    const guia1 = (t.preview3d?.() ?? []).find((s) => s.fina && s.eixo === 'x');
    expect(guia1).toBeDefined();
    const px = Math.hypot(guia1!.b[0] - guia1!.a[0], guia1!.b[1] - guia1!.a[1], guia1!.b[2] - guia1!.a[2]) / 2;
    expect(px).toBeGreaterThanOrEqual(140 - 1e-6);
    t.move(ptr3d([2, 0, 5], [0, 0, -1], { tela3d: tela3d(2, [150, 250]) }));
    const guia2 = (t.preview3d?.() ?? []).find((s) => s.fina && s.eixo === 'x');
    expect(guia2).toBe(guia1);
  });

  it('300 tubos: alternar Z, Tab e mover a prévia não recalcula a inferência nem as guias', () => {
    const store = new ProjectStore(createEmptyProject('fluidez-z-tab'));
    const fam = structuredClone(familiaDaBiblioteca(FAMILIA) as Familia);
    store.exec({ type: 'upsertFamily', family: fam });
    for (let i = 0; i < 300; i++) {
      const x = (i % 30) * 1.2;
      const y = Math.floor(i / 30) * 1.2 + 3;
      const c = trechoDeTubo([x, y, 0], [x + 1, y, 0], fam, 50, { id: `t${i}`, levelId: 'lv_0' });
      if (c) store.exec({ type: 'addComponent', component: c });
    }
    const ctx = makeEnv(store);
    ctx.env.options().componentFamilyId = FAMILIA;
    const t = tool('tubo', ctx.env);
    t.click(ptr3d([0, 20, 5], [0, 0, -1]));
    t.onKey?.('ArrowUp');
    t.tab();
    t.move(ptr3d([2, 21, 5], [0, 0, -1], { tela3d: tela3d(0.1, [100, 250]) }));
    const guiaInicial = (t.preview3d?.() ?? []).find((s) => s.fina && s.eixo === 'z');
    expect(guiaInicial).toBeDefined();
    zerarEstatisticasCacheTraco3d();
    const inicio = performance.now();
    for (let k = 1; k <= 50; k++) {
      t.move(ptr3d([2 + k * 0.01, 21, 5], [0, 0, -1], { tela3d: tela3d(0.1, [100 + k, 250]) }));
      const segs = t.preview3d?.() ?? [];
      expect(segs.some((s) => s.fina && s.eixo === 'z')).toBe(true);
      expect(segs.find((s) => s.fina && s.eixo === 'z')).toBe(guiaInicial);
    }
    const ms = performance.now() - inicio;
    const est = estatisticasCacheTraco3d();
    expect(est.construcoes).toBe(0);
    expect(ms).toBeLessThan(1500);
  });
});
